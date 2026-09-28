// daemon/src/core/agents/flowResearchAgent.ts
//
// Retrieves sources, compares them, extracts evidence, proposes candidate
// knowledge. The first capability migrated onto the agent contract.
//
// ── What it does differently from the research producer ──────────────────────
//
// The scheduled producer files documents. This agent produces *evidence* —
// claims with a stance, a source and a reliability — which is the thing the
// rest of the loop can reason over. A document sitting in a folder cannot
// support or contradict a hypothesis; an evidence record can.
//
// ── Contradiction is the point ───────────────────────────────────────────────
//
// §23.1 asks it to "detect contradictions". So this deliberately does not stop
// at the first supporting source: it keeps reading past the point where it
// could declare success, and records what disagrees. An agent that gathers only
// confirmation is a search engine for a conclusion someone already reached, and
// downstream the Critic would then have nothing to weigh.

import type {
  AgentContext, AgentResult, FlowAgentCapability, AgentDefinition, AgentTask,
} from '../contracts/index.js'
import type { AgentDeps, FetchedArticle } from './deps.js'
// The Critic's floor, imported rather than restated. Both numbers answer "how
// many sources is too few", and letting them drift apart would mean research
// calls a run healthy that the Critic then fails.
import { MIN_SOURCES } from './flowCriticAgent.js'
// The subject this agent must decline, defined by the agent that owns it.
import { isAboutOwnMailbox } from './flowInboxAgent.js'

/** Sources fetched per run. Enough to find disagreement, few enough to finish. */
/**
 * How many candidate pages are opened per run.
 *
 * Sized against the filter, not against politeness. Roughly one page in eight
 * survives the source allow-list, the relevance test and the quality bar, so
 * eight fetches yields about one record — and a hypothesis needs its group
 * named in at least two, which eight could not reach on a good day. A run that
 * can only ever produce one record cannot produce a hypothesis, whatever else
 * is fixed.
 */
export const MAX_FETCHES = 16
/** Evidence records kept per run. */
export const MAX_EVIDENCE = 5
/** A snippet shorter than this is a bare link, not a candidate. */
export const MIN_SNIPPET = 40

/**
 * How much of the article is kept with each evidence record.
 *
 * Not a display size. This passage is what Venture Flow reads to find who has
 * the problem and what difficulty they have, so it has to be long enough to
 * contain a problem statement — and articles put those in the body. Measured
 * over real articles: the claim alone found a subject in 0 of 3 and a pain in
 * 0 of 3; 400 characters found a pain in 1 of 3 and still no subject; 2000
 * found both in 2 of 3, which is where it stops improving much.
 */
export const EXCERPT_CHARS = 2000

/** Words that signal a source is arguing against the subject rather than for
 *  it. Crude on purpose — it flags a candidate for the Critic to weigh, and
 *  does not decide the question itself. */
const CONTRA_MARKERS = [
  'myth', 'mistake', 'fails', 'failed', 'failure', 'downside', 'drawback',
  'overrated', 'not worth', 'problem with', 'why you should not', "don't",
  'risk of', 'pitfall', 'criticism', 'debunk',
]

export function stanceOf(title: string, text: string): 'supports' | 'contradicts' {
  const hay = `${title} ${text.slice(0, 1200)}`.toLowerCase()
  return CONTRA_MARKERS.some((m) => hay.includes(m)) ? 'contradicts' : 'supports'
}

/**
 * Reliability of a source, from what can actually be known about it here.
 *
 * Deliberately narrow: domain shape and article length. It is not a judgement
 * about truth, and it is not dressed up as one — an unknown blog with a long
 * researched piece and a major publication with a stub should not be separated
 * by a number this function has no way to justify.
 */
export function reliabilityOf(url: string, wordCount: number): number {
  let score = 0.5
  try {
    const host = new URL(url).host.replace(/^www\./, '')
    if (/\.(gov|edu)$/.test(host) || host.endsWith('.ac.uk')) score += 0.25
    else if (/\.(org)$/.test(host)) score += 0.1
    if (/blogspot|medium\.com|substack/.test(host)) score -= 0.05
  } catch { /* a malformed URL tells us nothing either way */ }
  // Length is weak evidence of depth, so it moves the number only a little.
  if (wordCount > 1500) score += 0.1
  else if (wordCount < 400) score -= 0.1
  return Math.max(0.1, Math.min(0.95, Number(score.toFixed(2))))
}

/**
 * Whether a candidate claim is really navigation chrome.
 *
 * Extractors do not always strip menus and tables of contents, and the first
 * "sentence" of a badly-extracted page is often a link list. A live run
 * produced this as an evidence claim:
 *
 *   "Suggested Searches • Climate Change • Artemis • Expedition 64 • Mars
 *    perseverance • SpaceX Crew-2 • International Space Station • View All
 *    Topics A-Z • Home • Missions"
 *
 * It became a hypothesis, then an experiment, and nothing downstream noticed —
 * because everything downstream reasons about how WELL SUPPORTED a claim is,
 * and none of it asks whether the claim is a sentence.
 */
export function looksLikeNavigation(text: string): boolean {
  const t = String(text ?? '').trim()
  if (!t) return true

  // Bullet-separated lists are the common shape.
  const separators = (t.match(/[•·|▸‣»]/g) ?? []).length
  if (separators >= 2) return true

  // A run of numbered section labels — a table of contents: "01 Introduction
  // 02 Background".
  //
  // The label has to be followed by a word, and that is not fussiness. This was
  // `/\b0\d\b/` alone, which matches the month and day of any ISO date: a claim
  // saying "measured over 2026-09-06 to 2026-09-13" contains three of them and
  // was refused as a link list. It hit every claim stating a date range —
  // including every Poschi evidence record, all of which do — and because
  // `recommendationFrom` ranks this check first, one false positive here
  // overrode every other verdict the Critic reached.
  if ((t.match(/\b0\d\s+[A-Z]/g) ?? []).length >= 2) return true

  const words = t.split(/\s+/).filter(Boolean)
  if (words.length < 5) return true

  // Menus are mostly proper nouns with no verb between them. Prose is mostly
  // lowercase; a fragment that is over half capitalised is a label list.
  const capitalised = words.filter((w) => /^[A-Z]/.test(w)).length
  if (capitalised / words.length > 0.55) return true

  return false
}

/**
 * The first sentence, as the claim. A whole article is not a claim.
 *
 * Returns null rather than a fallback when nothing usable can be extracted.
 * Falling back to the title would manufacture a claim out of a page headline,
 * and a confident-sounding claim nobody actually made is worse than one fewer
 * evidence record.
 */
export function claimFrom(article: FetchedArticle): string | null {
  const clean = article.text.replace(/\s+/g, ' ').trim()
  const sentence = (clean.match(/^(.{30,220}?[.!?])\s/)?.[1] ?? clean.slice(0, 200)).trim()
  if (!sentence || looksLikeNavigation(sentence)) return null
  return sentence
}

/** The searchable subject of an objective, used both to query and to judge. */
export function subjectOf(objective: string): string {
  return String(objective ?? '')
    .replace(/^(gather|find|research|retrieve|compare)\b/i, '')
    .replace(/\b(evidence|about|from approved sources|the opportunity space|for|and)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .slice(0, 4)
    .join(' ')
}

/** Phrases that describe the act of researching rather than the thing to
 *  research. Removed as phrases, not as words: stripping "opportunity" on its
 *  own would gut "AI-related income opportunity", which is the subject. */
const PLAN_BOILERPLATE = [
  /\bgather evidence\b/gi,
  /\bfrom approved sources\b/gi,
  /\bapproved sources\b/gi,
  /\bthe opportunity space\b/gi,
]
// Multi-word phrases first: stripping only "find" from "find out why…" leaves a
// query beginning "out why", which is what the web was actually asked.
const LEADING_VERB = /^\s*(find out|figure out|work out|look into|look at|dig into|check whether|check if|find|gather|collect|research|identify|evaluate|assess|investigate|explore|determine|review|compare|increase|improve|build|create)\b\s*/i
const LEADING_ARTICLE = /^\s*(a|an|the|some|any)\b\s*/i

function contentPhrase(text: string): string {
  let s = String(text ?? '')
  for (const re of PLAN_BOILERPLATE) s = s.replace(re, ' ')
  s = s.replace(/\s+/g, ' ').trim()
  s = s.replace(LEADING_VERB, '').replace(LEADING_ARTICLE, '')
  return s.replace(/\s+/g, ' ').trim()
}

/** Words that carry no subject. Articles and prepositions, plus the verbs that
 *  describe the act of researching — a query is about a thing, not about the
 *  fact that someone was told to look into it. */
const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'of', 'for', 'to', 'from', 'with', 'about',
  'into', 'on', 'in', 'at', 'by', 'is', 'are', 'be', 'it', 'this', 'that',
  'find', 'finding', 'gather', 'collect', 'research', 'identify', 'evaluate',
  'assess', 'investigate', 'explore', 'determine', 'review', 'compare',
  'evidence', 'sources', 'source', 'approved', 'increase', 'improve',
  // Question and filler words. They carry the shape of a sentence and nothing
  // a search engine can use — and worse, they match: "independent" pulled in
  // The Independent, "book" a bookshop, "why…once…never" a Wikipedia article
  // on net neutrality.
  'why', 'how', 'what', 'who', 'whom', 'whose', 'when', 'where', 'which',
  'never', 'once', 'always', 'still', 'just', 'really', 'very', 'some', 'any',
  // Pronouns and the rest of the prepositions. With a six-word ceiling these
  // are not merely useless, they are expensive: "new providers stop before
  // their first" spent two of its six words on "before their" and ran out
  // before reaching "booking", which was the subject.
  'their', 'his', 'her', 'its', 'our', 'your', 'my', 'them', 'they', 'we',
  'you', 'before', 'after', 'during', 'than', 'then', 'there', 'here', 'over',
  'under', 'between', 'through', 'without', 'within',
])

function contentWords(text: string): string[] {
  return contentPhrase(text)
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => !STOPWORDS.has(w.toLowerCase().replace(/[^a-z0-9-]/g, '')))
}

/** Enough words to be a query rather than a keyword. Below this a source has
 *  not really said what the subject is, and the next one gets a turn. */
const MIN_QUERY_WORDS = 3

/** The ceiling on a search query. Six keywords, not a sentence — see
 *  searchQueryFor for what a ten-word query actually retrieved. */
const MAX_QUERY_WORDS = 6

/**
 * Words that describe rather than name. Dropped from the relevance subject and
 * only from there — they earn their place in a search query, where a modifier
 * usefully narrows the result set at no cost.
 */
const MODIFIERS = new Set([
  'practical', 'best', 'top', 'good', 'better', 'cheap', 'cheapest', 'new',
  'modern', 'simple', 'easy', 'common', 'popular', 'real', 'true', 'useful',
  'independent', 'small', 'large', 'big', 'own', 'other', 'more', 'most',
  'lose', 'losing', 'lost', 'stop', 'stopping', 'book', 'booked', 'return',
  'returning', 'never', 'once', 'often', 'always', 'why', 'how', 'what',
  'who', 'when', 'where', 'out', 'up', 'down', 'over', 'after', 'before',
])

/**
 * The subject a retrieved page is judged against — which is not the query.
 *
 * A search engine wants the rich phrase. A relevance test does not: it scores
 * by how many terms appear, so a word that rarely occurs literally drags every
 * honest article down while letting a wrong one through on that word alone.
 * Measured over twelve pages, judging against the whole of "practical
 * AI-related income opportunity" admitted an AI *accounting course*, matched on
 * "practical" and "AI". Evidence feeds hypotheses, so a page admitted wrongly
 * costs more than one missed.
 *
 * Earlier this took the last three words, on the reasoning that English puts
 * the head of a noun phrase last. That holds for "…income opportunity" and
 * collapses for a sentence: "find out why independent providers lose clients
 * who book once and never return" ended as "book once never", which is not what
 * the page is about at all.
 *
 * So it keeps the naming words and drops the describing ones, wherever they sit.
 */
export function subjectFor(query: string): string {
  const words = String(query ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => !MODIFIERS.has(w.toLowerCase().replace(/[^a-z0-9-]/g, '')))
  // Everything was a modifier — better the original than an empty subject,
  // which would switch the relevance check off entirely.
  if (words.length === 0) return String(query ?? '').trim()
  return words.slice(0, MIN_QUERY_WORDS).join(' ')
}

/**
 * What to actually type into a search engine.
 *
 * Searching the wrong string is the bug this exists to fix. The orchestrator
 * hands each agent the *step's* objective as `task.objective`, so the agent was
 * asking the web for "Gather evidence about the opportunity space from approved
 * sources" — a description of its own job. The web answered, at full length: a
 * library guide to spotting fake news, a 2016 blog post titled "Finding the
 * Opportunity Space", Google Translate, Scotland's Housing Network. Twenty-five
 * results, so nothing downstream could tell the search had gone wrong.
 *
 * Sources are tried in the order that most reliably names a subject, and the
 * first one that says enough wins:
 *
 *   taskObjective  what the task is for — usually the fullest statement
 *   title          a label, and sometimes only a placeholder ("Driver proof")
 *   goal           the domain around the work
 *   stepObjective  the instruction; a poor query, and the last resort
 *
 * Ordering the objective ahead of the title is the point. Two live tasks are
 * titled "Driver proof" and would have been searched under that name, while
 * their objective — "find and evaluate a practical income opportunity" — said
 * exactly what was wanted.
 *
 * Capped short, and that cap is load-bearing. A ten-word query is a sentence,
 * and engines answer sentences by matching scattered words out of them: asked
 * "why independent providers lose clients who book once never return", yandex
 * and seznam returned Universal Studios Hollywood, a Czech pump manufacturer
 * and a Wikipedia article on net neutrality, and exactly one page on the
 * subject. Measured against the same filter, the four-word keyword form
 * "providers lose clients rebooking" kept twice as many and every one was
 * about customer retention.
 */
export function searchQueryFor(sources: {
  taskObjective?: string
  title?: string
  goalTitles?: string[]
  stepObjective?: string
}): string {
  const ordered = [
    sources.taskObjective ?? '',
    sources.title ?? '',
    sources.goalTitles?.[0] ?? '',
    sources.stepObjective ?? '',
  ]

  const seen = new Set<string>()
  const words: string[] = []
  for (const source of ordered) {
    // Enough already. Pulling in a later source now would only dilute a query
    // that has already named its subject.
    if (words.length >= MIN_QUERY_WORDS) break
    for (const w of contentWords(source)) {
      const key = w.toLowerCase().replace(/[^a-z0-9-]/g, '')
      if (!key || seen.has(key)) continue
      seen.add(key)
      words.push(w)
      if (words.length >= MAX_QUERY_WORDS) break
    }
  }

  // Every source was boilerplate or empty. Hand back the step objective rather
  // than an empty string — a bad query is still diagnosable, and the agent
  // reports which one it used.
  if (words.length === 0) return contentPhrase(sources.stepObjective ?? '') || String(sources.stepObjective ?? '')
  return words.join(' ')
}

export const FLOW_RESEARCH_DEFINITION: AgentDefinition = {
  id: 'flow-research',
  name: 'Flow Research',
  shortName: 'Research',
  category: 'learning',
  maturity: 'prototype',
  description: 'Finds evidence-backed income opportunities, product improvements, trading-research '
    + 'inputs, knowledge gaps and system-improvement ideas. Learns from approved outcomes and proposes '
    + 'reviewable knowledge. It does not change strategy, code, memory, permissions or financial '
    + 'controls on its own.',
  capabilities: [
    'opportunity research', 'source retrieval', 'source comparison',
    'evidence extraction', 'contradiction detection', 'knowledge gap analysis',
  ],
  readableScopes: ['knowledge', 'topics', 'graph'],
  writableScopes: ['evidence', 'memory_candidates'],
  requiredPermissionLevel: 'recommendation',
  supportsBackgroundExecution: true,
  canCreateChildTasks: false,
  canCreateMemoryCandidates: true,
  canRequestApproval: true,
  toolIds: ['web_research', 'knowledge_base'],
  status: 'available',
  // Cross-domain on purpose. Poschi Intelligence is the only Poschi-specific
  // agent; this one serves every goal the owner has — income, the FlowAgent
  // product, Flow Trade research, knowledge quality, agent reliability. It can
  // be asked a Poschi question by the Orchestrator, but it does not take over
  // Poschi Intelligence's business-intelligence role.
  statusMessage: 'Researches opportunities and evidence across every goal, not one product. '
    + 'Held at prototype until it has run against real objectives.',
}

export function createFlowResearchAgent(deps: AgentDeps): FlowAgentCapability {
  return {
    definition: FLOW_RESEARCH_DEFINITION,

    canHandle(task: AgentTask): boolean {
      // ── What this agent cannot answer, said before it tries ────────────────
      //
      // A question about the owner's own mailbox is answered from the mailbox
      // or not at all. There is nothing published about who emailed you, so
      // searching the open web for it is not a long shot — it is looking in a
      // place the answer cannot be.
      //
      // It happened: "how many emails did I receive from higgsfield?" was filed
      // as a venture evaluation, this agent took it, and it ran seven times over
      // twelve days, fetching sixteen pages and correctly rejecting all of them
      // each time. Three more mail questions sat blocked beside it.
      //
      // Declining is what fixes it rather than a better search query. The
      // orchestrator picks the preferred agent *from the eligible list*, so an
      // agent that removes itself hands the step to the one that owns the
      // subject — Flow Inbox, which has the mailbox tool this one does not.
      //
      // Worded from the objective, not from `task.type`: the type is the form's
      // guess at what kind of work this is, and when the guess and the words
      // disagree the words are the ground truth. "Send an email to X" is
      // excluded from the exclusion — it is not a mailbox lookup either, and
      // Flow Inbox has no writable scope for it, so nothing should claim it.
      if (isAboutOwnMailbox(task.objective)) return false

      const text = `${task.type} ${task.objective}`.toLowerCase()
      return /research|evidence|source|gather|compare|look up|find out|investigate/.test(text)
    },

    async execute(context: AgentContext): Promise<AgentResult> {
      const objective = context.task.objective
      // What to search for, and what to judge the results against. Both come
      // from the subject of the work rather than from the step's instructions.
      const query = searchQueryFor({
        taskObjective: context.taskObjective,
        title: context.task.title,
        goalTitles: context.goals.map((g) => g.title),
        stepObjective: objective,
      })
      // Not the same string as the query, deliberately — see subjectFor.
      const subject = subjectFor(query) || subjectOf(objective)

      if (!deps.search || !deps.readArticle) {
        // Blocked, not failed: nothing was attempted, and the obstacle is
        // configuration rather than anything about the work.
        return {
          status: 'blocked',
          summary: 'No web search is configured, so no sources could be retrieved.',
          outputs: {},
          shortfall: {
            kind: 'tool_access',
            needed: 'a configured web search',
            had: 'no SEARXNG_URL, so nothing was attempted',
            // Configuration does not appear by itself. Retrying this on a
            // backoff is a loop with a longer period.
            selfClearing: false,
          },
          nextRecommendedAction: 'Configure SEARXNG_URL so Flow Research can reach the web.',
        }
      }

      let response
      try {
        response = await deps.search(query)
      } catch (e: any) {
        return {
          status: 'blocked',
          summary: `Search failed: ${String(e?.message ?? e).slice(0, 200)}`,
          outputs: { toolsUsed: ['web_research'] },
          shortfall: {
            kind: 'tool_access',
            needed: 'a search that completes',
            had: `the call threw: ${String(e?.message ?? e).slice(0, 120)}`,
            // A thrown call is a container down or a network blip far more
            // often than a permanent fault, and the cap now bounds the retries
            // either way.
            selfClearing: true,
          },
          nextRecommendedAction: 'Check the SearXNG instance.',
        }
      }

      // An engine outage is not an empty internet, and must never be reported
      // as "nothing found" — that is the failure this system has actually hit.
      if (response.allEnginesFailed) {
        return {
          status: 'blocked',
          summary: `Search is not working — every engine refused (${response.unresponsive.map((u) => u.engine).join(', ')}). Nothing was learned; this is not a quiet result.`,
          outputs: { toolsUsed: ['web_research'], enginesDown: response.unresponsive },
          shortfall: {
            kind: 'tool_access',
            needed: 'a search engine that answers',
            had: `every engine refused (${response.unresponsive.map((u) => u.engine).join(', ')})`,
            // The genuinely transient one, stated rather than left to a null.
            // Engine suspensions lift and CAPTCHAs expire, so this is the case
            // the backoff was built for — and the case the filter result below
            // was wrongly borrowing its `true` from.
            selfClearing: true,
          },
          nextRecommendedAction: 'Retry later, or restart the SearXNG container to clear engine suspensions.',
        }
      }

      // Zero results with nobody reporting a refusal. It reads like a working
      // search that found nothing, and it is not distinguishable from one — but
      // it must not fall through to the filter's "nothing cleared the bar"
      // message below, which would blame the quality bar for rejecting sources
      // that were never fetched, and send the next run off narrowing a subject
      // that was never the problem.
      if (response.results.length === 0) {
        return {
          status: 'blocked',
          summary: `Search for "${query}" returned nothing at all — no engine answered and none reported `
            + 'a refusal, so this is a silent failure rather than an empty web.',
          outputs: { toolsUsed: ['web_research'], query, enginesAnswered: response.enginesAnswered },
          nextRecommendedAction: 'Check the SearXNG engine list — an engine that returns 200 with an empty body never appears as unresponsive.',
        }
      }

      const evidenceCandidates: AgentResult['evidenceCandidates'] = []
      const rejected: Array<{ url: string; reason: string }> = []
      let fetched = 0

      for (const hit of response.results) {
        if (evidenceCandidates.length >= MAX_EVIDENCE || fetched >= MAX_FETCHES) break
        if ((hit.content ?? '').length < MIN_SNIPPET) continue

        const allowed = deps.isAllowedSource?.(hit.url) ?? { ok: true }
        if (!allowed.ok) { rejected.push({ url: hit.url, reason: allowed.reason ?? 'source not allowed' }); continue }

        fetched++
        let article: FetchedArticle
        try { article = await deps.readArticle(hit.url) }
        catch (e: any) { rejected.push({ url: hit.url, reason: String(e?.message ?? e).slice(0, 120) }); continue }

        const verdict = deps.judgeArticle?.(article, subject) ?? { keep: true }
        if (!verdict.keep) { rejected.push({ url: hit.url, reason: verdict.reason ?? 'failed the quality bar' }); continue }

        // Fewer, real records beat more records with a menu in them.
        const claim = claimFrom(article)
        if (!claim) {
          rejected.push({ url: hit.url, reason: 'no readable claim — the page extracted as navigation or a link list' })
          continue
        }

        evidenceCandidates.push({
          claim,
          stance: stanceOf(article.title, article.text),
          kind: 'web_source',
          sourceRef: hit.url,
          // The passage behind the claim, not a preview of it.
          //
          // This was 400 characters, which is a reasonable size for a quote and
          // far too small for its real job: Venture Flow reads these to find who
          // has a problem and what difficulty they have, and an article states
          // that in its body, not its opening line. Measured over real articles,
          // the first sentence yielded a subject in 0 of 3 and a pain in 0 of 3;
          // the first 2000 characters yielded both in 2 of 3.
          excerpt: article.text.replace(/\s+/g, ' ').slice(0, EXCERPT_CHARS),
          reliability: reliabilityOf(hit.url, article.wordCount),
          relatedEntityIds: context.task.relatedEntityIds,
          goalIds: context.task.goalIds,
          createdByAgentId: FLOW_RESEARCH_DEFINITION.id,
          taskId: context.task.id,
        })
      }

      if (evidenceCandidates.length === 0) {
        // Distinguished from a broken search above. This one really is "we
        // looked and kept nothing", and it says how many it rejected so the
        // filter cannot be mistaken for an empty web.
        return {
          status: 'blocked',
          // Naming the query matters here: this message sends the next run off
          // to narrow the subject, and if the query was wrong that is advice
          // about the wrong thing entirely.
          summary: `Nothing cleared the bar for "${query}" — ${fetched} source(s) fetched, ${rejected.length} rejected as thin, off-subject or not a publication.`,
          outputs: { toolsUsed: ['web_research'], query, rejected },
          shortfall: {
            kind: 'evidence',
            needed: `A query that reaches the right subject. "${query}" returned nothing usable.`,
            had: `0 of ${fetched} fetched source(s) kept`,
            // ── Not self-clearing, and the branch above is why ──
            //
            // This said `true` on the reasoning that the web may answer
            // differently later and engines recover. The second half is real
            // and belongs to the branches above: a CAPTCHA, a refused engine,
            // a search that threw. Those are transient and are retried.
            //
            // Reaching HERE means the opposite happened. The search worked.
            // Engines answered, results came back, pages were fetched and read
            // — and every one was judged thin, off-subject or not a
            // publication. The engine is healthy; what failed is the match
            // between this query and anything published, and the query is
            // rebuilt from an objective that nothing re-runs between attempts.
            // So the next attempt sends the identical string to a working
            // search and gets the identical answer, which is what it did seven
            // times for "many emails did I receive higgsfield?".
            //
            // The web changing is a real possibility on a timescale of weeks.
            // The driver retries on a timescale of minutes, so it is not a
            // reason to retry — it is a reason for a person to ask again later.
            // `nextRecommendedAction` below names the two things that would
            // actually change the outcome, and both need somebody to do them.
            selfClearing: false,
          },
          nextRecommendedAction: 'Try a narrower subject, or widen the source allow-list.',
        }
      }

      const supporting = evidenceCandidates.filter((e) => e.stance === 'supports').length
      const contradicting = evidenceCandidates.length - supporting

      return {
        status: 'completed',
        summary: `${evidenceCandidates.length} evidence record(s) from ${fetched} source(s)`
          + `${contradicting ? `, ${contradicting} of them disagreeing` : ''}`
          + `${rejected.length ? ` · ${rejected.length} rejected` : ''}.`,
        outputs: { toolsUsed: ['web_research'], supporting, contradicting, rejected },
        // Completed, and still the origin of everything that goes wrong later.
        // A run that keeps one source of twenty-five reads as a success on its
        // own row, and two steps on it becomes "the hypothesis is not testable"
        // with no thread back to here. MIN_SOURCES is the Critic's own floor
        // rather than a second threshold invented here — two numbers that could
        // disagree about what counts as thin would be worse than none.
        shortfall: evidenceCandidates.length < MIN_SOURCES ? {
          kind: 'evidence',
          needed: `At least ${MIN_SOURCES} sources on the subject. The query was "${query}".`,
          had: `kept ${evidenceCandidates.length} of ${fetched} fetched source(s)`
            + `${rejected.length ? `, ${rejected.length} rejected` : ''}`,
          // Same reasoning as the blocked case above, and for the same reason:
          // the search worked and this is what it found. Running it again
          // unchanged produces the same thin result.
          selfClearing: false,
        } : undefined,
        evidenceCandidates,
        // The subject becomes a topic node, and each source is evidence for it.
        graphProposals: [{
          node: { type: 'topic', label: subject || objective.slice(0, 60) },
          detail: `${evidenceCandidates.length} source(s) read while researching "${objective.slice(0, 80)}".`,
          reliability: 0.7,
        }],
        assumptions: ['Source reliability is estimated from domain and length, not from any judgement about truth.'],
        risks: contradicting > 0
          ? [`${contradicting} source(s) argue against the premise — the Critic should weigh these before anything is built on them.`]
          : ['No disagreeing source was found, which may mean the search only surfaced one side.'],
        // Confidence tracks agreement, and is deliberately capped: five web
        // sources is never strong evidence, however unanimous.
        confidence: Math.min(0.7, 0.3 + (supporting / Math.max(1, evidenceCandidates.length)) * 0.4),
        memoryCandidates: [{
          type: 'evidence',
          statement: `Research on "${subject || objective.slice(0, 60)}": ${supporting} supporting, ${contradicting} contradicting source(s).`,
          reason: 'Summarises what a research run found, so the next run can tell whether the picture has changed.',
          confidence: 0.5,
        }],
        nextRecommendedAction: contradicting > 0
          ? 'Review the disagreeing sources before forming a hypothesis.'
          : 'Frame the problem and form a hypothesis from this evidence.',
      }
    },
  }
}
