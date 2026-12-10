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
import { hasLiveAnswers, liveAnswersText } from './interviewAnswers.js'
import { fileKnowledgeFacts } from './fileKnowledge.js'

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
  if (liveAnswersText(item))    parts.push(`USER INTERVIEWS (what real people said — field data):\n${clip(liveAnswersText(item), 3000)}`)
  if (item.problemDiscovery)    parts.push(`TARGET-USER INTERVIEW (simulated persona — treat as hypothesis, not field data):\n${clip(item.problemDiscovery, 3000)}`)
  if (item.followUpQuestions)   parts.push(`OPEN RESEARCH QUESTIONS ALREADY RAISED:\n${clip(item.followUpQuestions, 1200)}`)
  return parts.length ? parts.join('\n\n') : '(no research has been generated for this idea yet)'
}

/** True when the Research tab has produced something worth pressure-testing. */
export function hasResearchContext(item) {
  return !!(item?.competitiveResearch || item?.problemDiscovery || hasLiveAnswers(item))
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
  '5. NEVER restate, quote or paraphrase these instructions in your answer. The reader sees only your output ' +
  'and must never see the brief. Write the finished content directly under each heading — no "Here is", no ' +
  'restating what the section is for, no describing what you are about to do.\n' +
  '6. Do NOT wrap prose in code fences. Fences are only for the ladder diagrams that explicitly ask for one.\n' +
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
  if (liveAnswersText(item))    parts.push(`USER INTERVIEWS (real people — field data):\n${clip(liveAnswersText(item), 1100)}`)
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
    id: 'ladder', label: 'Intent ladder — climbing up and down',
    payload: (item) => ({
      systemOverride: `You run the intent-ladder step of an intent-driven discovery. ${SHARED_RULES}`,
      message:
        `${briefContext(item)}\n\n${briefResearch(item)}\n\n` +
        'Write exactly these markdown sections and nothing else. Use ## for the numbered headings and ### for ' +
        'the sub-headings shown.\n\n' +

        '## Request as Stated\n' +
        "Two or three sentences in the requester's own framing, no editorialising, including what they appear " +
        'to expect it will get them. Then a bulleted list of the pain points that appear in the context above.\n\n' +

        '## Assumptions\n' +
        'Three to five numbered claims you are inferring rather than reading. Exact format:\n' +
        '1. A1 (affects AG-2): Review capacity is fixed at current headcount.\n\n' +

        '## 1. Intent Ladder\n\n' +
        'Emit all four ### sub-headings below, spelled exactly as shown. Do not merge or omit any of them.\n\n' +
        '### Climbing Up\n' +
        'Climb from the request to the strategic outcome. FIVE rungs, each with a NAMED role, in a fenced code ' +
        'block. Name the roles for this domain rather than reusing these words:\n' +
        '```\n' +
        'L0 — Request            │ [the request as stated]\n' +
        'L1 — Immediate Outcome  │ [what the request directly produces]\n' +
        'L2 — Business Outcome   │ [what that makes possible commercially or operationally]\n' +
        'L3 — Value Outcome      │ [the value someone actually receives]\n' +
        'L4 — Strategic Outcome  │ [the durable position it creates]\n' +
        '```\n' +
        'Each rung is a genuinely different claim. If two can be swapped and the ladder still reads, they are ' +
        'one rung — collapse and climb higher.\n\n' +

        '### Choosing the Correct Top Rung\n' +
        'Two short paragraphs. First: name two candidate top rungs you REJECTED and why — one too broad (it ' +
        'would apply to nearly any initiative) and one that describes an action rather than the value created. ' +
        'Second: state the rung you chose and prove it still differentiates, by listing at least four genuinely ' +
        'different ways it could be pursued. If you cannot list four, the rung is an implementation, not an ' +
        'intent — climb higher.\n\n' +

        '### Climbing Down\n' +
        'Now descend from that strategic outcome into what would be OBSERVABLE if it were true. Five rungs in a ' +
        'fenced code block, L4 down to L0, each named for what is being OBSERVED at that level (for example: ' +
        'behaviour, perceived value, capability, delivery).\n' +
        'This ladder must NOT reuse the wording of the first one. Going up asks "why does this matter"; coming ' +
        'down asks "what would we see if it were true". Every rung here names something a person could check — ' +
        'a behaviour, a judgement someone forms, a thing that gets produced. If a rung reads the same as its ' +
        'counterpart above, you have copied rather than descended: rewrite it as the evidence for that rung.\n\n' +

        '### One-Line Ladder Summary\n' +
        'One sentence: "The request is not fundamentally about X; it is about Y." Y must be the intent, not a ' +
        'restatement of the product.',
    }),
  },
  {
    // Emits only ### sub-headings, so its output lands inside the
    // "## 1. Intent Ladder" section the previous stage opened.
    id: 'ladder2', label: 'Core intent and outcome measures',
    payload: (item, prior) => ({
      systemOverride: `You run the intent-ladder step of an intent-driven discovery. ${SHARED_RULES}`,
      message:
        `${briefContext(item)}\n\n=== THE LADDER YOU JUST BUILT ===\n${clip(prior, 1800)}\n\n` +
        'Continue that section. Write exactly these three ### sub-headings and nothing else — no ## heading, no ' +
        'repetition of the ladder.\n\n' +

        '### Core Intent Statement\n' +
        'One sentence, then a justifying paragraph.\n' +
        'The sentence must pass all three tests:\n' +
        '  (a) It is NOT a copy or near-copy of any rung. A rung is an outcome on the ladder; the core intent is ' +
        'the motive the ladder was climbing toward.\n' +
        '  (b) It contains NO solution vocabulary. Banned, and anything like them: automate, automated, system, ' +
        'platform, software, tool, dashboard, portal, application, real-time, unified, integrated, streamline, ' +
        '"without manual intervention", "end to end".\n' +
        '  (c) It names WHO is affected and WHAT is at stake for them.\n' +
        'The paragraph must state which genuinely different approaches could satisfy it (at least three, one of ' +
        'them involving no new software), and then the failure mode in this form: "if the team builds the ' +
        'requested thing but [consequence], the request has shipped without satisfying the intent."\n\n' +

        '### Outcome Measures\n' +
        'FOUR measures. Each gets a #### heading naming what is being measured, then two labelled lists:\n' +
        '#### 1. [name of the measure]\n' +
        '**Genuine success**\n- three bullets describing what would actually be true\n' +
        '**Merely shipping**\n- three bullets describing what it looks like when the thing is delivered but the ' +
        'intent is not met — the plausible, comfortable-looking failure\n\n' +
        'The merely-shipping bullets are the point of this exercise: they must be things a team could honestly ' +
        'report as progress. "It failed" is not one of them. Use no invented figures — describe the signal, not ' +
        'a number you do not have.\n\n' +

        '### Intent Fit Assessment\n' +
        'Does the REQUEST as stated serve that core intent? Open with good fit, partial fit, or poor fit. Then a ' +
        'paragraph: what the request does achieve, what the intent needs that it does not reach, and therefore ' +
        'what the request should become. Do not mention spreadsheets.',
    }),
  },
  {
    id: 'antigoals', label: 'Anti-goals and guardrails',
    payload: (item, prior) => ({
      systemOverride: `You run the anti-goals step of an intent-driven discovery. ${SHARED_RULES}`,
      message:
        `${briefContext(item)}\n\n=== INTENT ESTABLISHED IN THE PREVIOUS STEP ===\n${clip(prior, 1600)}\n\n` +
        'Write this section with exactly these two ### sub-headings:\n\n' +
        '## 2. Anti-Goals and Guardrails\n\n' +
        '### Context\n' +
        'Quote the core intent from above as a markdown blockquote (a line starting with >). Then one paragraph ' +
        'stating what these anti-goals defend and why each is a realistic shortcut that could make the project ' +
        'LOOK successful in the short term while undermining the intent.\n\n' +
        '### Anti-Goals and Guardrails\n' +
        'FIVE anti-goals, in this table, using AG-n and G-n identifiers:\n' +
        '| # | Anti-Goal — What must not happen | Guardrail — How it is controlled |\n|---|---|---|\n' +
        '| **AG-1** | **Short title.** One or two sentences on what specifically must not be traded away. | ' +
        '**G-1: Short title.** The mechanism, stated as an operating rule. |\n\n' +
        'Each anti-goal must be a TEMPTING SHORTCUT a competent team would actually be pulled toward while ' +
        'chasing the intent — something that shows up as progress on a dashboard. Banned as lazy: "do not ship ' +
        'bugs", "do not miss the deadline", "do not compromise data integrity", "do not increase manual ' +
        'workload", "do not neglect training", "do not overlook compliance". Those are hygiene, not shortcuts.\n' +
        'Cover a spread of failure types across the five: quality traded for speed, capacity quietly overrun, ' +
        'the wrong thing optimised because it is measurable, dependence created that is hard to reverse, and ' +
        'cost growing in step with volume so the economics never improve.\n' +
        'Each guardrail is an operating rule that can be applied BEFORE harm, not a metric watched afterwards. ' +
        '"Review regularly" is not a guardrail; "cap weekly production at reviewer capacity and throttle when ' +
        'the queue exceeds it" is.',
    }),
  },
  {
    // Continues section 2 with ### sub-headings only.
    id: 'antigoals2', label: 'Anti-goal rationales',
    payload: (item, prior) => ({
      systemOverride: `You run the anti-goals step of an intent-driven discovery. ${SHARED_RULES}`,
      message:
        `=== THE ANTI-GOALS YOU JUST WROTE ===\n${clip(prior, 2200)}\n\n` +
        'Continue that section. Write ONE ### sub-heading and nothing else — no ## heading, no repetition of the ' +
        'table.\n\n' +
        '### Anti-Goal Rationales\n' +
        'One #### block per anti-goal, headed exactly `#### AG-n — Short title` matching the table.\n' +
        'Each block is three short paragraphs:\n' +
        '1. What would CAUSE this shortcut — the pressure or incentive that makes it attractive. Name the moment ' +
        'it becomes tempting.\n' +
        '2. Why it betrays the core intent, and why it can stay HIDDEN — what would still look fine on a report ' +
        'while the harm accumulates.\n' +
        '3. A paragraph starting `**Guardrail G-n**` explaining how that control removes the temptation rather ' +
        'than merely detecting it afterwards.\n' +
        'Where a control needs levels or criteria to be usable — review tiers, exit triggers — add a short ' +
        'bulleted list inside the block. Invent no figures; where a threshold belongs, say it must be set and by ' +
        'whom.',
    }),
  },
  {
    id: 'antigoals3', label: 'Guardrail specifications',
    payload: (item, prior) => ({
      systemOverride: `You run the anti-goals step of an intent-driven discovery. ${SHARED_RULES}`,
      message:
        `=== THE ANTI-GOALS AND GUARDRAILS SO FAR ===\n${clip(prior, 2200)}\n\n` +
        'Continue that section. Write exactly these two ### sub-headings and nothing else.\n\n' +
        '### Guardrail Specifications\n' +
        'One row per guardrail, same identifiers:\n' +
        '| Guardrail | Mechanism | Trigger or cadence | Verification |\n|---|---|---|---|\n' +
        '| **G-1: Short title** | How it operates | What fires it, or how often it runs | The artefact that ' +
        'proves it ran, and who produces it |\n\n' +
        'Verification must name a CHECKABLE artefact — a report, an audit record, a scorecard, a sign-off log — ' +
        'not "monitored" or "tracked". A guardrail nobody can prove ran is not a guardrail.\n\n' +
        '### What These Controls Prevent\n' +
        'One bullet per guardrail, each beginning `**G-n prevents**`, naming the specific shortcut it blocks. ' +
        'These must read as prevention of a named behaviour, not as generic quality aspiration.',
    }),
  },
  {
    id: 'futures', label: 'Futures wheel — first-order effects',
    payload: (item, prior) => ({
      systemOverride: `You run the futures-wheel step of an intent-driven discovery. ${SHARED_RULES}`,
      message:
        `${briefContext(item)}\n\n=== INTENT AND ANTI-GOALS FROM THE PREVIOUS STEPS ===\n${clip(prior, 2000)}\n\n` +
        'Write this section with exactly these two ### sub-headings:\n\n' +
        '## 3. Futures Wheel\n\n' +
        '### Central Change\n' +
        'The proposed solution in one plain sentence, as a markdown blockquote (a line starting with >). Then ' +
        'one short paragraph saying the wheel covers 6–18 months and includes BOTH good and bad consequences, ' +
        'because a successful first-order result can still produce harmful later effects.\n\n' +
        '### First-Order Effects\n' +
        'THREE first-order effects, each as a #### block:\n' +
        '#### 1. [short title of the direct effect]\n' +
        '[one sentence saying, in plain words, what this effect means for the people involved]\n\n' +
        '- **1st:** [the direct effect]\n' +
        '  - **2nd:** [what it triggers, naming WHO is affected]\n' +
        '    - **3rd:** [where that leads in 12–18 months]\n' +
        '  - **2nd:** [a different consequence, a different actor]\n' +
        '    - **3rd:** [where that leads]\n' +
        '  - **2nd:** [a third consequence]\n' +
        '    - **3rd:** [where that leads]\n\n' +
        'Rules that make this exercise worth doing:\n' +
        '- Each first-order effect gets THREE second-order branches, and they must NOT all point the same way. ' +
        'At least one must be a genuine downside of that effect SUCCEEDING.\n' +
        '- A second-order effect that is just the first one restated bigger is wasted. Each must name a ' +
        'different actor, team or system.\n' +
        '- Where a third-order consequence would breach one of the anti-goals above, say so inline in bold with ' +
        'its identifier, for example: violating **AG-2: Overwhelming the review team**.\n' +
        '- Across the three effects, cover at least one COMMERCIAL consequence (unit cost, margin, pricing ' +
        'power, churn) and at least one OPERATIONAL consequence, and land at least one branch on a team OUTSIDE ' +
        'the requesting one, naming that team.',
    }),
  },
  {
    id: 'futures2', label: 'Futures wheel — remaining effects',
    payload: (item, prior) => ({
      systemOverride: `You run the futures-wheel step of an intent-driven discovery. ${SHARED_RULES}`,
      message:
        `=== THE WHEEL SO FAR ===\n${clip(prior, 2200)}\n\n` +
        'Continue the First-Order Effects list with THREE MORE effects, numbered 4, 5 and 6, in the same #### ' +
        'format, with the same nesting and the same three-branch rule. Write only the #### blocks — no ### ' +
        'heading, no ## heading, no repetition of the effects above.\n\n' +
        'These three must break new ground rather than restate the first three. Between them, cover:\n' +
        '- a CAPACITY effect: what becomes the constraint once the obvious problem is solved, and who absorbs ' +
        'that work;\n' +
        '- a DEMAND effect: what the people served start expecting once this exists, and which function outside ' +
        'the requesting team has to answer for it;\n' +
        '- a DEPENDENCE effect: what the organisation becomes reliant on, and what reversing it would cost.\n' +
        'Keep flagging anti-goal breaches inline in bold with their identifiers.',
    }),
  },
  {
    id: 'futures3', label: 'Blind spots and consequence summary',
    payload: (item, prior) => ({
      systemOverride: `You run the futures-wheel step of an intent-driven discovery. ${SHARED_RULES}`,
      message:
        `=== THE COMPLETE WHEEL ===\n${clip(prior, 2600)}\n\n` +
        'Continue that section. Write exactly these two ### sub-headings and nothing else.\n\n' +
        '### Blind Spots Surfaced\n' +
        'FOUR numbered consequences the original request does not account for. Each starts with a bold title, ' +
        'then two sentences: what it is, and who it lands on. Where a blind spot connects to an anti-goal, name ' +
        'that identifier in bold. Format:\n' +
        '1. **Review capacity becomes the launch constraint.** [two sentences, naming **AG-2** if it applies]\n\n' +
        '### Consequence Summary\n' +
        'Two paragraphs. First: the credible upside path this change opens, and the secondary demands it ' +
        'creates. Second, and this is the point of the whole exercise: state what the central change ACTUALLY ' +
        'is, as opposed to how it was requested — it is rarely "add the requested thing", it is usually the ' +
        'creation of a new system with consequences across several functions. Close by naming what the rollout ' +
        'should therefore be measured by, instead of the obvious output count.',
    }),
  },
  {
    id: 'verdict', label: 'Verdict, reframed request and decision',
    payload: (item, prior) => ({
      systemOverride: `You write the closing position of an intent-driven discovery. ${SHARED_RULES}`,
      message:
        `${briefContext(item)}\n\n=== THE FULL ANALYSIS SO FAR ===\n${clip(prior, 2400)}\n\n` +
        'Write this section with exactly these three ### sub-headings:\n\n' +
        '## Discovery Verdict\n\n' +
        '### Position\n' +
        'Five or six sentences taking a CLEAR position on whether the request as stated serves the core intent. ' +
        'Open by naming the fit — partially serves it but too narrow to approve as stated, serves it, or does ' +
        'not serve it. Then: what the request WOULD achieve, what it does not achieve by itself, the primary ' +
        'risks drawn from the anti-goals and the futures wheel (name them), and therefore what the initiative ' +
        'should become. Do not hedge with "should be carefully managed" — that is a non-answer.\n\n' +
        '### Reframed Request\n' +
        'A markdown blockquote (lines starting with >) giving a concrete scope that serves the core intent, ' +
        'respects the anti-goals, answers the futures-wheel risks, and is specific enough to build against. It ' +
        'must state what is done FIRST, what gates expansion, and what evidence must appear before scaling. If ' +
        'the only change from the original request is a caveat appended to the same scope, you have not ' +
        'reframed it — rewrite it.\n\n' +
        '### Decision\n' +
        'One bold blockquote line naming the decision in the form "**Proceed with X, not Y.**" — where Y is the ' +
        'thing that was originally requested. Then one paragraph: what this first step must validate, and what ' +
        'happens if the thresholds are NOT met — throttle, revise, change approach, or stop. Say the word stop ' +
        'if stopping is a real option.',
    }),
  },
  {
    id: 'verdict2', label: 'Why this verdict, and open questions',
    payload: (item, prior) => ({
      systemOverride: `You write the closing position of an intent-driven discovery. ${SHARED_RULES}`,
      message:
        `=== THE ANALYSIS AND THE VERDICT ===\n${clip(prior, 2600)}\n\n` +
        'Continue. Write one ### sub-heading, then one ## section, and nothing else.\n\n' +
        '### Why This Is the Correct Verdict\n' +
        'Two short paragraphs. First: name the assumption the ORIGINAL request was making that the discovery ' +
        'work did not support — usually that the requested thing is the constraint, when the real constraint ' +
        'lies elsewhere. Second: state what the reframed version preserves from the original idea and what it ' +
        'adds that the intent requires.\n\n' +
        'Then a bulleted list of the CONDITIONS the reframed request carries, each a bold label followed by one ' +
        'sentence. Derive the labels from this analysis rather than copying these: trust, quality, operational ' +
        'sustainability, commercial viability, flexibility, validation. Each condition must trace to an ' +
        'anti-goal, an outcome measure or a futures-wheel consequence.\n\n' +
        '## Open Questions\n' +
        'The four questions that would most change this analysis, ordered by impact. Each is addressed to a ' +
        'named role or function and asks for a concrete fact or decision. Format: "1. [question] — [role]".',
    }),
  },
  // The intents, one by one (user, 2026-12-04: an Intents tab with the business
  // problem, the target users, and per intent its statement, what the system
  // should do and the expected outcome). Last, so it reads the whole analysis.
  {
    id: 'intents', label: 'Intents — what each user needs the system to do',
    payload: (item, prior) => ({
      systemOverride: `You write the intents section of an intent-driven discovery. ${SHARED_RULES}`,
      message:
        `${briefContext(item)}\n\n${briefResearch(item)}\n\n` +
        `${fileKnowledgeFacts(item.id, { chars: 1800, numbered: true }) || '(no files read)'}\n\n` +
        `=== THE ANALYSIS SO FAR ===\n${clip(prior, 2200)}\n\n` +
        'Write one ## section with exactly these ### sub-headings, and nothing else.\n\n' +
        `## ${INTENTS_HEADING}\n\n` +
        '### Business Problem\n' +
        'Two or three sentences: the business problem these intents serve, in plain words, drawn from the core ' +
        'intent and the verdict above.\n\n' +
        '### Target Users\n' +
        'A bulleted list of the user groups, each a bold name followed by one sentence on their situation.\n\n' +
        '### Intent 1: [a short name]\n' +
        'Exactly seven bullets, each on one line, labelled exactly like this:\n' +
        '- **Intent statement:** "When [situation], I want to [goal], so I can [result]." In the user\'s terms, solution-neutral.\n' +
        '- **Context:** two or three sentences on why this intent matters, citing what the analysis above found ' +
        '(an assumption, an anti-goal, a consequence on the futures wheel, or an open question).\n' +
        '- **Who it serves:** the target user groups above that hold this intent, and how it differs between them.\n' +
        '- **What the system should do:** two or three concrete behaviours, separated by semicolons.\n' +
        '- **Expected outcome:** what changes for the user and for the business, and the signal that shows it ' +
        'happened. No invented numbers.\n' +
        '- **Guardrail:** what must not get worse while serving this intent, taken from the anti-goals.\n' +
        '- **Sources:** what this intent rests on, as codes separated by commas: F1, F2 and so on for the numbered ' +
        'files above, BRIEF for the problem as recorded, INTERVIEWS for real user interviews, SIMULATED for the ' +
        'simulated interview, RESEARCH for the competitive research. Write NONE when nothing above says it and it ' +
        'is your inference. Name only what actually says it.\n\n' +
        'Write three to five intents in this form, numbered Intent 1, Intent 2 and so on.',
    }),
  },
]

/** The heading of the intents section in the discovery document. */
export const INTENTS_HEADING = 'Intents'

/** The intents step alone, for a discovery written before it existed. */
export const INTENTS_STAGE = DISCOVERY_STAGES.find((s) => s.id === 'intents')

/**
 * The intents section, structured: { problem, users: [{ name, text }],
 * intents: [{ n, name, statement, context, who, does, outcome, guardrail }] }.
 * Fields the model left out are ''. Null when there is no intents section.
 */
export function parseIntents(md) {
  const body = sectionBody(md, INTENTS_HEADING)
  if (!body) return null
  const subs = {}
  const intents = []
  for (const part of body.split(/^###\s+/m).slice(1)) {
    const nl = part.indexOf('\n')
    const head = (nl === -1 ? part : part.slice(0, nl)).trim()
    const text = (nl === -1 ? '' : part.slice(nl + 1)).trim()
    const m = /^intent\s*(\d+)\s*[:.—–-]?\s*(.*)$/i.exec(head)
    if (m) {
      const field = (label) => {
        const line = text.split(/\r?\n/).find((l) => new RegExp(`^\\s*[-*]?\\s*\\**${label}\\**\\s*:?\\**`, 'i').test(l))
        return line ? line.replace(new RegExp(`^\\s*[-*]?\\s*\\**${label}\\**\\s*:?\\s*\\**\\s*`, 'i'), '').replace(/\*\*/g, '').trim() : ''
      }
      intents.push({
        n: Number(m[1]), name: m[2].replace(/\*\*/g, '').trim(),
        statement: field('intent statement').replace(/^"(.*)"$/, '$1'),
        context: field('context'), who: field('who it serves'),
        does: field('what the system should do'), outcome: field('expected outcome'), guardrail: field('guardrail'),
        ...(field('sources') ? { sources: field('sources') } : {}),
      })
    } else subs[head.toLowerCase()] = text
  }
  const users = (subs['target users'] ?? '').split(/\r?\n/)
    .map((l) => l.trim()).filter((l) => /^[-*]\s+/.test(l))
    .map((l) => {
      const t = l.replace(/^[-*]\s+/, '')
      const b = /^\*\*(.+?)\*\*\s*[:—–-]?\s*(.*)$/.exec(t)
      return b ? { name: b[1].trim().replace(/[:—–-]\s*$/, '').trim(), text: b[2].trim() } : { name: '', text: t.replace(/\*\*/g, '') }
    })
  const problem = (subs['business problem'] ?? '').replace(/\*\*/g, '').trim()
  if (!problem && !users.length && !intents.length) return null
  return { problem, users, intents }
}

/** The labels each intent's parts are written under, in order. */
export const INTENT_LABELS = [
  ['statement', 'Intent statement'], ['context', 'Context'], ['who', 'Who it serves'],
  ['does', 'What the system should do'], ['outcome', 'Expected outcome'], ['guardrail', 'Guardrail'],
]

/** One line of markdown: no line breaks inside a bullet. */
const oneLine = (t) => String(t ?? '').replace(/\s*\r?\n\s*/g, ' ').trim()

/** parseIntents' shape back to the "## Intents" markdown (for edits made on the page). */
export function formatIntents({ problem = '', users = [], intents = [] } = {}) {
  const out = [`## ${INTENTS_HEADING}`, '']
  if (problem.trim()) out.push('### Business Problem', problem.trim(), '')
  if (users.length) {
    out.push('### Target Users')
    for (const u of users) out.push(u.name ? `- **${oneLine(u.name)}:** ${oneLine(u.text)}` : `- ${oneLine(u.text)}`)
    out.push('')
  }
  intents.forEach((it, i) => {
    out.push(`### Intent ${i + 1}: ${oneLine(it.name)}`.trimEnd())
    for (const [key, label] of INTENT_LABELS) if (oneLine(it[key])) out.push(`- **${label}:** ${oneLine(it[key])}`)
    if (oneLine(it.sources)) out.push(`- **Sources:** ${oneLine(it.sources)}`)
    out.push('')
  })
  return out.join('\n').trim()
}

// ── Where each intent came from ─────────────────────────────────────────────
// (user, 2026-12-10: "show where .0 got the information from. Tag the document
// and flag what is an hypothesis.") .0 names codes when it drafts; PointZero
// keeps only files that were actually sent, by name. Nothing is matched or
// guessed afterwards, so an intent drafted before this says it was not recorded.

/** The codes .0 may write, and the words kept in the document for each. */
export const INTENT_SOURCE_KINDS = {
  BRIEF: 'Problem as recorded',
  INTERVIEWS: 'User interviews',
  RESEARCH: 'Competitive research',
  SIMULATED: 'Simulated interview',
  YOU: 'Written by you',
}
/** Kinds that ground an intent in something a person said or a document holds. */
const GROUNDED = new Set([INTENT_SOURCE_KINDS.BRIEF, INTENT_SOURCE_KINDS.INTERVIEWS, INTENT_SOURCE_KINDS.RESEARCH, INTENT_SOURCE_KINDS.YOU])
const NONE = 'None'
const SOURCES_LINE = /^(\s*[-*]\s*\**\s*sources\s*\**\s*:?\s*\**\s*)(.*)$/gim

/**
 * The intents section with each Sources line's codes turned into what they
 * name: `File "name"` for a file sent as F1, F2 (`files`, in the order the
 * prompt numbered them), the kind's words, or None. Unknown codes are dropped.
 */
export function resolveIntentSources(section, files = []) {
  return String(section ?? '').replace(SOURCES_LINE, (_, lead, rest) => {
    const out = []
    for (const raw of rest.replace(/\*\*/g, '').split(/[,;]/)) {
      const t = raw.trim().replace(/^\[|\]\.?$/g, '').replace(/\.$/, '')
      const f = /^F\s*(\d+)$/i.exec(t)
      const words = f ? (files[Number(f[1]) - 1]?.name ? `File "${files[Number(f[1]) - 1].name}"` : null)
        : INTENT_SOURCE_KINDS[t.toUpperCase()] ?? null
      if (words && words !== INTENT_SOURCE_KINDS.YOU && !out.includes(words)) out.push(words)
    }
    return `${lead}${out.length ? out.join('; ') : NONE}`
  })
}

/**
 * An intent's sources, read: { recorded, files: [{ name }], kinds: [words],
 * hypothesis }. Not recorded when the intent has no Sources line. A hypothesis
 * rests on no file, brief, interview or research: only the simulated
 * interview or .0's own inference.
 */
export function intentSources(it) {
  const raw = String(it?.sources ?? '').trim()
  if (!raw) return { recorded: false, files: [], kinds: [], hypothesis: false }
  const files = []
  const kinds = []
  for (const part of raw.split(';').map((p) => p.trim()).filter(Boolean)) {
    const f = /^file\s+"(.+)"$/i.exec(part)
    if (f) files.push({ name: f[1] })
    else if (Object.values(INTENT_SOURCE_KINDS).includes(part)) kinds.push(part)
  }
  return { recorded: true, files, kinds, hypothesis: !files.length && !kinds.some((k) => GROUNDED.has(k)) }
}

/** The document with its intents section replaced by `section` (or added at the end). */
export function withIntents(md, section) {
  const doc = String(md ?? '')
  const clean = String(section ?? '').trim()
  const re = new RegExp(`^##\\s+${INTENTS_HEADING}\\s*$[\\s\\S]*?(?=^##\\s+|(?![\\s\\S]))`, 'im')
  return re.test(doc) ? doc.replace(re, `${clean}\n\n`).trim() : `${doc.trim()}\n\n${clean}`.trim()
}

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
      'the PointZero.\n\n' +

      '## Open Questions\n' +
      'The three to five questions that would most change this analysis, ordered by impact. Each is addressed to a ' +
      'specific role or function and asks for a concrete fact or decision — e.g. "What is the current review-time ' +
      'baseline, and who owns that measurement?" No vague research topics.',
  }
}

// ── Parsing: markdown → structured context for the PointZero ─────────────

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

/**
 * The document with one "## heading" section's body replaced, everything else
 * untouched (user, 2026-12-10: "users should be able to edit each tab
 * separately"). A heading the document lacks is added at the end.
 */
export function withSectionBody(md, heading, body) {
  const doc = String(md ?? '')
  const want = heading.trim().toLowerCase()
  const clean = String(body ?? '').trim()
  const parts = doc.split(/^(?=##\s+)/m)
  let hit = false
  const next = parts.map((part) => {
    const m = part.match(/^##\s+([^\n]*)/)
    if (hit || !m || m[1].trim().toLowerCase() !== want) return part
    hit = true
    return `## ${m[1].trim()}\n\n${clean}\n\n`
  })
  return hit ? next.join('').trim() : `${doc.trim()}\n\n## ${heading}\n\n${clean}`.trim()
}

/** Sub-section body with any echoed brief removed (see stripInstructionEcho). */
const cleanBody = (s) => stripInstructionEcho(s)

function bulletsOf(body, limit = 12) {
  return body.split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^[-*]\s+|^\d+\.\s+/.test(l))
    .map((l) => l.replace(/^[-*]\s+|^\d+\.\s+/, '').trim())
    .filter(Boolean)
    .slice(0, limit)
}

/** Anti-goal / guardrail pairs from the markdown table. Rows are taken from
 *  the FIRST table only, so a later specifications table cannot leak in. */
function parseAntiGoals(body) {
  const firstTable = String(body ?? '').split(/\n(?=\s*(?:###|####|[^|\s]))/)
    .find((chunk) => /^\s*\|/m.test(chunk)) ?? body
  return tableRows(firstTable, 3)
    .map((cells) => ({ n: cells[0], antiGoal: cells[1], guardrail: cells[2] }))
    .filter((r) => r.antiGoal && r.guardrail)
    .slice(0, 8)
}

function afterLabel(body, label) {
  const re = new RegExp(`\\*\\*${label}\\*\\*\\s*[—:-]?\\s*([\\s\\S]*?)(?=\\n\\s*\\n|\\n\\s*[-*]\\s*\\*\\*|$)`, 'i')
  return (body.match(re)?.[1] ?? '').replace(/^\s*[—:-]\s*/, '').trim()
}

/**
 * Structured slice the PointZero consumes instead of the raw request.
 * Everything is best-effort: a hand-edited document that no longer matches the
 * template degrades to fewer fields, never to a thrown error.
 */
export function parseIntentDiscovery(md) {
  if (!md || !md.trim()) return null
  const ladder     = sectionBody(md, '1. Intent Ladder')
  const antiBody   = sectionBody(md, '2. Anti-Goals and Guardrails')
  const futures    = sectionBody(md, '3. Futures Wheel')
  const verdictRaw = sectionBody(md, 'Discovery Verdict')
  // Prefer the structured exercise: it reads ONLY the anti-goal table. The
  // legacy scan swept every 3+ column table in the section, so the guardrail
  // SPECIFICATIONS table leaked in as extra "anti-goals" (7 instead of 5,
  // including a header row rendered as "Mechanism → Trigger or Cadence").
  const exercise   = parseAntiGoalExercise(antiBody)
  const antiGoals  = exercise
    ? exercise.cards.map((c) => ({
        n: c.agId,
        antiGoal:  [c.antiTitle, c.antiGoal].filter(Boolean).join(' — '),
        guardrail: [c.guardTitle, c.guardrail].filter(Boolean).join(' — '),
      }))
    : parseAntiGoals(antiBody)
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
  const subs = parseSubsections(body)
  const find = (re) => subs.find((s) => s.title && re.test(s.title))

  // The core intent may be a `### Core Intent Statement` sub-section (current
  // format) or an inline `**Core Intent Statement** —` label (older documents).
  const intentSub = find(/core intent/i)
  const intentRaw = intentSub?.body ?? ''
  const firstSentence = intentRaw.split(/\n\s*\n/)[0]?.trim() ?? ''
  const coreIntent = (intentSub ? firstSentence : afterLabel(body, 'Core Intent Statement')).trim()

  // Climbing-up rungs come from that sub-section, or — when the model omits
  // the heading and writes the ladder straight under the section, which it
  // does — from the untitled lead block. NEVER from the whole body: that also
  // sweeps in the climbing-down ladder and every rung renders twice.
  const lead   = subs.find((s) => !s.title)
  const upBody = find(/climbing up/i)?.body ?? lead?.body ?? ''
  const rungs  = parseRungs(upBody).sort((a, b) => b.level - a.level)
  const down   = parseRungs(find(/climbing down/i)?.body ?? '').sort((a, b) => b.level - a.level)

  const measuresSub = find(/outcome measures/i)
  const measures    = parseMeasures(measuresSub?.body ?? '')
  const fitSub      = find(/fit assessment/i)

  const legacyMeasures = measures.length ? [] : bulletsOf(
    body.split(/\*\*Outcome Measures\*\*/i)[1]?.split(/\*\*Fit assessment\*\*/i)[0] ?? '', 5)

  if (!rungs.length && !coreIntent && !measures.length && !legacyMeasures.length) return null
  return {
    subs, rungs, down,
    coreIntent,
    intentRationale: intentSub ? intentRaw.slice(firstSentence.length).trim() : '',
    topRung:  find(/top rung/i)?.body ?? '',
    summary:  find(/one-line|one line/i)?.body ?? '',
    measures,
    outcomeMeasures: legacyMeasures,   // legacy flat bullets
    fit: fitSub?.body ?? afterLabel(body, 'Fit assessment'),
  }
}

// ── Instruction echo ────────────────────────────────────────────────────────
// Small models restate the brief before answering — "One sentence, then a
// justifying paragraph. The sentence must pass all three tests…" rendered as
// if it were the core intent — and sometimes fence the real answer beneath it.
// The reader must never see the brief, so it is stripped on the way in.

/** Phrases that only ever appear in OUR prompt, never in a finished answer. */
const ECHO_MARKERS = [
  /\bmust pass all three tests\b/i,
  /\bone sentence, then a justifying paragraph\b/i,
  /\btwo short paragraphs\b/i,
  /\bbanned,? and anything like\b/i,
  /\bno solution vocabulary\b/i,
  /\bcontinue that section\b/i,
  /\bno ##+ heading\b/i,
  /\bwrite (only )?(exactly )?(these|this|the following)\b/i,
  /\bin the same #+ format\b/i,
  /\bemit all\b/i,
  /\brules that make this exercise\b/i,
  /^\s*(FOUR|FIVE|THREE|SIX)\b.{0,60}\b(anti-goals|effects|measures|rungs|consequences|questions)\b/i,
  // Scoped to the exercise's own nouns — a bare "each X must be Y" is ordinary
  // prose and a real answer is allowed to say it.
  /\beach (anti-goal|guardrail|rung|outcome measure|first-order effect|blind spot|branch) must\b/i,
  /\bthe (sentence|paragraph) must\b/i,
]

const looksLikeInstruction = (s) => ECHO_MARKERS.some((re) => re.test(s))

/** Fenced block contents, in order. */
function fencedBlocks(text) {
  return [...String(text ?? '').matchAll(/```[a-z]*\n([\s\S]*?)```/gi)].map((m) => m[1].trim())
}

/**
 * Remove echoed brief text from a model answer.
 *  - If the prose outside a code fence reads as instructions while the fence
 *    holds real content, the fence WAS the answer — unwrap it.
 *  - Otherwise drop leading paragraphs that read as instructions.
 * Returns the text unchanged when nothing matches, so real answers that happen
 * to contain a directive word are never mangled.
 */
export function stripInstructionEcho(text) {
  const src = String(text ?? '')
  if (!src.trim()) return ''

  const fences = fencedBlocks(src)
  if (fences.length) {
    const outside = src.replace(/```[a-z]*\n[\s\S]*?```/gi, ' ').trim()
    // A ladder diagram is legitimate fenced content — leave those alone.
    const isLadder = fences.some((f) => /^\s*L\d\s*[—–-]/m.test(f))
    if (!isLadder && looksLikeInstruction(outside) && fences.join('\n').length > 40) {
      return fences.join('\n\n').trim()
    }
  }

  const paras = src.split(/\n\s*\n/)
  let i = 0
  while (i < paras.length && looksLikeInstruction(paras[i])) i++
  const kept = paras.slice(i).join('\n\n').trim()
  return kept || src.trim()
}

/** Split an exercise body into its `###` sub-sections, preserving order.
 *  Text before the first sub-heading is returned as an untitled lead block. */
export function parseSubsections(body) {
  if (!body) return []
  const out = []
  const parts = String(body).split(/^###\s+(?!#)/m)
  const lead = cleanBody(parts.shift())
  if (lead) out.push({ title: null, body: lead })
  for (const p of parts) {
    const nl = p.indexOf('\n')
    out.push({
      title: (nl === -1 ? p : p.slice(0, nl)).trim(),
      body:  cleanBody(nl === -1 ? '' : p.slice(nl + 1)),
    })
  }
  return out
}

/** `L4 — Strategic Outcome │ text` rungs from a block, fenced or not. */
export function parseRungs(body) {
  if (!body) return []
  const rungs = []
  for (const line of String(body).split(/\r?\n/)) {
    const m = line.match(/^\s*L(\d)\s*[—–-]\s*([^│|]*)[│|]\s*(.+?)\s*$/)
    if (m) rungs.push({ level: Number(m[1]), tag: m[2].trim(), text: m[3].trim() })
  }
  return rungs
}

/** Outcome measures: `#### n. Name` each with genuine-success vs merely-shipping. */
export function parseMeasures(body) {
  if (!body) return []
  const blocks = String(body).split(/^####\s+/m).slice(1)
  return blocks.map((b) => {
    const nl    = b.indexOf('\n')
    const title = (nl === -1 ? b : b.slice(0, nl)).replace(/^\d+\.\s*/, '').trim()
    const rest  = nl === -1 ? '' : b.slice(nl + 1)
    const [beforeFail, afterFail] = rest.split(/\*\*Merely shipping\*\*:?/i)
    const genuineSrc = (beforeFail ?? '').split(/\*\*Genuine success\*\*:?/i).pop() ?? ''
    return { title, genuine: bulletsOf(genuineSrc, 6), merely: bulletsOf(afterFail ?? '', 6) }
  }).filter((m) => m.title && (m.genuine.length || m.merely.length))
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

/** Climbing down must answer a different question from climbing up. When the
 *  model returns a copy, the second ladder is decoration. */
export function descentIssues(parsed) {
  if (!parsed?.down?.length || !parsed?.rungs?.length) return []
  const same = parsed.down.filter((d) => {
    const up = parsed.rungs.find((u) => u.level === d.level)
    return up && similarity(up.text, d.text) >= 0.85
  })
  if (same.length < Math.min(parsed.down.length, parsed.rungs.length)) return []
  return [{
    severity: 'error',
    text: 'Climbing down repeats climbing up rung for rung. Going up asks why the request matters; coming down asks how anyone would know the strategic outcome actually happened — the second ladder should name observable signals, not restate the first.',
  }]
}

/** Markdown table body rows as cell arrays.
 *  The header is the row immediately before the `|---|---|` divider — matching
 *  on cell TEXT is unreliable (the anti-goal table's first header cell is just
 *  "#", which looks like data), so position is what identifies it. */
function tableRows(text, minCols = 2) {
  const rows = String(text ?? '').split(/\r?\n/)
    .filter((l) => /^\s*\|.*\|\s*$/.test(l))
    .map((l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()))
  const isDivider = (r) => !!r && r.every((c) => /^:?-{2,}:?$/.test(c) || c === '')
  const out = []
  for (let i = 0; i < rows.length; i++) {
    if (isDivider(rows[i]) || isDivider(rows[i + 1])) continue   // divider, or the header above one
    if (rows[i].length >= minCols) out.push(rows[i])
  }
  return out
}

const stripMd = (s) => String(s ?? '').replace(/\*\*/g, '').trim()
/** `**AG-3**` / `G-2:` → `AG-3` / `G-2`. */
const idOf = (s) => (String(s ?? '').match(/\b(AG|G)-(\d+)/i)?.[0] ?? '').toUpperCase()
/** Leading `**Title.**` split from the sentences that follow it. */
function splitTitled(cell) {
  const m = String(cell ?? '').match(/^\s*\*\*(.+?)\*\*[.:]?\s*([\s\S]*)$/)
  if (!m) return { title: '', text: stripMd(cell) }
  return { title: m[1].replace(/^(AG|G)-\d+[:—–-]?\s*/i, '').replace(/[.:]$/, '').trim(), text: stripMd(m[2]) }
}

/**
 * Full anti-goals exercise: the context, one card per anti-goal carrying its
 * guardrail, rationale and specification, and the prevention mapping. Returns
 * null when there is no usable table, so the view falls back to markdown.
 */
export function parseAntiGoalExercise(body) {
  if (!body) return null
  const subs = parseSubsections(body)
  const find = (re) => subs.find((s) => s.title && re.test(s.title))
  const lead = subs.find((s) => !s.title)

  const tableSub = find(/^anti-goals and guardrails$/i)
    ?? subs.find((s) => tableRows(s.body, 3).length > 0)
    ?? lead
  const rows = tableRows(tableSub?.body ?? '', 3)
  if (!rows.length) return null

  // Rationales: #### AG-n blocks inside the rationales sub-section.
  const rationales = {}
  const ratBody = find(/rationale/i)?.body ?? ''
  for (const block of ratBody.split(/^####\s+/m).slice(1)) {
    const nl = block.indexOf('\n')
    const id = idOf(nl === -1 ? block : block.slice(0, nl))
    if (id) rationales[id] = (nl === -1 ? '' : block.slice(nl + 1)).trim()
  }

  // Specifications: | Guardrail | Mechanism | Trigger | Verification |
  const specs = {}
  for (const cells of tableRows(find(/specification/i)?.body ?? '', 4)) {
    const id = idOf(cells[0])
    if (id) specs[id] = { mechanism: stripMd(cells[1]), trigger: stripMd(cells[2]), verification: stripMd(cells[3]) }
  }

  // Prevention mapping: one bullet per guardrail.
  const prevents = {}
  for (const b of bulletsOf(find(/prevent/i)?.body ?? '', 8)) {
    const id = idOf(b)
    if (id) prevents[id] = stripMd(b).replace(/^\s*(AG|G)-\d+\s*/i, '').replace(/^prevents\s*/i, '').trim()
  }

  const cards = rows.map((cells, i) => {
    const agId = idOf(cells[0]) || `AG-${i + 1}`
    const gId  = idOf(cells[2]) || `G-${agId.replace(/^AG-/, '')}`
    const anti = splitTitled(cells[1])
    const guard = splitTitled(cells[2])
    return {
      n: agId.replace(/^AG-/, ''),
      agId, gId,
      antiTitle: anti.title, antiGoal: anti.text || anti.title,
      guardTitle: guard.title, guardrail: guard.text || guard.title,
      rationale: rationales[agId] ?? '',
      spec: specs[gId] ?? null,
      prevents: prevents[gId] ?? '',
    }
  })

  return { context: find(/^context$/i)?.body ?? '', cards }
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

/** Bare `- **1st:**` / `2nd` / `3rd` bullets into a causal tree. */
function parseBranchTree(text) {
  const branches = []
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const m = raw.match(/^(\s*)[-*]\s*\*\*(1st|2nd|3rd)[:\s]*\*\*\s*(.*)$/i)
    if (!m) continue
    const order = m[2].toLowerCase()
    const text2 = m[3].trim()
    if (!text2) continue
    if (order === '1st') branches.push({ first: text2, seconds: [] })
    else if (order === '2nd' && branches.length) branches.at(-1).seconds.push({ second: text2, thirds: [] })
    else if (order === '3rd' && branches.at(-1)?.seconds.length) branches.at(-1).seconds.at(-1).thirds.push(text2)
  }
  return branches
}

/** Anti-goal identifiers referenced anywhere in a string — a third-order
 *  consequence naming AG-2 is claiming a guardrail breach, which the card
 *  marks rather than leaving buried in prose. */
export function breachedAntiGoals(text) {
  return [...new Set(String(text ?? '').match(/\bAG-\d+/gi) ?? [])].map((s) => s.toUpperCase())
}

/**
 * Full futures wheel: central change, named first-order effects each with
 * their own branch tree, blind spots and the closing summary. Returns null
 * when nothing parses, so the view falls back to markdown.
 */
export function parseFuturesExercise(body) {
  if (!body) return null
  const subs = parseSubsections(body)
  const find = (re) => subs.find((s) => s.title && re.test(s.title))
  const lead = subs.find((s) => !s.title)

  const centralBody = find(/central change/i)?.body ?? lead?.body ?? ''
  const central = (centralBody.match(/^>\s*(.+)$/m)?.[1]
    ?? centralBody.match(/\*\*Central change:?\*\*\s*(.+)/i)?.[1]
    ?? '').trim()
  // Only the prose BETWEEN the central-change line and the first branch. A
  // plain filter swallowed the whole legacy document — which has no Central
  // Change sub-heading — into one unreadable paragraph.
  const centralNote = (() => {
    const out = []
    let seenCentral = false
    for (const l of centralBody.split(/\r?\n/)) {
      if (/^\s*>/.test(l) || /\*\*Central change/i.test(l)) { seenCentral = true; continue }
      if (!seenCentral) continue
      if (/^\s*([-*]|\d+\.)\s/.test(l) || /^\s*#/.test(l)) break   // the branches start here
      if (l.trim()) out.push(l.trim())
      else if (out.length) break                                    // blank line ends the note
    }
    return out.join(' ').trim()
  })()

  // Effects are #### blocks; they may sit under "First-Order Effects" or,
  // when a later stage appends them, directly in the section.
  const effectSource = [find(/first-order effects/i)?.body, lead?.body, body]
    .filter(Boolean)
    .find((t) => /^####\s+/m.test(t)) ?? ''
  const effects = effectSource.split(/^####\s+/m).slice(1).map((blk) => {
    const nl    = blk.indexOf('\n')
    const title = (nl === -1 ? blk : blk.slice(0, nl)).replace(/^\d+\.\s*/, '').trim()
    const rest  = nl === -1 ? '' : blk.slice(nl + 1)
    const intro = rest.split(/\r?\n/).find((l) => l.trim() && !/^\s*[-*]/.test(l))?.trim() ?? ''
    const branches = parseBranchTree(rest)
    return { title, intro, branches }
  }).filter((e) => e.title && e.branches.length)

  const blindSpots = bulletsOf(find(/blind spot/i)?.body ?? '', 6)
  const summary    = find(/consequence summary/i)?.body ?? ''

  // Older single-block documents: flat bullets, no #### effects.
  if (!effects.length) {
    const flat = parseBranchTree(body.split(/\*\*Blind Spots Surfaced\*\*/i)[0] ?? body)
    if (!flat.length && !blindSpots.length) return null
    return { central, centralNote, effects: flat.map((b) => ({ title: '', intro: '', branches: [b] })), blindSpots: blindSpots.length ? blindSpots : bulletsOf(body.split(/\*\*Blind Spots Surfaced\*\*/i)[1] ?? '', 5), summary, legacy: true }
  }
  return { central, centralNote, effects, blindSpots, summary, legacy: false }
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

/** Blockquote lines, joined; falls back to the whole text when there are none. */
function quotedText(body) {
  const quoted = String(body ?? '').split(/\r?\n/)
    .filter((l) => /^\s*>/.test(l))
    .map((l) => l.replace(/^\s*>\s?/, '').trim())
    .filter(Boolean)
  return quoted.join(' ').trim()
}

/** Verdict exercise: the position, the reframed request, the decision, the
 *  reasoning behind it and the conditions it carries. Old documents (a prose
 *  block with an inline **Reframed Request** label) still parse. */
export function parseVerdict(body) {
  if (!body) return null
  const subs = parseSubsections(body)
  const find = (re) => subs.find((s) => s.title && re.test(s.title))
  const lead = subs.find((s) => !s.title)

  const posSub   = find(/^position$/i)
  const reSub    = find(/reframed request/i)
  const decSub   = find(/^decision$/i)
  const whySub   = find(/why this is the correct/i)

  // Legacy: everything before an inline "**Reframed Request**" label.
  const legacyProse = (lead?.body ?? body).split(/[-*]?\s*\*\*Reframed Request\*\*/i)[0]?.trim() ?? ''

  const prose    = posSub?.body ?? legacyProse
  const reframed = reSub ? (quotedText(reSub.body) || reSub.body) : afterLabel(body, 'Reframed Request')
  const decisionLine = decSub ? quotedText(decSub.body) : ''
  const decisionNote = decSub
    ? decSub.body.split(/\r?\n/).filter((l) => l.trim() && !/^\s*>/.test(l)).join(' ').trim()
    : ''
  const why        = whySub ? whySub.body.split(/\r?\n\s*[-*]\s/)[0].trim() : ''
  const conditions = whySub ? bulletsOf(whySub.body, 8) : []

  if (!prose && !reframed && !decisionLine) return null
  return { prose, reframed, decisionLine, decisionNote, why, conditions }
}

/** The four exercise sections the tab renders as separate panels — the three
 *  framework steps in their mandatory order, then the position they produce.
 *  `body` is the raw markdown of that section so it renders with its own
 *  tables and nesting intact; empty until discovery has been run. */
export function discoverySections(md) {
  if (!md || !md.trim()) return []
  return [
    { id: 'ladder',   n: 1, title: 'Intent Ladder', heading: '1. Intent Ladder',
      caption: 'Root motivation and the measurable outcome beneath the request.',
      body: sectionBody(md, '1. Intent Ladder') },
    { id: 'antigoals', n: 2, title: 'Anti-Goals and Guardrails', heading: '2. Anti-Goals and Guardrails',
      caption: 'What must not be sacrificed while pursuing the intent, and the control that holds each line.',
      body: sectionBody(md, '2. Anti-Goals and Guardrails') },
    { id: 'futures',  n: 3, title: 'Futures Wheel', heading: '3. Futures Wheel',
      caption: 'First-, second- and third-order consequences over 6–18 months.',
      body: sectionBody(md, '3. Futures Wheel') },
    { id: 'verdict',  n: 4, title: 'Discovery Verdict', heading: 'Discovery Verdict',
      caption: 'The position taken, and the reframed request the PointZero scopes.',
      body: sectionBody(md, 'Discovery Verdict') },
  ].filter((s) => s.body)
}

/** Framing sections that support the four exercises (not exercises themselves). */
export function discoveryPreamble(md) {
  if (!md || !md.trim()) return []
  return [
    { id: 'request',     title: 'Request as Stated', heading: 'Request as Stated', body: sectionBody(md, 'Request as Stated') },
    { id: 'assumptions', title: 'Assumptions',       heading: 'Assumptions', body: sectionBody(md, 'Assumptions') },
    { id: 'questions',   title: 'Open Questions',    heading: 'Open Questions', body: sectionBody(md, 'Open Questions') },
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
