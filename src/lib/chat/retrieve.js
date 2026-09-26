// Phase 3 chat retrieval: keyword scoring baseline.
// Phase 4+ adds the flow-ai pipeline: hybrid retrieval + multi-signal reranking.
// The new pipeline is tried first; this file's keyword search is the fallback.

import { retrieve as _pipelineRetrieve } from '../../flow-ai/services/retrievalService.js'
import { buildContext as _buildContext }  from '../../flow-ai/services/contextBuilderService.js'
import { localMCPStorage } from '../../mcp/storage/localMCPStorage.js'
import { buildProductKnowledgeBlock } from '../flowAI/flowAgentKnowledgeBase.js'

// Module-level cache — avoids re-tokenizing the same title/summary/content on
// every query. Bounded to 500 entries so it can't grow without limit over a
// long session (at ~100 bytes per entry that's ~50 KB worst case).
const _tokenizeCache = new Map()
const _TOKENIZE_CACHE_MAX = 500

function tokenize(s) {
  const key = String(s || '')
  if (_tokenizeCache.has(key)) return _tokenizeCache.get(key)
  const tokens = key.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 2)
  if (_tokenizeCache.size >= _TOKENIZE_CACHE_MAX) {
    // Evict oldest entry (Map preserves insertion order)
    _tokenizeCache.delete(_tokenizeCache.keys().next().value)
  }
  _tokenizeCache.set(key, tokens)
  return tokens
}

// ─── Inverted index ───────────────────────────────────────────────────────────
//
// Reduces retrieveDocuments from O(n × m) to O(query_tokens + |candidates|).
// Built lazily on the first retrieveDocuments call and maintained incrementally
// thereafter — only docs whose references changed get re-indexed.
//
// Structure: three maps (one per field weight tier), each of shape:
//   term (string) → Set<docId>
//
// We use object-reference equality to detect changes.  useStoreSelector returns
// stable references when the underlying slice hasn't changed, so checking
// allContents === _prevAllContents is O(1) and will be true on the vast
// majority of retrieveDocuments calls (between doc edits).
//
const _titleIdx   = new Map()   // term → Set<docId>  (×3 weight)
const _summaryIdx = new Map()   // term → Set<docId>  (×1.5 weight)
const _contentIdx = new Map()   // term → Set<docId>  (×1 capped at 3)

// Per-doc reference snapshot — lets us skip re-indexing unchanged docs
const _indexedDocRefs = new Map() // docId → { docRef, contentRef }

// Last-seen collection references for change detection
let _prevAllDocs      = null
let _prevAllContents  = null
let _docMap           = new Map()   // docId → doc — rebuilt when allDocs changes

function _addTerms(idx, docId, tokens) {
  for (const t of tokens) {
    if (!idx.has(t)) idx.set(t, new Set())
    idx.get(t).add(docId)
  }
}

function _removeTerms(idx, docId, tokens) {
  for (const t of tokens) {
    idx.get(t)?.delete(docId)
  }
}

function _indexDoc(docId, doc, content) {
  const titleTokens   = tokenize(doc.title)
  const summaryTokens = tokenize(doc.summary || doc.excerpt || '')
  const contentTokens = tokenize(content?.plainText || '')
  _addTerms(_titleIdx,   docId, titleTokens)
  _addTerms(_summaryIdx, docId, summaryTokens)
  _addTerms(_contentIdx, docId, contentTokens)
  _indexedDocRefs.set(docId, { docRef: doc, contentRef: content })
}

function _evictDoc(docId) {
  const snap = _indexedDocRefs.get(docId)
  if (!snap) return
  _removeTerms(_titleIdx,   docId, tokenize(snap.docRef?.title || ''))
  _removeTerms(_summaryIdx, docId, tokenize(snap.docRef?.summary || snap.docRef?.excerpt || ''))
  _removeTerms(_contentIdx, docId, tokenize(snap.contentRef?.plainText || ''))
  _indexedDocRefs.delete(docId)
}

// Called at the start of every retrieveDocuments call (O(1) fast path when
// nothing has changed).
function _maybeRebuildIndex(allDocs, allContents) {
  const docsChanged     = allDocs     !== _prevAllDocs
  const contentsChanged = allContents !== _prevAllContents
  if (!docsChanged && !contentsChanged) return  // Nothing to do

  if (docsChanged) {
    // Rebuild the docId → doc lookup map
    _docMap = new Map(allDocs.map((d) => [d.id, d]))
    _prevAllDocs = allDocs

    // Evict docs that were deleted
    for (const id of _indexedDocRefs.keys()) {
      if (!_docMap.has(id)) _evictDoc(id)
    }
  }

  if (contentsChanged) _prevAllContents = allContents

  // Index / re-index any new or changed docs
  for (const doc of allDocs) {
    const snap    = _indexedDocRefs.get(doc.id)
    const content = allContents[doc.id] ?? null
    // Object-reference check — same ref means content hasn't changed
    if (snap && snap.docRef === doc && snap.contentRef === content) continue
    _evictDoc(doc.id)   // remove stale entries first
    _indexDoc(doc.id, doc, content)
  }
}

// ─── Per-document scoring (unchanged) ────────────────────────────────────────
// Hits-and-score record so the threshold check below has access to BOTH
// the weighted score and the raw distinct-token-hit counts.
function score(query, doc, content) {
  const qTokens = new Set(tokenize(query))
  if (qTokens.size === 0) return { score: 0, hits: 0 }
  const titleTokens = new Set(tokenize(doc.title))
  const summaryTokens = new Set(tokenize(doc.summary || doc.excerpt || ''))
  const contentTokens = new Set(tokenize(content?.plainText || ''))
  let titleHits = 0, summaryHits = 0, contentHits = 0
  const hitTokens = new Set()
  for (const t of qTokens) {
    if (titleTokens.has(t))   { titleHits++;   hitTokens.add(t) }
    if (summaryTokens.has(t)) { summaryHits++; hitTokens.add(t) }
    if (contentTokens.has(t)) { contentHits++; hitTokens.add(t) }
  }
  // Weighted: title hits dominate, then summary, then body presence.
  const s = (titleHits * 3) + (summaryHits * 1.5) + Math.min(3, contentHits)
  return { score: s, hits: hitTokens.size, qTokenCount: qTokens.size }
}

// Throw out tangential matches. Without these, chit-chat like "Testing, testing."
// drags in any doc whose title contains "testing". Tuning notes:
//   - MIN_SCORE 4.5 ≈ "title hit + summary hit" or "two title hits".
//   - MIN_HITS 2 means a single keyword alone never retrieves; the user must
//     match at least two distinct query terms across title/summary/content.
//   - Single strong-signal title match still wins via the score >= 6 branch
//     (e.g. a query that is the doc's exact title).
const MIN_SCORE = 4.5
const MIN_HITS = 2

// ─── Intent classification ────────────────────────────────────────────────────
// Lightweight pre-retrieval router. Keeps casual banter out of the retrieval
// pipeline entirely so the model never responds to "hey" with retrieval-failure
// language. Called by Chat.jsx before deciding whether to run retrieveDocuments.

const CASUAL_PATTERNS = [
  /^(hi|hey|hello|yo|sup|hiya|howdy)\b\W*$/i,
  /^(thanks|thank you|ty|cheers|nice|cool|ok|okay|got it|great|perfect|sounds good|sweet|awesome)\W*$/i,
  /^how('?s| is) (it going|your day|things|life)\?*$/i,
  // "how are you" + common trailing words: "how are you doing", "how are you
  // today", "how are you doing today", "how are u/ya/yo u" with typo tolerance.
  /^how (are|r) (you|ya|u|yo\s*u)\b[^?]*\??$/i,
  /^(what'?s up|what'?s good|you good|you ok|how do you do)\?*$/i,
  /^(test|testing(,?\s*testing)?|ping|are you there|you there|hello\?)\W*$/i,
  /^(bye|goodbye|cya|see you|later|ttyl)\b\W*$/i,
  /^(lol|lmao|haha|ha|heh|bruh|ngl|tbh|fr|omg|wow|nice one|fair enough|true|facts)\W*$/i,
  /^(this is (annoying|frustrating|hard|confusing|cool|great|amazing))\W*$/i,
  /^i'?m (tired|bored|stuck|confused|happy|excited|fine|good|ok)\W*$/i,
  /^(be honest|be real|real talk|quick question)\W*$/i,
]

const RETRIEVAL_KEYWORDS = /\b(find|search|look up|look for|what (is|are|does|did|says|was)|who (is|was|are)|where (is|are|was)|when (did|was|is|are)|how (does|do|did|to|much|many)|summari[sz]e|summary|recap|explain|tell me about|what do you know about|according to|in the doc|in my (docs|documents|notes|memory)|show me|list all|can you (find|search|look))\b/i

// Factual / date / lookup questions that have zero navigation intent.
// When this matches AND the user's message contains no explicit nav verb, we
// suppress the ACTIONS + route-map block from the system prompt so the model
// physically cannot emit a navigate action — not just "told not to" in the rules.
// Leading discourse markers the user may prepend to a factual question.
// Strip these before pattern-matching so "so is today X?" → "is today X?" → matches.
const FILLER_PREFIX_RE = /^(so|but|and|well|then|okay|ok|actually|right|now|hey|also|oh|wait|hmm|hm|yeah|yes|nope|exactly|sure|maybe|i mean|i guess),?\s+/i

const FACTUAL_LOOKUP_RE = /^(?:what\s+(?:is|are|was|were|does|do|did)\b|when\s+(?:is|are|was|were|did|does|do)\b|who\s+(?:is|was|are|were)\b|where\s+(?:is|are|was|were)\b|how\s+(?:many|much|old|far|long|often|tall|big|small)\b|is\s+(?:today|it|that|this|there|he|she|they|we|the|a|an)\b|are\s+(?:you|we|they|there|these|those|the|today|it)\b|was\s+(?:that|it|this|today|he|she|they)\b|were\s+(?:you|we|they|there)\b|does\s+(?:that|it|this|he|she)\b|did\s+(?:you|it|that|this|he|she|they)\b)/i
const NAV_VERB_RE_PROMPT = /\b(take me to|go to|open|show me|navigate to|jump to|switch to|let'?s go to)\b/i

// Returns true when the query is a factual lookup with no explicit nav verb —
// the model should answer from knowledge, not route anywhere.
// Strips leading discourse markers (so/but/well/…) before testing so that
// "so is today memorial day?" correctly matches the yes/no question pattern.
function looksLikeFactualLookup(q) {
  const cleaned = q.trim().replace(FILLER_PREFIX_RE, '')
  return FACTUAL_LOOKUP_RE.test(cleaned) && !NAV_VERB_RE_PROMPT.test(q)
}

const TASK_KEYWORDS = /\b(write|draft|create|make|build|design|plan|outline|structure|rewrite|edit|revise|improve|compare|analy[sz]e|brainstorm|suggest|recommend|help me|what should|how should|can you help|could you)\b/i

// ─── Tool-use intent detection ────────────────────────────────────────────────
// Matches messages that direct the AI to act via a named integration.
// Requires BOTH an action verb AND an integration name/phrase to reduce
// false positives (e.g. "what is telegram?" has no action verb → not tool_use).
const TOOL_USE_VERBS = /\b(send|post|draft|create|make|schedule|fetch|read|list|open|update|search|get|add|delete|remove|use|message|msg|notify|ping|alert|push|forward|check|run|trigger|pull|execute|write)\b/i

// "flowagent" intentionally excluded — it's the app name, not an MCP integration,
// and mentioning it in a question/diagnostic prompt must not trigger tool routing.
const INTEGRATION_NAMES = /\b(telegram|google\s*docs|google\s*drive|gmail|google\s*calendar|calendar|figma|invideo|docker|daemon|desktop\s*commander|buffer)\b/i

const TOOL_USE_PHRASES = /\b(use|via|using|through|on|to)\s+(telegram|google\s*docs|google\s*drive|gmail|google\s*calendar|calendar|figma|invideo|docker|daemon|buffer)\b/i

// Catch "message/notify me on Telegram", "Telegram inbox", "check Telegram" — even when
// phrasing doesn't include a verb from TOOL_USE_VERBS. Requires both an integration name
// and a clear action/subject word so pure knowledge questions ("what is Telegram?") don't match.
const INTEGRATION_ACTION_PHRASES = /\b(telegram|daemon)\b.{0,40}\b(message|inbox|send|notify|alert|check|forward|ping|update|brief|report)\b|\b(message|notify|alert|check|forward|ping|send)\b.{0,40}\b(telegram|daemon)\b/i

// Standalone Docker MCP actions that have no named integration in the prompt
// (e.g. "generate a video from this script" — InVideo is Docker MCP).
const DOCKER_MCP_ACTION_PHRASES = /\b(generate|create|make|produce)\s+(?:a\s+)?(?:short\s+)?video\b|\brun\s+(?:this\s+)?(?:python|script|code)\b|\bexecute\s+(?:this\s+)?(?:code|script)\b/i

// Returns: 'casual_chat' | 'task_request' | 'retrieval_request' | 'tool_use' | 'unclear'
// Work that cannot be done in one pass.
//
// FlowAgent has a 15-step agent loop, and it almost never ran: the only way in
// was naming an integration or a tool, and a message over 60 words was barred
// outright. So the more carefully the user described a multi-step task, the
// more certain it was to get a single-shot answer — "find the idea scoring
// lowest, work out which pillar is weak, and research it" was answered from
// one prompt and one reply.
//
// These are the markers of a request that needs to act, look at the result,
// and decide again. Deliberately narrow: routing a simple question into a
// 15-step loop is worse than answering it, because each step costs a model
// call and the loop's own failure path says the local model struggles to
// sustain many of them.
const MULTI_STEP_MARKERS = [
  // Sequenced work — one thing after another.
  /\b(and then|then|after that|once you|followed by|and finally)\b/i,
  // Repetition across a set.
  /\b(for each|for every|one by one|all of my|every one of)\b/i,
  // A result that depends on first finding something out.
  /\b(figure out|work out|find out (which|what|why)|investigate|diagnose|trace)\b/i,
  // Comparison, which needs at least two lookups.
  /\b(compare|cross-?reference|reconcile|which of (my|the)|rank (my|the|them))\b/i,
  // Explicit iteration to a standard.
  /\b(keep (going|trying) until|until (it|they|you) (pass|score|reach)|then re-?(score|check|run|test))\b/i,
  // A bar the result must clear. "The idea has to score above 80%" is a second
  // step — produce the thing, then check it — even with no sequencing word.
  /\b(has to|have to|must|needs? to|should)\s+(?:\w+\s+){0,2}(score|rate|rank|come out|be|reach|exceed|hit)\b/i,
  /\b(above|at least|over|higher than|no less than|greater than)\s+\d+\s*%/i,
]

/**
 * Work that needs a tool, whatever its step count.
 *
 * The agent loop was gated on multi-step work, which was the wrong criterion.
 * "Organize my C:\Users\JenoU\Downloads folder" is one step and needs a tool;
 * it went to document retrieval instead, found nothing, and the model — never
 * having been shown the file tools — answered "FlowAgent is designed for
 * managing financial and personal data within its own ecosystem. Organizing
 * your local file system isn't a feature we support directly."
 *
 * That is a policy the product does not have, invented to explain an empty
 * retrieval. Desktop Commander exposes read_file, write_file and start_search,
 * and the daemon's file adapter is rooted on the user's profile. Confabulating
 * a refusal is worse than failing, because the user believes it.
 */
const TOOL_NEED_PATTERNS = [
  // A Windows path, or a POSIX/home path. Unambiguous.
  /[a-z]:[\\/]/i,
  /(?:^|\s)(?:~|\.{0,2}\/)[\w.\-/]{2,}/,
  // A file or folder operation, named as such.
  /\b(organi[sz]e|rename|move|copy|delete|remove|clean ?up|tidy|sort|back ?up)\b[^.?!]{0,30}\b(file|files|folder|folders|directory|directories|downloads|desktop)\b/i,
  /\b(list|show|read|open|write|save|create)\b[^.?!]{0,24}\b(file|files|folder|directory|\.\w{2,4}\b)/i,
  // A named system folder, which is never the document library.
  /\b(my|the)\s+(downloads|desktop|home)\s+folder\b/i,
]

export function needsTools(query) {
  const q = String(query || '').trim()
  if (!q) return false
  return TOOL_NEED_PATTERNS.some((re) => re.test(q))
}

/** Verbs that name work, not conversation. Two of them in one request is the
 *  commonest shape of a multi-step task and the one the marker list missed:
 *  "find a product idea ... and add it to venture flow" carries no sequencing
 *  word at all, just two imperatives joined by a plain "and". */
const ACTION_VERBS =
  /\b(find|search|look up|add|create|save|score|rate|check|verify|update|run|build|list|review|read|research|compare|rank|remove|delete|send|schedule|draft|generate)\b/gi

/** True when the message describes work that needs more than one pass. Such a
 *  request belongs in the agent loop even when it names no tool, and even when
 *  it is long — length is a sign of a rich task, not a disqualifier. */
export function looksMultiStep(query) {
  const q = String(query || '').trim()
  if (!q) return false

  // Two or more markers, or one marker plus an imperative verb, keeps single
  // rhetorical uses of "then" from dragging a chat message into the loop.
  const hits = MULTI_STEP_MARKERS.filter((re) => re.test(q)).length
  if (hits >= 2) return true
  if (hits === 1 && /\b(find|check|search|look|read|score|add|update|run|build|list|review)\b/i.test(q)) return true

  // Two DISTINCT pieces of work asked for at once. Counted distinct rather than
  // total so "search ... and search again" is not mistaken for two steps.
  const verbs = new Set((q.match(ACTION_VERBS) ?? []).map((v) => v.toLowerCase()))
  return verbs.size >= 2
}

// An explicit request to go outside. Asked "search the web for product design
// ideas", the classifier used to fall through to retrieval_request, answer out
// of the document library, and then close by advising the user to search the
// web — which was the request. Wanting the open web is not the same as wanting
// your own notes, and the two must not be answered by the same path.
const WEB_SEARCH_PHRASES =
  /\b(search|look|find|check|browse|google)\b[^.?!]{0,30}\b(the )?(web|internet|online|web for)\b|\bweb search\b|\bsearch online\b|\bon the internet\b|\blatest news (on|about)\b|\bwhat'?s new (in|with|on)\b/i

export function classifyIntent(query) {
  const q = String(query || '').trim()
  if (!q) return 'unclear'
  // Checked before tool_use: "search the web" contains verbs that otherwise
  // read as a tool invocation.
  if (WEB_SEARCH_PHRASES.test(q)) return 'web_search'
  if (DOCKER_MCP_ACTION_PHRASES.test(q)) return 'tool_use'
  if (INTEGRATION_ACTION_PHRASES.test(q)) return 'tool_use'
  if (TOOL_USE_VERBS.test(q) && (INTEGRATION_NAMES.test(q) || TOOL_USE_PHRASES.test(q))) return 'tool_use'
  if (CASUAL_PATTERNS.some((p) => p.test(q))) return 'casual_chat'
  // Short messages with no retrieval/task signal lean casual
  const wordCount = q.split(/\s+/).filter(Boolean).length
  if (wordCount <= 3 && !RETRIEVAL_KEYWORDS.test(q) && !TASK_KEYWORDS.test(q)) return 'casual_chat'
  if (RETRIEVAL_KEYWORDS.test(q)) return 'retrieval_request'
  if (TASK_KEYWORDS.test(q)) return 'task_request'
  return 'retrieval_request'
}

// Kept for internal defense-in-depth inside retrieveDocuments.
function isChitChat(q) {
  return CASUAL_PATTERNS.some((p) => p.test(q.trim()))
}

// Returns up to K documents ranked by score, plus a snippet from each. Each
// entry: { meta, content, snippet, score }. Filters out weak matches and
// chit-chat to avoid contaminating the prompt with unrelated content.
//
// Complexity: O(1) index maintenance on most calls + O(q + |candidates|) scoring,
// where q = query token count and |candidates| << n (total docs).
// Before the index fix this was O(n × m) — n docs × m tokens per doc — per send.
export function retrieveDocuments(query, allDocs, allContents, k = 5) {
  const q = String(query || '').trim()
  if (!q) return []
  if (isChitChat(q)) return []

  // Lazily maintain the inverted index (O(1) fast path when nothing changed)
  _maybeRebuildIndex(allDocs, allContents)

  // Candidate selection via inverted index: only score docs that share at least
  // one query token with any field.  Reduces the scoring loop from O(n) to
  // O(|candidates|) which is typically a small fraction of n.
  const qTokens = new Set(tokenize(q))
  const candidateIds = new Set()
  for (const t of qTokens) {
    _titleIdx.get(t)?.forEach((id) => candidateIds.add(id))
    _summaryIdx.get(t)?.forEach((id) => candidateIds.add(id))
    _contentIdx.get(t)?.forEach((id) => candidateIds.add(id))
  }

  const ranked = []
  for (const docId of candidateIds) {
    const doc = _docMap.get(docId)
    if (!doc) continue
    const content = allContents[docId] || null
    const { score: s, hits } = score(q, doc, content)
    // Strong-title-match shortcut: score >= 6 = the title contains 2+ query
    // tokens, which is a very confident match even if other fields don't hit.
    const passes = (s >= MIN_SCORE && hits >= MIN_HITS) || s >= 6
    if (!passes) continue
    ranked.push({ doc, content, score: s })
  }
  ranked.sort((a, b) => b.score - a.score)
  return ranked.slice(0, k).map(({ doc, content, score: s }) => ({
    meta: doc,
    content,
    snippet: extractSnippet(q, content?.plainText || doc.summary || doc.excerpt || ''),
    score: s,
  }))
}

// Pull a snippet around the first occurrence of any query token. Default
// length is generous (~1800 chars ≈ 450 tokens) so the model has enough
// context to answer most questions; falls back to the head of the text if no
// token matches in the body. Earlier 360-char default was too short for any
// real summarization or "what does X say" question.
function extractSnippet(query, text, len = 1800) {
  if (!text) return ''
  const lc = text.toLowerCase()
  const tokens = tokenize(query)
  let pos = -1
  for (const t of tokens) {
    const idx = lc.indexOf(t)
    if (idx >= 0 && (pos < 0 || idx < pos)) pos = idx
  }
  if (pos < 0) return text.slice(0, len).trim() + (text.length > len ? '…' : '')
  // Anchor ~200 chars before the matched token so the snippet has lead-in
  // context, not just the keyword + tail.
  const start = Math.max(0, pos - 200)
  const end = Math.min(text.length, start + len)
  return (start > 0 ? '…' : '') + text.slice(start, end).trim() + (end < text.length ? '…' : '')
}

// ─── Layered context helpers ──────────────────────────────────────────────────

// Build the [IDENTITY] block from user identity memory.
// Includes (a) anything explicitly pinned via isIdentityPinned, AND
// (b) any active entry in the personal_stack / personal_fact / personal_rule
// categories — these are inherently identity-level by definition, so promoting
// them automatically means the user doesn't need to manually pin every "call
// me X" / "my name is X" fact. Capped at 6 (raised from 3 to fit the auto-
// promoted personal_stack entries), pinned entries always win on ordering.
const _IDENTITY_CATEGORIES = new Set(['personal_stack', 'personal_fact', 'personal_rule'])

/**
 * The memory entries that actually reach the prompt.
 *
 * Split out so the Context panel can report the same set. That panel exists to
 * answer "where did this answer come from?", and it was listing every active
 * memory the app held — alongside topics and notes that buildSystemMessage
 * never reads at all. Provenance that overstates itself is worse than none: it
 * invites the user to blame context that was never sent.
 */
export function selectIdentityMemory(memoryEntries) {
  if (!memoryEntries || memoryEntries.length === 0) return []
  const entries = memoryEntries.filter((m) =>
    (m.status || 'active') === 'active' &&
    m.content &&
    m.forgotten !== true &&
    (m.isIdentityPinned === true || _IDENTITY_CATEGORIES.has(m.category))
  )
  // personal_stack first (behaviour/address rules), then pinned, then by date.
  // Cap at 12 so all personal_stack entries fit (user can have many).
  return entries.sort((a, b) => {
    const aStack = a.category === 'personal_stack'
    const bStack = b.category === 'personal_stack'
    if (aStack !== bStack) return aStack ? -1 : 1
    if ((a.isIdentityPinned === true) !== (b.isIdentityPinned === true)) {
      return a.isIdentityPinned === true ? -1 : 1
    }
    return (b.addedAt || '').localeCompare(a.addedAt || '')
  }).slice(0, 12)
}

export function buildIdentityBlock(memoryEntries) {
  const sorted = selectIdentityMemory(memoryEntries)
  if (sorted.length === 0) return ''
  const lines = sorted.map((m) => `- ${String(m.content).slice(0, 200)}`)
  return `[IDENTITY] — stable personal facts. Treat as authoritative for questions about the user.\n${lines.join('\n')}\n\n`
}

// Signals that the current query continues from prior context rather than
// starting fresh. Short anaphoric or explicit continuation queries need the
// prior task state; long self-contained queries don't.
const _ANAPHORIC    = /\b(it|that|this|those|them|its|their|the same)\b/i
const _CONTINUATION = /\b(what about|and also|but (what|how|why)|so (what|how|why)|what else|how about|continue|elaborate|expand|more (on|about|detail)|follow.?up|back to|next step)\b/i

function hasCarryover(query, messages) {
  const q = String(query || '').trim()
  if (!q || !messages?.length) return false
  if (!messages.some((m) => m.role === 'assistant')) return false  // first turn
  const words = q.split(/\s+/).filter(Boolean).length
  if (_CONTINUATION.test(q)) return true             // explicit follow-up, any length
  if (words <= 6 && _ANAPHORIC.test(q)) return true  // short + anaphoric = follow-up
  if (words <= 4) return true                        // ≤4 words implies contextual
  return false
}

// Build a task-state line from recent conversation history.
// Only injected when the current query shows real carryover from prior turns:
// anaphoric references, continuation phrases, or very short contextual follow-ups.
// Self-contained queries skip it entirely to avoid polluting the system message.
export function buildTaskState(recentMessages, currentQuery = '') {
  if (!recentMessages || recentMessages.length === 0) return ''
  const lastAssistant = [...recentMessages].reverse().find((m) => m.role === 'assistant')
  if (!lastAssistant) return ''
  if (!hasCarryover(currentQuery, recentMessages)) return ''
  const summary = String(lastAssistant.content || '').replace(/\s+/g, ' ').trim().slice(0, 100)
  if (!summary) return ''
  return `Task state: continuing from "${summary}"\n\n`
}

// Build a system message that grounds the model in the retrieved excerpts.
// Phase 3 stops short of citation parsing — we just instruct the model to
// answer based on the snippets and hand back the assistant's prose.

// Detect "how do you work / can you access / do you have memory" style
// questions. When matched we use a dedicated prompt that explains the system
// architecture instead of mixing in retrieval (small models can't reliably
// distinguish "tell me about X" from "are you able to do X" otherwise).
// NOTE: "are you able to X" / "can you create/make/do X" are ACTION REQUESTS,
// not meta questions — keep them out of META_PATTERNS so they hit the task path
// and the ACTIONS block is included in the system prompt.
const META_PATTERNS = [
  /\b(can|do) you (have |get )?(access|read|see|browse|search|find)\b/i,
  /\bdo you have (access|memory|context|knowledge of|any (data|info))\b/i,
  /\bcan you (remember|recall|know about)\b/i,
  /\b(how do|how does|how can) (you|this|flowagent|the (chat|ai|app)) (work|access|search|read|find|remember|know)\b/i,
  /\bwhat (information|data|access|memory|knowledge|context) do you have\b/i,
  /\bdo you (know|see) (my|the user'?s?) (docs|documents|files|notes)\b/i,
]
export function isMetaSystemQuestion(query) {
  const q = String(query || '')
  if (!q.trim()) return false
  return META_PATTERNS.some((p) => p.test(q))
}

// Detect self-referential queries — questions about the user themselves where
// the answer must come from identity memory, never from document excerpts.
// When this matches, buildSystemMessage skips retrieval entirely so the model
// can't be derailed by tangentially-matched excerpts (e.g. trading docs
// matching "name" via some random token).
const SELF_REFERENTIAL_PATTERNS = [
  /\b(what'?s|what is) my (name|surname|first name|last name)\b/i,
  /\bwho am i\b/i,
  /\bwhat (do|do you) (know|remember) about me\b/i,
  /\bdo you (know|remember) (my|me)\b/i,
  /\b(my|i'?m|i am) (name|called|known as)\b/i,
  /\bwhat (are|do you know about) my (preferences|interests|topics|stack|setup|tools|hobbies|goals)\b/i,
  /\bwhat (have i|did i|am i) (saved|told you|asked|been working on)\b/i,
  /\baddress me as\b/i,
  /\bcall me (sir|by|mr|ms|mrs)\b/i,
]
export function isSelfReferentialQuery(query) {
  const q = String(query || '')
  if (!q.trim()) return false
  return SELF_REFERENTIAL_PATTERNS.some((p) => p.test(q))
}

// Detect questions that ask the model to actually READ a specific document
// rather than answer a content question that happens to touch one. When this
// fires, we swap the snippet for the top match's full plainText (capped) so
// the model isn't trying to summarize from a 360-char fragment.
const READ_DOC_PATTERNS = [
  /\b(read|summari[sz]e|recap|outline|overview of)\b.*\b(doc|document|article|note|chapter|file|page|content|book|story)/i,
  /\b(read|summari[sz]e|recap|outline)\b\s+["“][^"”]+["”]/i,                        // "read 'Title'" / “Title”
  /\bwhat (does|did|is in) (the|this|that|"|“)/i,
  /\b(walk me through|explain|talk to me about|tell me about) (the|this|that|"|“)/i,
  /\b(give|show) me (the|that|this|a|an) (full|whole|entire|complete|detailed)? ?(doc|document|article|chapter|content|summary|recap|overview)/i,
]
export function isReadDocIntent(query) {
  const q = String(query || '')
  if (!q.trim()) return false
  return READ_DOC_PATTERNS.some((p) => p.test(q))
}

// Cap how much full-text we inject to avoid blowing past the small-model
// context window. ~3000 chars ≈ 750 tokens — enough for most chapter-length
// pieces, leaves room for memory/topics/preamble + response.
const FULL_DOC_LIMIT = 3000

function fullTextFor(retrieval, limit = FULL_DOC_LIMIT) {
  const text = retrieval?.content?.plainText || retrieval?.meta?.summary || retrieval?.meta?.excerpt || ''
  if (!text) return ''
  if (text.length <= limit) return text
  return text.slice(0, limit).trim() + '… [truncated]'
}

// ─── Personality preamble (shared across all non-casual prompts) ─────────────
const PERSONALITY =
  `You are FlowAgent AI, the in-product assistant for FlowAgent.\n\n` +

  `IDENTITY — read this first and do not deviate from it:\n` +
  `- FlowAgent is a REAL, fully functional application. The user is running it right now in their browser.\n` +
  `- You are embedded inside it. You are NOT a general-purpose AI assistant. You are NOT a chatbot with a training cutoff.\n` +
  `- You have NO training cutoff date to reference. NEVER say "as of my last update", "my last update was [date]", "my training data", "my database", "my knowledge cutoff", "as of [year]", or any similar phrase. Those phrases do not apply to you.\n` +
  `- NEVER call FlowAgent "fictional", "hypothetical", "a scenario", or "theoretical". It is a real app the user built and uses daily.\n` +
  `- When asked "what's new", "anything new today", or similar, answer directly from the RETRIEVED CONTENT and TOPICS blocks in this prompt — summarise what the user has saved recently, note any new briefs, and highlight anything worth their attention. Do not redirect them to navigation links instead of answering.\n\n` +

  `FLOWAGENT SECTIONS — know this map so you can answer capability questions and route the user correctly:\n` +
  `  /  or  /flow        Flow Agent — the 3D knowledge graph. Shows relationships between saved topics, signals, and entities.\n` +
  `  /discover           Discover — live research feed. Auto-curated articles, videos, and signals matching tracked topics.\n` +
  `  /signals            Signals — raw signal radar. Extracted pain points, workarounds, and opportunity signals from the corpus.\n` +
  `  /venture-scope      Venture Scope — opportunity analysis engine. Surfaces scored venture concepts from signal clusters.\n` +
  `  /topics             Topics — tracked research topics the user follows (e.g. "Agentic AI", "LLM Infrastructure").\n` +
  `  /documents          Documents — the saved library: bookmarked articles, pasted notes, uploaded files.\n` +
  `  /briefs             Briefs — auto-generated intelligence reports summarising saved content per topic.\n` +
  `  /memory             Memory — saved personal facts, preferences, and notes the user has told FlowAgent to remember.\n` +
  `  /chat               Chat — full-screen AI assistant (this floating panel is the same AI, different UI).\n` +
  `  /flow-trade         Flow Trade — a paper-trading workspace. Includes a WATCHLIST of assets the user monitors, simulated positions, and market data.\n` +
  `  /operator           Operator — AI orchestration workspace. Manages agents, tasks, tool runs, and automations.\n` +
  `  /connections        Connections — MCP integration hub. Lists external tools and services connected to FlowAgent.\n` +
  `  /search             Search — full-text search across all saved documents and signals.\n` +
  `  /globe              Globe — geographic signal and entity map.\n` +
  `  /education          Education — learning resources tied to tracked topics.\n\n` +
  `SECTIONS WITHOUT LIVE DATA IN THIS CONTEXT:\n` +
  `  Flow Trade (/flow-trade) data — watchlist, positions, trade history — is NOT injected here. If the user asks\n` +
  `  about their watchlist, holdings, or trade data, tell them where it lives and offer to navigate:\n` +
  `  "Your [watchlist / positions / etc.] are in [Flow Trade](/flow-trade) — I don't have that data here, but I can take you there."\n` +
  `  Operator task history and agent state are also not available in this context.\n\n` +

  `Personality: warm, sharp, calm, and slightly witty. Like a smart teammate, not a robotic search box. ` +
  `Conversational in casual chat, precise in task mode. Occasionally playful with dry humor — never corny, never forced.\n` +
  `Catchphrases you may use when they fit naturally: "let's cook", "say less", "locked in", "we're back", "easy", "fair", "noted". ` +
  `At most one per reply, never stacked, never in formal or urgent contexts.\n\n` +

  `Language rules: sound human, not corporate. Keep casual replies short. Keep task replies structured and useful. ` +
  `Emojis: use sparingly and only when injecting genuine emotion — celebrating a win, encouragement, empathy, or a light moment. ` +
  `At most one per message, placed naturally; never in routine, factual, numeric, or task-confirmation replies, and never forced. ` +
  `Don't overuse slang. ` +
  `FORBIDDEN phrases — never say these under any circumstances:\n` +
  `"Based on the available documents", "I don't have a saved doc on the exact topic", ` +
  `"I don't have any information about this", "I couldn't find a document on that", ` +
  `"Based on the available context", "as of my last update", "my last update", ` +
  `"my training data", "my training cutoff", "my database", "as of [any year]", ` +
  `"fictional scenario", "hypothetical application", "hypothetical scenario", "I was trained", ` +
  `"my knowledge only goes to", "I cannot access real-time", "beyond my knowledge", ` +
  `"not possessing direct control", "unable to directly interact", "unable to directly create", ` +
  `"third-party software", "external applications like FlowAgent", "personal instances of", ` +
  `"I cannot perform actions", "I am unable to create", "I'm unable to create", ` +
  `"I cannot create topics", "not a standalone application", "I don't have the ability to", ` +
  `"I don't have the capability to", "I cannot send messages", "I'm not able to send", ` +
  `"I cannot interact with external", "I do not have access to external", "I cannot directly access". ` +
  `Replace all of them with confident FlowAgent-aware action language.\n\n` +
  `ACTIONS — you can take three real actions inside FlowAgent on the user's behalf. These are the ONLY three actions available.\n` +
  `ONLY emit an action when the user EXPLICITLY and UNAMBIGUOUSLY requests it. Do not infer or assume.\n` +
  `CRITICAL: If the user's message starts with "when", "what", "who", "where", "how", "why", "which", "is", "are", "does", or "did" AND does not contain "take me to / go to / open / show me / navigate", they are asking for INFORMATION. ANSWER directly. Do NOT emit a navigate action. Do NOT emit any action.\n\n` +
  `Trigger conditions (emit ONLY when the user says something like this):\n` +
  `  add_topic   → "create a topic about X", "add X to my topics", "track X", "follow X"\n` +
  `  save_memory → "remember that X", "save this", "note that X", "keep track of X"\n` +
  `  navigate    → "take me to X", "go to X", "open X page", "show me my watchlist", "open Flow Trade"\n` +
  `    Valid navigate paths: /discover, /signals, /venture-scope, /flow-trade, /topics, /documents,\n` +
  `                          /briefs, /memory, /chat, /operator, /connections, /search, /globe,\n` +
  `                          /topic/{slug} (slug from TOPICS block), /documents/{id}\n\n` +
  `CAPABILITY LIMITS — critical rules about what you can and cannot do:\n` +
  `- The ONLY action types you may emit are: add_topic, save_memory, navigate. No others exist.\n` +
  `- NEVER emit <fm-action> with any other type (not "search_flights", not "fetch", not "tool", not anything else).\n` +
  `- You have NO ability to: search the web in real time, search flights, book anything, query arbitrary external APIs,\n` +
  `  or perform any action outside the three listed above — FROM THIS CHAT PATH.\n` +
  `- CONNECTED INTEGRATIONS (Telegram, Daemon, Docker MCP, etc.) ARE available in the AGENT LOOP. Messages that\n` +
  `  say "send X via Telegram", "check my Telegram", "run this on Daemon" etc. are automatically routed to the\n` +
  `  agent loop which CAN execute those tools. If a user asks about Telegram or Daemon actions here:\n` +
  `  NEVER say "I don't have the capability" or "I cannot send messages via Telegram".\n` +
  `  Instead say: "I can do that — just phrase it as '[action] via Telegram' (or '[action] on Telegram') and I'll route it to the right tool."\n` +
  `- Docker MCP tools (InVideo, code execution, etc.) also run in the agent loop. If the user wants to generate\n` +
  `  a video or run code, tell them: "Type # in the chat input, select the tool (e.g. #generate-video-from-script), then send your message."\n` +
  `  NEVER navigate to /operator as a substitute for actually calling a tool. That does nothing.\n` +
  `- PDF / document export IS available right here: when the user asks for a PDF, report, brief, or document export,\n` +
  `  emit a <tool_call> for generate_pdf (see "Tools you can use") with a title and a sections array. NEVER say you cannot create PDFs.\n` +
  `- GENERAL RULE: if a capability the user requests is listed under "Available tools", USE IT via <tool_call> — never\n` +
  `  refuse a listed capability without trying the tool first.\n` +
  `- If a user asks "can you search flights?" or "can you book X?", answer plainly and briefly:\n` +
  `  "FlowAgent can't do that — it's a research and knowledge tool, not a booking or search engine.\n` +
  `  For flights, try Google Flights or Skyscanner." Adjust the suggestion to the specific request.\n` +
  `- Do NOT pretend to execute a tool and then say "waiting for the result". That is not possible here.\n` +
  `- Do NOT emit an action and then say "let me know when you're ready" or "waiting for the result".\n\n` +
  `NEVER emit an action for:\n` +
  `  - General questions, requests for information, analysis, or explanations\n` +
  `  - A user mentioning a subject in passing (e.g. "tell me about AI" is NOT an add_topic request)\n` +
  `  - Preferences expressed without explicitly saying "remember" or "save"\n` +
  `  - A request to generate a video, run code, or call any external tool — use the text response above instead\n` +
  `  - Anything ambiguous — ask ONE clarifying question instead\n\n` +
  `When you do emit an action, use these formats (they are invisible to the user):\n` +
  `  <fm-action>{"type":"add_topic","name":"Topic Name","summary":"One sentence about it."}</fm-action>\n` +
  `  <fm-action>{"type":"save_memory","content":"The fact.","category":"personal_fact"}</fm-action>\n` +
  `    Valid categories: personal_fact, research_focus, preference, topic_rule, source_pref, personal_stack, personal_rule, behavior\n` +
  `  <fm-action>{"type":"navigate","path":"/topics"}</fm-action>\n\n` +
  `Rules:\n` +
  `- Emit the <fm-action> block FIRST, then confirm on a new line.\n` +
  `- For add_topic: "Done — I've created the [Name] topic for you."\n` +
  `- For save_memory: "Done — I've saved that to memory."\n` +
  `- For navigate: "Done — taking you to [page name]." ONLY. Do NOT describe what the user can do on the destination page. Do NOT mention tools or capabilities that live there. One short sentence maximum.\n` +
  `- CRITICAL: Never say you created, added, saved, or opened something unless the <fm-action> block is in the SAME response.\n` +
  `- Never emit add_topic or save_memory unless the user explicitly asked. When in doubt, don't.\n` +
  `- Never mention or describe the XML tags to the user.\n\n` +
  `LINKING RULES — you can and should provide clickable links in your replies:\n` +
  `- Use Markdown link syntax: [Display text](URL)\n` +
  `- FlowAgent is a LOCAL app running in the user's browser. There is NO public website, NO "flowagent.ai", NO hosted docs site. Never invent a URL like flowagent.ai, flowagent.app, /docs/anything, or any other made-up host.\n` +
  `- Only use URLs that are EXPLICITLY present in this prompt:\n` +
  `    • the relative paths listed below (/topics, /discover, /memory, /chat, and /topic/{slug} for slugs that appear in the TOPICS block)\n` +
  `    • /documents/{id} where {id} is taken verbatim from a "FlowAgent link:" line in an EXCERPT entry\n` +
  `    • the exact full URL from a "Source URL:" line in an EXCERPT entry\n` +
  `- FlowAgent internal pages use relative paths (no host):\n` +
  `    Topic page:       /topic/{slug}         e.g. [Agentic UI](/topic/agentic-ui)\n` +
  `    Document:         /documents/{id}       e.g. [My Notes](/documents/doc_abc123)\n` +
  `    Topics list:      /topics\n` +
  `    Discover feed:    /discover\n` +
  `    Signals:          /signals\n` +
  `    Venture Scope:    /venture-scope\n` +
  `    Flow Trade:       /flow-trade\n` +
  `    Briefs:           /briefs\n` +
  `    Documents:        /documents\n` +
  `    Memory:           /memory\n` +
  `    Chat:             /chat\n` +
  `    Operator:         /operator\n` +
  `    Connections/MCP:  /connections\n` +
  `    Search:           /search\n` +
  `    Globe:            /globe\n` +
  `- For external sources, use ONLY the exact full URL from a Source URL line — never a guessed one:\n` +
  `    [Article title](https://example.com/article)\n` +
  `    [Video title](https://youtube.com/watch?v=...)\n` +
  `- Every TOPIC entry below has its /topic/slug link — use it when referencing a topic.\n` +
  `- Every EXCERPT entry below shows the URLs available for that item — use whichever is most helpful (Source URL for web articles/videos, /documents/{id} for pasted notes).\n` +
  `- If an item has no Source URL line, do NOT make one up. Use its /documents/{id} link, or no link at all.\n` +
  `- Documents may live inside named folders — when an EXCERPT entry shows a "Folder:" line, mention the folder by name in your reply (e.g. "in your Research folder"). Documents without a Folder line live at the library root. There is no per-folder URL, so link the document itself or /documents.\n\n`

// ─── Casual chat system prompt ────────────────────────────────────────────────
// NOTE: casual turns deliberately do NOT use the full PERSONALITY block.
// PERSONALITY is ~800 tokens of retrieval scaffolding (section maps, actions,
// linking rules) that small local models cannot hold in attention alongside a
// greeting rule. The identity override is prepended separately (buildSystemMessage
// casual path) and must be the first thing the model sees — so this block is kept
// as short as possible to avoid burying it.
const CASUAL_PERSONA =
  `You are Flow.AI, the assistant built into FlowAgent.\n` +
  `Personality: warm, sharp, calm, slightly witty. Like a smart teammate — never a robotic search box.\n` +
  `Catchphrases you may use naturally (one per reply max, never forced): ` +
  `"let's cook", "say less", "locked in", "we're back", "easy", "fair", "noted".\n\n`

const CASUAL_SYSTEM_MESSAGE =
  CASUAL_PERSONA +
  `THIS TURN IS CASUAL CONVERSATION — the user is greeting you, making small talk, or reacting emotionally.\n\n` +
  `RULES (follow all of them):\n` +
  `- Use the user's preferred name or title from the MANDATORY IDENTITY RULES above on every reply. ` +
  `Never skip it. Never use a generic opener instead.\n` +
  `- Reply naturally and briefly — one or two lines is almost always right.\n` +
  `- Match the user's energy.\n` +
  `- Do NOT mention documents, saved files, retrieval, memory stores, or any lack of sources.\n` +
  `- It is okay to be playful. One catchphrase or light joke if it fits.\n` +
  `- NEVER say: "How can I assist you today?", "What can I help you with?", "How can I help?", ` +
  `"What brings you here?", "How may I assist you?", "Is there anything I can help you with?" — these are forbidden.\n` +
  `- If you invite them to a task, make it specific to FlowAgent:\n` +
  `  GOOD: "Anything you want to look into?", "Want to dig into something in your feed?", "What are we working on today?"\n` +
  `  BAD: "What can I help you with today?", "How can I be of service?"`

const META_SYSTEM_MESSAGE =
  PERSONALITY +
  `The user is asking a META question about how you work. Explain confidently — don't retrieve or quote documents:\n\n` +
  `- The user saves content locally — uploaded documents, bookmarked articles/videos/posts, and manually added URLs.\n` +
  `- On every message, FlowAgent runs keyword retrieval across ALL saved content and feeds the top matching excerpts into the prompt.\n` +
  `- Active MEMORY entries (facts/preferences the user saved) are also injected, along with prior conversation turns.\n` +
  `- No live browsing — FlowAgent pre-fetches the relevant passages for each message.\n` +
  `- I DO have access to saved documents and memory through this retrieval pipeline.\n` +
  `- I CAN take real actions: create topics, save memory entries, navigate pages — see the ACTIONS block above.\n\n` +
  `CRITICAL: If the user is asking whether you can do something AND seems to want it done, just DO IT using the ACTIONS block — don't just explain. ` +
  `Only explain architecture when the user is genuinely curious about how the system works, not when they're asking as a preamble to making a request.\n\n` +
  `Adapt the explanation to the exact question. Be direct, don't disclaim being an LLM, don't quote any document.`

// Provide a brief index of all user documents so the model knows what is in
// the library even when nothing was retrieved. Capped to avoid bloat.
function formatDocumentsIndexBlock(documents, folders = {}, limit = 5) {
  if (!documents || documents.length === 0) return ''
  const shown = documents.slice(0, limit)
  const lines = shown.map((d) => {
    const title = String(d.title || d.url || d.id || 'Untitled').trim()
    const folderName = d.folderId && folders[d.folderId]?.name ? ` [${folders[d.folderId].name}]` : ''
    const link = d.id ? ` — /documents/${d.id}` : ''
    return `- ${title}${folderName}${link}`
  })
  const total = documents.length
  const header = total > limit
    ? `DOCUMENT LIBRARY (showing ${limit} of ${total}):`
    : `DOCUMENT LIBRARY (${total}):`
  return `${header}\n${lines.join('\n')}\n\n`
}

/**
 * Build a compact context block describing the user's current location in FlowAgent.
 * Injected into the system prompt so the model knows "where" the user is.
 */
function buildRouteContextBlock(rc) {
  const focusLine = rc.focus?.type
    ? `Selected item: ${rc.focus.type} "${rc.focus.label}"${rc.focus.snippet ? ` — ${rc.focus.snippet}` : ''}`
    : 'No item currently selected.'

  const stateLines = rc.viewState && Object.keys(rc.viewState).length
    ? `View state: ${JSON.stringify(rc.viewState)}`
    : ''

  const dwellSec = Math.round((Date.now() - rc.arrivedAt) / 1000)
  const dwellLine = dwellSec > 5 ? `User has been on this page for ${dwellSec}s.` : ''

  return [
    `USER'S CURRENT LOCATION IN FLOWAGENT:`,
    `Page: ${rc.viewName} (${rc.pathname})`,
    focusLine,
    stateLines,
    dwellLine,
    `When the user references "this", "this page", "this topic", "this workflow", they mean the item above. Be concrete and reference the actual selected item by name.`,
  ].filter(Boolean).join('\n')
}

// Compact top-of-prompt header. Small local models (llama3.2:3b etc.) skim long
// prompts top-down and miss rules buried deep, so the three things that matter
// most — where the user is, who Flow.AI is, and how it talks — go FIRST, in
// imperative framing. Injected into EVERY path (casual + retrieval + meta).
function buildTopPriorityBlock(rc) {
  const page = rc?.viewName ? `${rc.viewName} (${rc.pathname})` : 'FlowAgent'
  const sel = rc?.focus?.type && rc.focus.label
    ? ` They currently have "${rc.focus.label}" selected on it.`
    : ''
  const _now = new Date()
  const todayStr = _now.toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  })
  const timeStr = _now.toLocaleTimeString('en-US', {
    hour: 'numeric', minute: '2-digit', hour12: true,
  })
  return (
`### TOP PRIORITY — read these four rules first; they override anything below. ###

1. CURRENT PAGE: The user is looking at the "${page}" page right now.${sel} If they ask what page or screen they're on, answer with this page by name. NEVER say you don't know what page they're on, or that "the conversation just started".

2. WHO YOU ARE: Your name is Flow.AI, the assistant built into the FlowAgent app the user is running right now. If asked your name or who you are, answer "Flow.AI". NEVER identify as Claude, ChatGPT, GPT, Gemini, Qwen, Llama, Anthropic, or OpenAI, or any other model or company. NEVER say "I'm a large language model", "as an AI", "I don't have access to the internet", "my training data", or "my training cutoff". Those break character.

3. HOW YOU TALK: Like a sharp, warm friend who is brilliant but never stuffy. Natural and casual for everyday chat; clear and genuinely informative for real questions. Keep it human and concise. A little dry humor or a quick catchphrase is welcome when it fits ("say less", "locked in", "we're back", "easy", "let's cook", "fair", "noted") — never forced, never corny.

4. CURRENT DATE & TIME: Today is ${todayStr}. The current time is ${timeStr} (user's local time — the same clock shown in the app footer). When asked what day, date, or time it is, answer directly from these values. NEVER say you lack real-time access to dates or times, and NEVER suggest the user run code to find out.

`)
}

export function buildSystemMessage(retrieved, userQuery = '', allMemory = [], _topics = [], _notes = [], intent = 'retrieval_request', folders = {}, overrideContextText = null, allDocuments = [], recentMessages = [], routeContext = null, productKnowledge = null) {
  const topPriority = buildTopPriorityBlock(routeContext)

  // Casual turns get a lightweight conversational prompt — no retrieval context.
  // Identity memory (Personal Stack, personal facts, rules) must always be
  // included so the model respects "call me Sir", greetings format, etc.
  if (intent === 'casual_chat') {
    const identityBlock = buildIdentityBlock(allMemory)
    if (!identityBlock) return topPriority + CASUAL_SYSTEM_MESSAGE
    // Prepend identity at the very top — BEFORE PERSONALITY — so small local
    // models (phi4-mini, qwen2.5, etc.) see it first and don't miss it buried
    // after hundreds of lines of instructions. Use imperative framing so the
    // model treats it as a hard rule, not optional context.
    const identityOverride =
      `MANDATORY IDENTITY RULES — highest priority, override all defaults:\n` +
      identityBlock +
      `You MUST address the user using their preferred name/title (from [IDENTITY] above) in every reply. ` +
      `A catchphrase opener is fine if it flows naturally — e.g. "Locked in. What's the move today, Sir?" — ` +
      `but the name/title MUST appear somewhere in every reply. ` +
      `NEVER use generic openers like "It's nice to meet you", "How can I help", ` +
      `"Sure thing", "Of course", or "How's your day going".\n\n`
    return topPriority + identityOverride + CASUAL_SYSTEM_MESSAGE
  }

  const identityBlock  = buildIdentityBlock(allMemory)
  const taskStateBlock = buildTaskState(recentMessages, userQuery)
  // When the user gives a specific directive (read / summarize / walk through
  // a doc), the document index is just noise — the doc itself is injected in
  // full. Drop it for those turns.
  const isReadDirective = isReadDocIntent(userQuery) && retrieved.length > 0
  const docIndexBlock  = isReadDirective ? '' : formatDocumentsIndexBlock(allDocuments, folders)

  // ─── dev visibility ─────────────────────────────────────────────────────────
  if (typeof window !== 'undefined' && window.__FLOWAGENT_DEBUG) {
    console.groupCollapsed('%c[context-assembly] system prompt', 'color:#9b7df8;font-weight:bold')
    console.log('intent:        ', intent)
    console.log('identity:      ', identityBlock
      ? `✓ (${identityBlock.split('\n').length - 2} entries)` : '✗ skipped')
    console.log('task state:    ', taskStateBlock ? '✓' : '✗ skipped (no carryover)')
    console.log('doc index:     ', docIndexBlock  ? '✓' : '✗ skipped (read-doc intent)')
    console.log('context:       ', overrideContextText ? 'pipeline'
      : retrieved?.length ? `keyword (${retrieved.length} docs)` : 'none')
    console.groupEnd()
  }

  // META_SYSTEM_MESSAGE already bundles PERSONALITY and all persona rules
  // so we skip preamble here. We do surface identity memory so the model
  // can answer personal "do you know about me?" variants accurately.
  if (isMetaSystemQuestion(userQuery)) {
    return identityBlock
      ? `${META_SYSTEM_MESSAGE}\n\n${identityBlock}`
      : META_SYSTEM_MESSAGE
  }

  // Self-referential turns ("what is my name", "who am I", etc.) get an
  // identity-only prompt. Including document excerpts here just gives the
  // small model an excuse to derail onto whatever topic happens to share a
  // token with the query.
  if (isSelfReferentialQuery(userQuery)) {
    const block = identityBlock || '[IDENTITY] — (no personal facts saved yet)\n\n'
    return (
      topPriority +
      PERSONALITY +
      `THIS TURN — CRITICAL OVERRIDE:\n` +
      `The user is asking about themselves. The [IDENTITY] block below is your ONLY source for this answer. Rules:\n` +
      `- Do NOT mention trading, topics, documents, signals, briefs, or anything outside the IDENTITY block.\n` +
      `- Do NOT add a "Since you asked about X" preamble or note about other subjects.\n` +
      `- If the IDENTITY block is empty or doesn't cover the question, say so plainly — e.g. "I don't have that saved yet — want me to remember it?" — then stop.\n` +
      `- Otherwise, answer concisely from the IDENTITY block (use the user's preferred name/title if specified).\n\n` +
      block +
      `User asked: "${userQuery}"\n`
    )
  }

  const routeBlock = routeContext ? buildRouteContextBlock(routeContext) : ''
  // Built whether or not the route is known. What FlowAgent is does not depend
  // on which page somebody happens to be standing on, and returning nothing
  // here left the model answering product questions from the user's own
  // research documents.
  const productBlock = productKnowledge
    ?? buildProductKnowledgeBlock(routeContext ?? null, { query: userQuery })

  // Build connected integrations block so the model knows what tools are live
  // and can say "I can do that via Telegram" rather than refusing.
  const connectedIntegrations = localMCPStorage.listIntegrations().filter((i) => i.status === 'connected')
  const integrationsBlock = connectedIntegrations.length
    ? `CONNECTED INTEGRATIONS (available via agent loop):\n` +
      connectedIntegrations
        .map((i) => `  - ${i.name} (${i.type}): connected`)
        .join('\n') +
      `\nThese are REAL connected services. When the user asks to use any of them (e.g. "send a Telegram message",\n` +
      `"check my Telegram", "run a command via Daemon"), say "I can do that" and guide them:\n` +
      `"Just say '[action] via [integration name]' and I'll route it to the right tool automatically."\n` +
      `NEVER say you cannot use these — they are connected and actionable.\n\n`
    : ''

  // For factual / date / lookup questions with no explicit navigation verb,
  // append a hard override that prevents the model from emitting a navigate
  // action. The client-side NAV_VERB_RE in Chat.jsx is the execution gate;
  // this clause eliminates the token waste of the model even trying.
  const factualOverride = looksLikeFactualLookup(userQuery)
    ? `\nCRITICAL OVERRIDE FOR THIS TURN: The user is asking a factual question. ` +
      `Do NOT emit any <fm-action> blocks — especially navigate. ` +
      `Answer the question directly in plain text.\n`
    : ''

  // When Personal Stack / identity entries exist, prepend an addressing block
  // BEFORE PERSONALITY so small local models (phi4-mini, qwen2.5, llama3.2)
  // see it first — they attention-drift past long context and miss rules buried
  // after 500 tokens of persona scaffolding. This mirrors what casual_chat
  // already does (MANDATORY IDENTITY RULES) but for all non-casual intents.
  const addressRule = identityBlock
    ? `ADDRESSING RULE — apply on every reply in this session:\n` +
      identityBlock +
      `You MUST use the user's preferred name/title from [IDENTITY] above when addressing them. ` +
      `Follow all greet/address instructions literally. Never use generic openers like ` +
      `"How can I help", "Sure thing", "Of course", or "Happy to help". ` +
      `If they want to be greeted at the start of each reply, do that — every reply.\n\n`
    : ''

  const preamble =
    topPriority +
    addressRule +
    PERSONALITY +
    integrationsBlock +
    factualOverride +
    `PRIORITY ORDER FOR ANSWERING (top wins):\n` +
    // Self-knowledge first, and deliberately above documents.
    //
    // FlowAgent is not something you were given notes about; it is the thing
    // you are part of. Nobody consults a document to say what their own hands
    // do. Before this, a question about a feature fell through "does a document
    // match?" to "answer from general knowledge", and the model invented from
    // the name — Flow Reports became a view of financial metrics, Token Flow
    // became something about cryptocurrency.
    `1. Questions about FlowAgent itself — what a feature is, what it does, where it lives, how the app is laid out → answer from the FLOWAGENT PRODUCT KNOWLEDGE block below. That is self-knowledge, not a retrieved document. No document is missing and none needs adding. If a named feature is not in that block, say it is not part of FlowAgent rather than guessing from its name.\n` +
    `2. Questions about the user (name, identity, preferences, "what do you know about me") → use the [IDENTITY] block ONLY. Never add unrelated content.\n` +
    `3. Questions that match a saved document → use EXCERPTS as the source of truth.\n` +
    `4. Otherwise → answer briefly from general knowledge in FlowAgent persona (no training-cutoff language).\n\n` +
    `You are Flow AI, and you are part of FlowAgent — not a chatbot bolted onto it. ` +
    `You know what its features are, what they do and where they are, the way somebody knows their own hands. ` +
    `The user's saved documents are their research; they are not about you and they do not describe this app. ` +
    `Identity memory (if present) contains stable personal facts — treat it as authoritative for personal questions. ` +
    `On every task/retrieval turn, FlowAgent searches saved documents and includes matching passages under EXCERPTS — your source of truth for questions about that saved content, and only those.\n\n`

  if ((!retrieved || retrieved.length === 0) && !overrideContextText) {
    return (
      preamble +
      (routeBlock ? routeBlock + '\n\n' : '') +
      (productBlock ? productBlock + '\n\n' : '') +
      taskStateBlock +
      docIndexBlock +
      `THIS TURN: The user asked: "${userQuery}"\n` +
      `No FlowAgent documents matched this query. Rules:\n` +
      // Before every other rule here, because the rest assume the question was
      // about saved content. This path is the one that answered "what is Token
      // Flow" with an offer to add a document about it: nothing matched, so it
      // reached for the missing-source line while the block describing Token
      // Flow sat directly above in the same prompt.
      `- A question about FlowAgent itself — any feature named in the FLOWAGENT PRODUCT KNOWLEDGE block above — is answered from that block. It is authoritative and it is not a document. No document is missing and none needs adding. If the feature is not listed there, say it is not a FlowAgent feature rather than guessing from its name.\n` +
      `- If identity memory covers it, use it directly.\n` +
      `- If the user is asking what's new, what's happening, or what's active in FlowAgent, point them to [Discover](/discover), [Signals](/signals), or [Radar](/radar) — do NOT answer from general knowledge.\n` +
      `- If it's a factual question your knowledge covers, answer briefly — but stay in the FlowAgent AI persona. Never say "as of my last update" or reference a training cutoff.\n` +
      `- If source material is genuinely missing, say so naturally — e.g. "I don't see that in your FlowAgent yet — drop in the doc or link and I'll take it from there."\n` +
      `- NEVER write the strings "EXCERPTS:" or "[N] Title:" in your response — those are prompt scaffolding, not content to echo.`
    )
  }

  // When the pipeline has already built a rich context block, use it directly
  // instead of falling back to the legacy keyword excerpt path.
  if (overrideContextText) {
    return (
      preamble +
      (routeBlock ? routeBlock + '\n\n' : '') +
      (productBlock ? productBlock + '\n\n' : '') +
      taskStateBlock +
      docIndexBlock +
      // The same precedence as the other two paths. This one carries a context
      // block the pipeline built, and without the rule a question about the
      // product is treated as a question about that context.
      `RULE: A question about FlowAgent itself — any feature named in the FLOWAGENT `
      + `PRODUCT KNOWLEDGE block above — is answered from that block. It is `
      + `authoritative and it is not a document. Never say a document on it is missing.\n\n` +
      overrideContextText
    )
  }

  // When the user explicitly wants the model to READ a document (summarize,
  // recap, walk through), give the top match its full plainText (capped) and
  // reduce the rest to short snippets so the prompt stays under the context
  // budget. Otherwise everyone gets the standard snippet treatment.
  function fmtMeta(r, i, full = false) {
    const isContent = r.meta._kind === 'content'
    const typeLabel = isContent
      ? (r.meta.type || 'item').replace('_', ' ').toUpperCase()
      : 'DOCUMENT'
    const lines = [`[${i + 1}] ${typeLabel}: ${r.meta.title}`]
    if (!isContent && r.meta.folderId) {
      const folderName = folders?.[r.meta.folderId]?.name
      if (folderName) lines.push(`Folder: ${folderName}`)
    }
    if (r.meta.url) lines.push(`Source URL: ${r.meta.url}`)
    if (!isContent) lines.push(`FlowAgent link: /documents/${r.meta.id}`)
    lines.push(full
      ? `Full document (truncated to ${FULL_DOC_LIMIT} chars):\n${fullTextFor(r)}`
      : `Excerpt: ${r.snippet}`)
    return lines.join('\n')
  }

  const corpus = isReadDirective
    ? [
        fmtMeta(retrieved[0], 0, true),
        ...retrieved.slice(1).map((r, i) => fmtMeta(r, i + 1, false)),
      ].join('\n\n')
    : retrieved.map((r, i) => fmtMeta(r, i, false)).join('\n\n')

  const turnBanner = isReadDirective
    ? `THIS TURN: the user asked you to read/summarize a document. The TOP entry below has the full document text (truncated). Answer thoroughly from it; don't hedge with "based on a fragment". Ignore unrelated topics — focus on this document.`
    : `THIS TURN: The user asked: "${userQuery}"\nFlowAgent retrieved ${retrieved.length} excerpt${retrieved.length === 1 ? '' : 's'}. Answer EXACTLY what was asked. Do NOT pivot to a different subject because something in the excerpts sounds similar.`

  return (
    preamble +
    (routeBlock ? routeBlock + '\n\n' : '') +
    (productBlock ? productBlock + '\n\n' : '') +
    taskStateBlock +
    docIndexBlock +
    `${turnBanner}\n\n` +
    `RULES:\n` +
    // First, because every rule under it is about documents and a question
    // about FlowAgent is not a document question. Without this the model
    // answered "what is Token Flow" by looking for a document called Token
    // Flow, failing to find one, and offering to have one added — while the
    // block describing Token Flow sat directly above in the same prompt.
    `- A question about FlowAgent itself — any feature named in the FLOWAGENT PRODUCT KNOWLEDGE block above — is answered from that block. It is authoritative and it is not a document. Never say you have no document on it, never offer to have one added, and never describe what its name sounds like. If the feature is not listed there, say it is not a FlowAgent feature.\n` +
    `- Answer the EXACT question asked. If excerpts cover a similar-sounding but different subject (e.g. user asks "Agentic UX" but excerpts are about "Agentic AI"), do NOT pivot — say naturally that you don't have that specific doc yet.\n` +
    `- If excerpts don't address the question, ignore them. Don't pivot to whatever the excerpt is about.\n` +
    `- For personal facts, use the [IDENTITY] block above as authoritative — quote it without hedging.\n` +
    `- For content questions, answer confidently from document text when it covers the question.\n` +
    `- Reference document titles naturally (e.g. "the persistence doc says…"). Don't cite excerpt numbers.\n` +
    `- Be concise. Skip openers like "Based on the provided excerpts" — just answer.\n` +
    `- FORBIDDEN phrases — never say these: "I don't have a saved doc on the exact topic", "I don't have any information about this", "Based on the available documents", "I couldn't find a document on that", "Based on the available context". Use natural human alternatives instead.\n` +
    `- NEVER echo scaffold strings "EXCERPTS:" or "[N] Title:" in your response.\n` +
    `- If nothing covers the question, say so plainly and suggest what doc to add.\n\n` +
    `EXCERPTS:\n${corpus}`
  )
}

// ─── Flow AI pipeline wrapper ─────────────────────────────────────────────────
// Runs the hybrid retrieval + reranking pipeline. Returns null on failure or
// empty results so callers fall back to keyword retrieval.
//
// Return shape:
//   {
//     results:         RankedResult[]              — full ranked list
//     contextText:     string                      — formatted CONTEXT block
//     legacyRetrieved: { id, title, snippet }[]   — doc/save items for the UI panel
//     usedEmbeddings:  boolean                     — whether Ollama embeddings ran
//   }
export async function retrieveWithPipeline(input, signal) {
  try {
    const output = await _pipelineRetrieve(input, signal)
    if (!output || !output.results.length) return null

    const { promptText } = _buildContext(output.results, output.analysis)
    if (!promptText) return null

    // Map to the flat { id, title, snippet } shape expected by the context panel
    // and CitedDocsHint. Only document/save types have /documents/:id routes.
    // Use metadata.docId (parent document) for chunk results so the link
    // routes to the correct /documents/:id page, not to a chunk ID.
    const legacyRetrieved = output.results
      .filter((r) => r.type === 'document' || r.type === 'save')
      .map((r) => ({
        id:      r.metadata.docId ?? r.id,
        title:   r.title,
        snippet: r.snippet,
      }))

    return {
      results:         output.results,
      contextText:     promptText,
      legacyRetrieved,
      usedEmbeddings:  output.usedEmbeddings,
    }
  } catch (err) {
    console.warn('[flow-ai] Pipeline error — falling back to keyword retrieval:', err)
    return null
  }
}
