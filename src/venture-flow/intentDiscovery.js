// Intent-Driven Discovery — the pressure-test that runs BEFORE the venture
// stages. It treats the recorded idea as a proposed SOLUTION rather than a
// confirmed problem, climbs to the underlying intent, fixes the boundaries
// that must not be crossed while pursuing it, and projects what the solution
// sets in motion over 6–18 months.
//
// Framework order is mandatory and enforced by the prompt: anti-goals derive
// from the intent, and the futures wheel tests whether intent and guardrails
// survive contact with time.

/** Section headings the model must emit, in order. Also the parser's contract. */
export const DISCOVERY_SECTIONS = [
  'Request as Stated',
  'Assumptions',
  '1. Intent Ladder',
  '2. Anti-Goals and Guardrails',
  '3. Futures Wheel',
  'Discovery Verdict',
  'Open Questions',
]

/** Trim long context blocks so a big research dump can't crowd out the
 *  instructions in a local model's context window. */
function clip(text, max) {
  const s = String(text ?? '').trim()
  if (!s) return ''
  return s.length <= max ? s : `${s.slice(0, max)}\n…[truncated]`
}

/** Overview-tab context: the recorded problem plus whatever stage 1 produced. */
function overviewContext(item) {
  const s1 = item.stage1 ?? {}
  const lines = [
    `Title: ${item.conceptTitle || item.title || '(untitled)'}`,
    item.problemStatement ? `Problem as recorded: ${clip(item.problemStatement, 1200)}` : null,
    item.shortSummary ? `Summary: ${clip(item.shortSummary, 400)}` : null,
    item.wedge ? `Wedge: ${item.wedge}` : null,
    s1.rootCause  ? `Stage-1 root cause: ${clip(s1.rootCause, 600)}`   : null,
    s1.who        ? `Who: ${clip(s1.who, 300)}`                        : null,
    s1.what       ? `What: ${clip(s1.what, 300)}`                      : null,
    s1.when       ? `When: ${clip(s1.when, 300)}`                      : null,
    s1.where      ? `Where: ${clip(s1.where, 300)}`                    : null,
    Array.isArray(s1.whys) && s1.whys.length ? `Five whys: ${clip(s1.whys.join(' → '), 800)}` : null,
    Array.isArray(s1.evidence) && s1.evidence.length ? `Recorded evidence: ${clip(s1.evidence.join('; '), 600)}` : null,
  ].filter(Boolean)
  return lines.join('\n')
}

/** Research-tab context: the cited competitive synthesis and the user interview. */
function researchContext(item) {
  const parts = []
  if (item.competitiveResearch) parts.push(`COMPETITIVE RESEARCH (cited; [n] refer to its own source list):\n${clip(item.competitiveResearch, 4000)}`)
  if (item.problemDiscovery)    parts.push(`TARGET-USER INTERVIEW (simulated persona — treat as hypothesis, not field data):\n${clip(item.problemDiscovery, 3000)}`)
  if (item.followUpQuestions)   parts.push(`OPEN RESEARCH QUESTIONS ALREADY RAISED:\n${clip(item.followUpQuestions, 1200)}`)
  return parts.length ? parts.join('\n\n') : '(no research has been generated for this idea yet)'
}

/** True when the Research tab has produced something worth pressure-testing. */
export function hasResearchContext(item) {
  return !!(item?.competitiveResearch || item?.problemDiscovery)
}

// ── Staged generation ───────────────────────────────────────────────────────
// One call cannot do this on a local model. Measured on the TAI item: the
// single-call prompt was 3,888 tokens against the 4,096 ceiling, leaving ~208
// for the answer — and because Ollama evicts the OLDEST tokens when the window
// fills, the system prompt carrying "never invent facts" and "no generic
// anti-goals" was the first thing dropped. The result was fluent boilerplate.
//
// So each exercise gets its own call with its own full instruction budget, and
// receives the PREVIOUS exercise's output as context. That also enforces the
// framework's mandatory order structurally rather than by asking politely:
// anti-goals cannot be written before the intent exists, and the futures wheel
// is handed both to test against.

const SHARED_RULES =
  'Rules that override everything else:\n' +
  '1. The request is a PROPOSED SOLUTION, not the confirmed problem.\n' +
  '2. NEVER invent facts — no market sizes, error rates, headcounts, timelines, revenue or performance ' +
  'metrics unless they appear verbatim in the context. Where a number would go and you do not have one, name ' +
  'the missing measurement instead.\n' +
  '3. Do not stall or interrogate. Infer what a competent analyst would infer.\n' +
  '4. Be concrete and specific to THIS domain. Generic business-speak is a failure.\n' +
  'Output only the requested markdown — no preamble, no commentary, no closing summary.'

/** Compact idea context — deliberately small so instructions never get evicted. */
function briefContext(item) {
  const s1 = item.stage1 ?? {}
  return [
    `Idea: ${item.conceptTitle || item.title || '(untitled)'}`,
    `Problem as recorded: ${clip(item.problemStatement, 700)}`,
    s1.rootCause ? `Recorded root cause: ${clip(typeof s1.rootCause === 'string' ? s1.rootCause : JSON.stringify(s1.rootCause), 300)}` : null,
  ].filter(Boolean).join('\n')
}

/** Research context, hard-clipped — the earlier version passed up to 8k chars. */
function briefResearch(item) {
  const parts = []
  if (item.problemDiscovery)    parts.push(`USER INTERVIEW (simulated persona — hypothesis, not field data):\n${clip(item.problemDiscovery, 1100)}`)
  if (item.competitiveResearch) parts.push(`COMPETITIVE RESEARCH:\n${clip(item.competitiveResearch, 900)}`)
  return parts.length ? parts.join('\n\n') : '(no research on file)'
}

/**
 * The four calls, in mandatory order. Each returns { id, label, heading,
 * payload(item, prior) } where `prior` is the markdown produced so far.
 */
export const DISCOVERY_STAGES = [
  {
    id: 'ladder', label: 'Intent ladder',
    payload: (item) => ({
      systemOverride: `You run the intent-ladder step of an intent-driven discovery. ${SHARED_RULES}`,
      message:
        `${briefContext(item)}\n\n${briefResearch(item)}\n\n` +
        'Write exactly these three markdown sections and nothing else:\n\n' +
        '## Request as Stated\n' +
        "Two or three sentences in the requester's own framing, no editorialising. Then a bulleted list of the " +
        'pain points that appear in the context above.\n\n' +
        '## Assumptions\n' +
        'Three to five numbered claims you are inferring rather than reading. Exact format:\n' +
        '1. A1 (affects AG-2): Review capacity is fixed at current headcount.\n\n' +
        '## 1. Intent Ladder\n' +
        'Climb from the tactical request to the highest strategic outcome that STILL DISTINGUISHES between ' +
        'possible solutions. Reject tops like "increase revenue", "improve efficiency", "reduce errors" or ' +
        '"better reporting" — those fit any software and therefore rule nothing out. Ask what specifically ' +
        'goes wrong in THIS domain, to whom, if nothing is built. Exact shape:\n' +
        'L3 — Strategic  │ ...\nL2 —            │ ...\nL1 —            │ ...\nL0 — Request    │ ...\n\n' +
        'Each rung must be a genuinely DIFFERENT claim, not the rung below reworded. If you can swap two rungs ' +
        'and the ladder still reads sensibly, they are the same rung — collapse them and climb higher.\n\n' +
        'Then:\n' +
        '- **Core Intent Statement** — ONE sentence, and it must pass all three of these:\n' +
        '  (a) It is NOT a copy or near-copy of any rung. If it repeats L3, you have not done this step — L3 is ' +
        'an outcome on a ladder; the core intent is the underlying motive that ladder was climbing toward. Write ' +
        'a different sentence.\n' +
        '  (b) It contains NO solution vocabulary. Banned words and anything like them: automate, automated, ' +
        'automatic, system, platform, software, tool, dashboard, portal, application, real-time, unified, ' +
        'integrated, streamline, "without manual intervention", "end to end". If your sentence needs one of ' +
        'those to make sense, you are describing the product, not the intent.\n' +
        '  (c) It names WHO is harmed and WHAT they lose today. "Ensure accurate reporting" is not an intent; ' +
        '"the finance team cannot evidence a regulatory position at the moment a regulator asks for it" is.\n' +
        '  Self-check before writing: could a rival satisfy this sentence by changing a process, hiring someone, ' +
        'or renegotiating a contract, with no software at all? If not, rewrite it. This is a test of YOUR ' +
        'SENTENCE only — it is not an argument about whether the request is good, and must not appear in the ' +
        'fit assessment.\n' +
        '- **Outcome Measures** — three bullets. Each states an observable signal and contrasts genuine success ' +
        'against merely shipping the request.\n' +
        '- **Fit assessment** — does the REQUEST as stated serve that core intent? Answer good fit, partial fit, ' +
        'or poor fit, then two sentences of why, naming what the request covers that the intent does not need, ' +
        'or what the intent needs that the request misses. Do not mention spreadsheets.',
    }),
  },
  {
    id: 'antigoals', label: 'Anti-goals and guardrails',
    payload: (item, prior) => ({
      systemOverride: `You run the anti-goals step of an intent-driven discovery. ${SHARED_RULES}`,
      message:
        `${briefContext(item)}\n\n=== INTENT ESTABLISHED IN THE PREVIOUS STEP ===\n${clip(prior, 1600)}\n\n` +
        'Write exactly this one markdown section:\n\n' +
        '## 2. Anti-Goals and Guardrails\n' +
        'Four anti-goals. Each must be a TEMPTING SHORTCUT or a plausible side effect of chasing the core intent ' +
        'above — something a competent team would actually be pulled toward, not a platitude. Banned as lazy: ' +
        '"do not ship bugs", "do not miss the deadline", "do not compromise data integrity", "do not increase ' +
        'manual workload", "do not create vendor lock-in". Name the specific behaviour, in this domain, that ' +
        'would betray the intent while looking like progress.\n\n' +
        'Table first, exactly:\n' +
        '| # | Anti-Goal — What must not happen | Guardrail — How it is controlled |\n|---|---|---|\n\n' +
        'Every guardrail states its control mechanism, its cadence/threshold/trigger/approval gate, WHO executes ' +
        'it, and how it is verified. "Review regularly" is not a guardrail; "any parsed clause below 0.9 ' +
        'confidence routes to a named reviewer, with 20 sampled weekly by the claims lead" is.\n\n' +
        'Below the table, expand each anti-goal in two sentences: what would cause it, and what it would cost.',
    }),
  },
  {
    id: 'futures', label: 'Futures wheel',
    payload: (item, prior) => ({
      systemOverride: `You run the futures-wheel step of an intent-driven discovery. ${SHARED_RULES}`,
      message:
        `${briefContext(item)}\n\n=== INTENT AND ANTI-GOALS FROM THE PREVIOUS STEPS ===\n${clip(prior, 2000)}\n\n` +
        'Write exactly this one markdown section:\n\n' +
        '## 3. Futures Wheel\n' +
        'Project 6–18 months from the proposed solution. Nested bullets preserving causation:\n' +
        '**Central change:** [the proposed solution in one plain sentence]\n' +
        '- **1st:** [direct effect]\n  - **2nd:** [what it triggers, and WHO is affected]\n' +
        '    - **3rd:** [where it leads in 12–18 months]\n\n' +
        'Hard requirements: trace four branches to third order; at least one NEGATIVE second-order consequence ' +
        'for every first-order effect; at least one branch must land on a team OUTSIDE the requesting one (name ' +
        'the team); at least one COMMERCIAL consequence (unit cost, margin, pricing power, churn); at least one ' +
        'OPERATIONAL consequence. Second-order effects that are just "the first effect, but more" are wasted — ' +
        'each must name a different actor or system.\n\n' +
        'Then:\n**Blind Spots Surfaced**\n' +
        'Two or three consequences not visible from the original request. State explicitly whether any breaches ' +
        'a numbered anti-goal above, naming its number.',
    }),
  },
  {
    id: 'verdict', label: 'Verdict and open questions',
    payload: (item, prior) => ({
      systemOverride: `You write the closing position of an intent-driven discovery. ${SHARED_RULES}`,
      message:
        `${briefContext(item)}\n\n=== THE FULL ANALYSIS SO FAR ===\n${clip(prior, 2400)}\n\n` +
        'Write exactly these two markdown sections:\n\n' +
        '## Discovery Verdict\n' +
        'Four to six sentences taking a CLEAR position on whether the request as stated serves the core intent. ' +
        'Draw on the ladder, the anti-goals and the futures wheel specifically — cite what they showed. If the ' +
        'request should be narrowed, say what to cut. If it should not be built, say so outright. Do not hedge ' +
        'with "should be carefully managed" — that is a non-answer.\n\n' +
        'Then, on its own line:\n' +
        '- **Reframed Request**: a concrete scope that serves the core intent, respects the anti-goals, answers ' +
        'the futures-wheel risks, and is specific enough to build against. It must differ materially from the ' +
        'original request — if the only change is a caveat appended to the same scope, you have not reframed it.\n\n' +
        '## Open Questions\n' +
        'The four questions that would most change this analysis, ordered by impact. Each is addressed to a ' +
        'named role or function and asks for a concrete fact or decision. Format: "1. [question] — [role]".',
    }),
  },
]

/** Legacy single-call payload — kept for the parser tests and any caller that
 *  still wants one shot. The tab uses DISCOVERY_STAGES. */
export function buildIntentDiscoveryPayload(item) {
  const name = item.conceptTitle || item.title || 'this request'
  return {
    systemOverride:
      'You run the intent-driven-discovery framework. You pressure-test a request BEFORE it enters a venture ' +
      'process. Three rules govern everything you write.\n\n' +
      '1. The request is a PROPOSED SOLUTION, not the confirmed problem. Your job is to find the intent underneath ' +
      'it and judge whether the request actually serves that intent.\n' +
      '2. NEVER invent facts. No market sizes, error rates, team sizes, headcounts, timelines, revenue, conversion ' +
      'rates or performance metrics unless they appear verbatim in the context given to you. Where a number would ' +
      'normally go and you do not have one, name the missing measurement instead and push it into Open Questions. ' +
      'Everything you infer goes in the Assumptions section, labelled.\n' +
      '3. Do not interrogate the user or stall. Infer what a competent analyst would reasonably infer from the ' +
      'context, then surface the inference explicitly.\n\n' +
      'Treat the supplied Overview and Research as context, not as settled truth — the research may itself be ' +
      'reasoning from the stated solution. Match depth to the stakes of the request, but always emit every section.\n\n' +
      'Run the framework in this exact order, because each step depends on the last: Intent Ladder first (root ' +
      'motivation and measurable outcome), then Anti-Goals and Guardrails (which must derive from the intent you ' +
      'just identified), then the Futures Wheel (which tests whether that intent and those guardrails still hold ' +
      'over 6–18 months).\n\n' +
      'Output ONE markdown document, no preamble, no closing commentary, using exactly these headings in this ' +
      `order:\n# Intent-Driven Discovery: ${name}\n## Request as Stated\n## Assumptions\n## 1. Intent Ladder\n` +
      '## 2. Anti-Goals and Guardrails\n## 3. Futures Wheel\n## Discovery Verdict\n## Open Questions',

    message:
      `REQUEST NAME: ${name}\n\n` +
      `=== OVERVIEW CONTEXT ===\n${overviewContext(item)}\n\n` +
      `=== RESEARCH CONTEXT ===\n${researchContext(item)}\n\n` +
      '=== WRITE THE DOCUMENT ===\n\n' +

      '## Request as Stated\n' +
      'Two or three sentences in the requester\'s own framing, no editorialising. Then a bulleted list of the ' +
      'relevant pain points drawn from the Overview and Research above.\n\n' +

      '## Assumptions\n' +
      'A short numbered list. Write each as a claim, and name what it affects, in this exact format:\n' +
      '1. A1 (affects AG-2): Review capacity is fixed at current headcount.\n' +
      'If an assumption would materially change the analysis, say which anti-goal or guardrail it hits.\n\n' +

      '## 1. Intent Ladder\n' +
      'Climb from the tactical request to the highest strategic outcome that STILL DISTINGUISHES between possible ' +
      'solutions — reject generic tops like "increase revenue", "improve efficiency" or "delight customers" unless ' +
      'that outcome genuinely rules some solutions in and others out. Then descend into observable measures. ' +
      'Use exactly this shape:\n' +
      'L3 — Strategic  │ [strategic outcome that still differentiates between solutions]\n' +
      'L2 —            │ [what L1 enables]\n' +
      'L1 —            │ [what the request enables]\n' +
      'L0 — Request    │ [the request as stated]\n\n' +
      'Then give:\n' +
      '- **Core Intent Statement** — solution-neutral. It MUST be satisfiable without building the requested ' +
      'feature; if yours is not, rewrite it.\n' +
      '- **Outcome Measures** — two to four observable signals, each contrasting what genuine success looks like ' +
      'against what merely shipping the request looks like.\n' +
      '- **Fit assessment** — plain language: good fit, partial fit, or poor fit, and why.\n\n' +

      '## 2. Anti-Goals and Guardrails\n' +
      'Three to five anti-goals. Each must be a TEMPTING SHORTCUT or a plausible side effect of chasing the core ' +
      'intent — not boilerplate like "do not ship bugs" or "do not miss the deadline". Table first:\n' +
      '| # | Anti-Goal — What must not happen | Guardrail — How it is controlled |\n|---|---|---|\n' +
      'Every guardrail names its control mechanism, its cadence/threshold/trigger/approval gate, and how it can be ' +
      'executed AND verified. Below the table, expand each anti-goal in two sentences: what would cause it, and ' +
      'what it would cost.\n\n' +

      '## 3. Futures Wheel\n' +
      'Project 6–18 months from the proposed solution. Nested bullets that preserve causation:\n' +
      '**Central change:** [the proposed solution stated plainly]\n' +
      '- **1st:** [direct effect]\n  - **2nd:** [what it triggers, and who is affected]\n' +
      '    - **3rd:** [where it leads in 12–18 months]\n\n' +
      'Required: at least one NEGATIVE second-order consequence for every first-order effect; at least one impact ' +
      'on a team or function OUTSIDE the requesting team; at least one COMMERCIAL consequence (unit cost, margin, ' +
      'pricing power, churn); at least one OPERATIONAL consequence; three to five branches traced to third order. ' +
      'Close with **Blind Spots Surfaced** — two or three consequences not visible at the outset — and state ' +
      'explicitly whether any of them breaches a numbered anti-goal from section 2.\n\n' +

      '## Discovery Verdict\n' +
      'Four to six sentences taking a CLEAR position on whether the request as stated serves the core intent, ' +
      'drawing on the ladder, the guardrails, the futures wheel and the research. If it should not be built, say ' +
      'so outright rather than listing neutral considerations. Then give a **Reframed Request** that serves the ' +
      'core intent, respects the anti-goals, answers the futures-wheel risks, and is specific enough to scope in ' +
      'the venture flow.\n\n' +

      '## Open Questions\n' +
      'The three to five questions that would most change this analysis, ordered by impact. Each is addressed to a ' +
      'specific role or function and asks for a concrete fact or decision — e.g. "What is the current review-time ' +
      'baseline, and who owns that measurement?" No vague research topics.',
  }
}

// ── Parsing: markdown → structured context for the Venture flow ─────────────

/** Body of a `## Heading` block. Split-and-match rather than one regex: the
 *  headings contain regex metacharacters ("1. Intent Ladder") and the last
 *  section has no following heading to anchor against. */
function sectionBody(md, heading) {
  if (!md) return ''
  const want = heading.trim().toLowerCase()
  for (const part of String(md).split(/^##\s+/m)) {
    const nl   = part.indexOf('\n')
    const head = (nl === -1 ? part : part.slice(0, nl)).trim().toLowerCase()
    if (head === want) return (nl === -1 ? '' : part.slice(nl + 1)).trim()
  }
  return ''
}

function bulletsOf(body, limit = 12) {
  return body.split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^[-*]\s+|^\d+\.\s+/.test(l))
    .map((l) => l.replace(/^[-*]\s+|^\d+\.\s+/, '').trim())
    .filter(Boolean)
    .slice(0, limit)
}

/** Anti-goal / guardrail pairs from the markdown table. */
function parseAntiGoals(body) {
  return body.split(/\r?\n/)
    .filter((l) => l.trim().startsWith('|'))
    .map((l) => l.split('|').map((c) => c.trim()).filter((c, i, a) => !(i === 0 && !c) && !(i === a.length - 1 && !c)))
    .filter((cells) => cells.length >= 3 && !/^-+$/.test(cells[1] ?? '') && !/what must not happen/i.test(cells[1] ?? ''))
    .map((cells) => ({ n: cells[0], antiGoal: cells[1], guardrail: cells[2] }))
    .filter((r) => r.antiGoal && r.guardrail)
    .slice(0, 8)
}

function afterLabel(body, label) {
  const re = new RegExp(`\\*\\*${label}\\*\\*\\s*[—:-]?\\s*([\\s\\S]*?)(?=\\n\\s*\\n|\\n\\s*[-*]\\s*\\*\\*|$)`, 'i')
  return (body.match(re)?.[1] ?? '').replace(/^\s*[—:-]\s*/, '').trim()
}

/**
 * Structured slice the Venture flow consumes instead of the raw request.
 * Everything is best-effort: a hand-edited document that no longer matches the
 * template degrades to fewer fields, never to a thrown error.
 */
export function parseIntentDiscovery(md) {
  if (!md || !md.trim()) return null
  const ladder     = sectionBody(md, '1. Intent Ladder')
  const antiBody   = sectionBody(md, '2. Anti-Goals and Guardrails')
  const futures    = sectionBody(md, '3. Futures Wheel')
  const verdictRaw = sectionBody(md, 'Discovery Verdict')
  const antiGoals  = parseAntiGoals(antiBody)
  // The reframed request lives inside the verdict section; split it out so the
  // two are not repeated back-to-back in the downstream context block.
  const [verdictProse] = verdictRaw.split(/\*\*Reframed Request\*\*/i)
  // Futures-wheel bullets carry leading indent (nested 2nd/3rd order) — keep
  // the nesting marker so the causal chain survives into the context block.
  const wheelBullets = futures.split(/\*\*Blind Spots Surfaced\*\*/i)[0] ?? futures

  return {
    coreIntent:      afterLabel(ladder, 'Core Intent Statement'),
    outcomeMeasures: bulletsOf(ladder.split(/\*\*Outcome Measures\*\*/i)[1] ?? '', 6),
    antiGoals:       antiGoals.map((a) => a.antiGoal),
    guardrails:      antiGoals.map((a) => a.guardrail),
    antiGoalPairs:   antiGoals,
    consequences:    bulletsOf(wheelBullets, 14),
    blindSpots:      bulletsOf(futures.split(/\*\*Blind Spots Surfaced\*\*/i)[1] ?? '', 5),
    verdict:         verdictProse.trim(),
    reframedRequest: afterLabel(verdictRaw, 'Reframed Request'),
    openQuestions:   bulletsOf(sectionBody(md, 'Open Questions'), 6),
    assumptions:     bulletsOf(sectionBody(md, 'Assumptions'), 10),
  }
}

// ── Per-exercise structured parsing (drives the card layout) ────────────────
// Each returns null when the section is missing or too malformed to render as
// cards; the view then falls back to plain markdown for that exercise, so a
// hand-edited document degrades gracefully instead of vanishing.

/** `L3 — Strategic │ outcome` rungs, plus the three summary fields. */
export function parseLadder(body) {
  if (!body) return null
  const rungs = []
  for (const line of body.split(/\r?\n/)) {
    const m = line.match(/^\s*L(\d)\s*[—–-]\s*([^│|]*)[│|]\s*(.+?)\s*$/)
    if (m) rungs.push({ level: Number(m[1]), tag: m[2].trim(), text: m[3].trim() })
  }
  rungs.sort((a, b) => b.level - a.level)
  const coreIntent = afterLabel(body, 'Core Intent Statement')
  const fit        = afterLabel(body, 'Fit assessment')
  const measures   = bulletsOf(body.split(/\*\*Outcome Measures\*\*/i)[1]?.split(/\*\*Fit assessment\*\*/i)[0] ?? '', 5)
  if (!rungs.length && !coreIntent && !measures.length) return null
  return { rungs, coreIntent, outcomeMeasures: measures, fit }
}

/** Vocabulary that describes a product rather than a motive. A core intent
 *  containing any of these is describing the requested solution, which defeats
 *  the point of the exercise. */
const SOLUTION_WORDS = [
  'automate', 'automated', 'automatic', 'automation', 'system', 'platform', 'software',
  'tool', 'dashboard', 'portal', 'application', 'real-time', 'realtime', 'unified',
  'integrated', 'streamline', 'without manual intervention', 'end to end', 'end-to-end',
]

function normalise(s) {
  return String(s ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Word-overlap similarity, 0–1. Cheap and good enough to catch a restatement. */
function similarity(a, b) {
  const A = new Set(normalise(a).split(' ').filter((w) => w.length > 3))
  const B = new Set(normalise(b).split(' ').filter((w) => w.length > 3))
  if (!A.size || !B.size) return 0
  let shared = 0
  for (const w of A) if (B.has(w)) shared++
  return shared / Math.min(A.size, B.size)
}

/**
 * Quality checks on a parsed ladder. The local model can produce a ladder that
 * violates the framework — copying L3 into the core intent, or writing a core
 * intent full of product vocabulary. Surfacing that is more honest than
 * rendering a broken ladder as though it were sound.
 *
 * @returns {Array<{ severity, text }>} — empty when the ladder is well-formed.
 */
export function ladderIssues(parsed) {
  if (!parsed) return []
  const issues = []
  const intent = parsed.coreIntent ?? ''
  if (!intent) return issues

  const dup = (parsed.rungs ?? []).find((r) => similarity(intent, r.text) >= 0.8)
  if (dup) {
    issues.push({
      severity: 'error',
      text: `The core intent repeats rung L${dup.level} almost word for word. A rung is an outcome on the ladder; the core intent is the motive the ladder was climbing toward — they should not be the same sentence.`,
    })
  }

  const found = SOLUTION_WORDS.filter((w) => normalise(intent).includes(normalise(w)))
  if (found.length) {
    issues.push({
      severity: 'warn',
      text: `The core intent is not solution-neutral — it contains ${found.map((w) => `“${w}”`).join(', ')}. That describes the product rather than what someone loses without it, so it cannot be satisfied any other way.`,
    })
  }

  return issues
}

/** Table rows joined to the two-sentence expansion that follows the table. */
export function parseAntiGoalCards(body) {
  if (!body) return null
  const rows = parseAntiGoals(body)
  if (!rows.length) return null
  // Expansions are a numbered list AFTER the table; match by position.
  const afterTable = body.split(/\n(?!\s*\|)/).filter((b) => !b.trim().startsWith('|')).join('\n')
  const notes = afterTable.split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^\d+\.\s+/.test(l))
    .map((l) => l.replace(/^\d+\.\s+/, '').trim())
  return rows.map((r, i) => ({ ...r, note: notes[i] ?? '' }))
}

/** Nested 1st/2nd/3rd-order bullets, kept as a causal tree. */
export function parseFutures(body) {
  if (!body) return null
  const central = (body.match(/\*\*Central change:?\*\*\s*(.+)/i)?.[1] ?? '').trim()
  const wheel   = body.split(/\*\*Blind Spots Surfaced\*\*/i)
  const branches = []
  for (const raw of (wheel[0] ?? '').split(/\r?\n/)) {
    const m = raw.match(/^(\s*)[-*]\s*\*\*(1st|2nd|3rd)[:\s]*\*\*\s*(.*)$/i)
    if (!m) continue
    const order = m[2].toLowerCase()
    const text  = m[3].trim()
    if (!text) continue
    if (order === '1st') branches.push({ first: text, seconds: [] })
    else if (order === '2nd' && branches.length) branches.at(-1).seconds.push({ second: text, thirds: [] })
    else if (order === '3rd' && branches.at(-1)?.seconds.length) branches.at(-1).seconds.at(-1).thirds.push(text)
  }
  const blindSpots = bulletsOf(wheel[1] ?? '', 5)
  if (!branches.length && !blindSpots.length) return null
  return { central, branches, blindSpots }
}

/** Verdict prose split from the reframed request it closes with. */
export function parseVerdict(body) {
  if (!body) return null
  const [prose] = body.split(/[-*]?\s*\*\*Reframed Request\*\*/i)
  const reframed = afterLabel(body, 'Reframed Request')
  const cleaned = (prose ?? '').trim()
  if (!cleaned && !reframed) return null
  return { prose: cleaned, reframed }
}

/** The four exercise sections the tab renders as separate panels — the three
 *  framework steps in their mandatory order, then the position they produce.
 *  `body` is the raw markdown of that section so it renders with its own
 *  tables and nesting intact; empty until discovery has been run. */
export function discoverySections(md) {
  if (!md || !md.trim()) return []
  return [
    { id: 'ladder',   n: 1, title: 'Intent Ladder',
      caption: 'Root motivation and the measurable outcome beneath the request.',
      body: sectionBody(md, '1. Intent Ladder') },
    { id: 'antigoals', n: 2, title: 'Anti-Goals and Guardrails',
      caption: 'What must not be sacrificed while pursuing the intent, and the control that holds each line.',
      body: sectionBody(md, '2. Anti-Goals and Guardrails') },
    { id: 'futures',  n: 3, title: 'Futures Wheel',
      caption: 'First-, second- and third-order consequences over 6–18 months.',
      body: sectionBody(md, '3. Futures Wheel') },
    { id: 'verdict',  n: 4, title: 'Discovery Verdict',
      caption: 'The position taken, and the reframed request the Venture flow scopes.',
      body: sectionBody(md, 'Discovery Verdict') },
  ].filter((s) => s.body)
}

/** Framing sections that support the four exercises (not exercises themselves). */
export function discoveryPreamble(md) {
  if (!md || !md.trim()) return []
  return [
    { id: 'request',     title: 'Request as Stated', body: sectionBody(md, 'Request as Stated') },
    { id: 'assumptions', title: 'Assumptions',       body: sectionBody(md, 'Assumptions') },
    { id: 'questions',   title: 'Open Questions',    body: sectionBody(md, 'Open Questions') },
  ].filter((s) => s.body)
}

/** The discovery context block injected into downstream venture prompts.
 *  Returns '' when no discovery has been run, so callers can concatenate. */
export function discoveryContextBlock(item) {
  const d = parseIntentDiscovery(item?.intentDiscovery)
  if (!d) return ''
  const list = (label, arr) => (arr?.length ? `${label}:\n${arr.map((x) => `- ${x}`).join('\n')}` : null)
  return [
    '=== INTENT-DRIVEN DISCOVERY (authoritative — supersedes the original request where they conflict) ===',
    d.coreIntent      ? `Core intent (solution-neutral): ${d.coreIntent}` : null,
    d.reframedRequest ? `Reframed request: ${d.reframedRequest}` : null,
    list('Outcome measures', d.outcomeMeasures),
    d.antiGoalPairs?.length
      ? `Anti-goals and their guardrails (do not propose anything that breaches these):\n${d.antiGoalPairs.map((a) => `- ${a.antiGoal} → guardrail: ${a.guardrail}`).join('\n')}`
      : null,
    list('Projected consequences to design against', d.consequences?.slice(0, 8)),
    list('Blind spots surfaced', d.blindSpots),
    d.verdict ? `Discovery verdict: ${clip(d.verdict, 900)}` : null,
    list('Assumptions carried forward (unverified)', d.assumptions),
    list('Open questions still unanswered', d.openQuestions),
  ].filter(Boolean).join('\n\n')
}
