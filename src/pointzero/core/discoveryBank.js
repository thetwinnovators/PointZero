// src/pointzero/core/discoveryBank.js — the problem discovery question bank
// (user, 2026-12-18): 60 questions in 8 sections, curated for each request.
// "Do not give the user all 60 of these questions at once, only the relevant
// questions" and "the goal isn't to show all 60 questions in a session".
//
// Pure and without a model. curateDiscovery() reads the request (and the
// framing when there is one), sees what it already says (who, where, when,
// the impact, how it is handled today, the evidence, the goal) and picks the
// questions that fill the gaps: a handful, at most two per section, in the
// bank's order. A question whose subject the request already covers is
// passed over, unless it digs deeper into what was said.
//
// Used by: the discovery questions .0 writes (sprintDocs.js, the curated
// list is the bank it draws from) and .0's probing questions when it
// clarifies a request (tailorQuestions.js, doitStore.js).

export const DISCOVERY_SECTIONS = [
  { key: 'area', label: 'Problem area discovery' },
  { key: 'what', label: 'What: problem definition' },
  { key: 'who', label: 'Who: people and stakeholders' },
  { key: 'where', label: 'Where: problem environment' },
  { key: 'when', label: 'When: timing and frequency' },
  { key: 'why', label: 'Why: root cause and impact' },
  { key: 'how', label: 'How: current process and problem identification' },
  { key: 'valid', label: 'Problem validation and success criteria' },
]

// gap: what the question finds out. deep: a follow-up, worth asking when the
// request already touches that subject. cue: words in the request that make it
// relevant. never: the result of discovery, not a question to put to people.
const Q = (n, section, text, gap, o = {}) => ({ n, id: `D${n}`, section, text, gap, deep: !!o.deep, cue: o.cue ?? null, never: !!o.never })

export const DISCOVERY_BANK = [
  Q(1, 'area', 'What is the broader problem area or business challenge?', 'area'),
  Q(2, 'area', 'What business function, process, or operation is affected?', 'where', { cue: /\b(process|operations?|function|workflow)\b/ }),
  Q(3, 'area', 'What prompted the identification of this problem?', 'area', { cue: /\b(recently|lately|started|noticed|since)\b/ }),
  Q(4, 'area', 'What are the current challenges within this problem area?', 'area'),
  Q(5, 'area', 'What specific problem should we focus on?', 'area'),
  Q(6, 'area', 'What business objectives are associated with solving this problem?', 'goal', { cue: /\b(business|growth|revenue|objectives?|strategy)\b/ }),
  Q(7, 'area', 'What research or supporting information is available?', 'evidence', { cue: /\b(data|reports?|surveys?|interviews?|studies|study)\b/ }),
  Q(8, 'area', 'What would a successful outcome look like?', 'goal'),

  Q(9, 'what', 'What exactly is the problem?', 'what'),
  Q(10, 'what', 'What is happening that should not be happening?', 'what', { cue: /\b(errors?|mistakes?|late|delays?|missed|wrong|duplicate|breaks?|fails?|failing)\b/ }),
  Q(11, 'what', 'What is not happening that should be happening?', 'what', { cue: /\b(no |not |never|missing|lack|without|can't|cannot|unable)\b/ }),
  Q(12, 'what', 'What is the difference between the current state and the desired state?', 'goal', { deep: true }),
  Q(13, 'what', 'What evidence demonstrates that the problem exists?', 'evidence'),
  Q(14, 'what', 'What are the observable symptoms?', 'what', { deep: true, cue: /\b(complain|complaints?|tickets?|symptoms?|signs?)\b/ }),
  Q(15, 'what', 'What is the initial problem statement?', 'what', { never: true }),

  Q(16, 'who', 'Who is experiencing the problem?', 'who'),
  Q(17, 'who', 'Who is directly affected?', 'who'),
  Q(18, 'who', 'Who is indirectly affected?', 'who', { deep: true }),
  Q(19, 'who', 'Who owns the affected business process?', 'who', { deep: true, cue: /\b(process|approval|sign.?off|manager|owner)\b/ }),
  Q(20, 'who', 'Who is responsible for addressing the problem?', 'who', { deep: true }),
  Q(21, 'who', 'Who are the key stakeholders?', 'who', { deep: true, cue: /\b(client|company|organi[sz]ation|business|board|leadership)\b/ }),
  Q(22, 'who', 'Who can provide additional information or expertise?', 'evidence', { deep: true }),
  Q(23, 'who', 'Who benefits if the problem is resolved?', 'who', { deep: true }),

  Q(24, 'where', 'Where does the problem occur?', 'where'),
  Q(25, 'where', 'Where in the business process does it become apparent?', 'where', { deep: true, cue: /\b(process|step|stage|handoff|hand.off|workflow)\b/ }),
  Q(26, 'where', 'Which departments, systems, or locations are affected?', 'where', { cue: /\b(departments?|systems?|software|erp|crm|sites?|branch(es)?|locations?|warehouses?|plants?)\b/ }),
  Q(27, 'where', 'Does the problem occur across the organization or within a specific area?', 'where', { deep: true }),
  Q(28, 'where', 'Where can the problem be observed or measured?', 'evidence', { deep: true }),
  Q(29, 'where', 'Are there environmental or operational conditions contributing to the problem?', 'why', { deep: true, cue: /\b(conditions?|shifts?|weather|peak|volume|staffing|seasonal)\b/ }),

  Q(30, 'when', 'When was the problem first identified?', 'when'),
  Q(31, 'when', 'When does the problem typically occur?', 'when'),
  Q(32, 'when', 'How frequently does it happen?', 'when', { cue: /\b(often|sometimes|always|occasionally|regularly|keeps?)\b/ }),
  Q(33, 'when', 'Does it occur during specific activities or events?', 'when', { deep: true }),
  Q(34, 'when', 'Has the problem changed over time?', 'when', { deep: true, cue: /\b(getting worse|worse|growing|increas|more and more|lately|recently)\b/ }),
  Q(35, 'when', 'Are there particular conditions that trigger the problem?', 'when', { deep: true }),
  Q(36, 'when', 'When does the problem have the greatest impact?', 'impact', { deep: true, cue: /\b(peak|busy|rush|deadline|month.end|season)\b/ }),

  Q(37, 'why', 'Why is this considered a problem?', 'impact'),
  Q(38, 'why', 'Why does the problem occur?', 'why'),
  Q(39, 'why', 'What factors contribute to the problem?', 'why', { deep: true }),
  Q(40, 'why', 'What underlying causes have been identified?', 'why', { deep: true }),
  Q(41, 'why', 'Why have existing processes or approaches failed to address it?', 'how', { deep: true, cue: /\b(tried|attempt|despite|still|already)\b/ }),
  Q(42, 'why', 'What is the business impact?', 'impact', { cue: /\b(cost|revenue|money|margin|profit|budget|fines?|penalt)/ }),
  Q(43, 'why', 'What is the impact on customers or employees?', 'impact', { cue: /\b(customers?|clients?|patients?|staff|employees?|team|members?|morale|churn)\b/ }),
  Q(44, 'why', 'What happens if the problem remains unresolved?', 'impact'),

  Q(45, 'how', 'How was the problem identified?', 'evidence'),
  Q(46, 'how', 'How does the current process work?', 'how'),
  Q(47, 'how', 'How do users currently manage the problem?', 'how', { cue: /\b(workarounds?|manual|manually|by hand|spreadsheets?|excel|paper|whatsapp|email|phone)\b/ }),
  Q(48, 'how', 'How does the problem affect daily operations?', 'impact', { deep: true, cue: /\b(daily|day.to.day|every day|operations?)\b/ }),
  Q(49, 'how', 'How is the problem currently measured?', 'evidence', { cue: /\b(measure|metrics?|kpis?|track|tracking|report)\b/ }),
  Q(50, 'how', 'How have teams attempted to address it?', 'how', { deep: true, cue: /\b(tried|attempt|fix|fixed|solutions?|tools?)\b/ }),
  Q(51, 'how', 'How effective were previous attempts?', 'how', { deep: true, cue: /\b(tried|attempt|didn't work|did not work|failed)\b/ }),
  Q(52, 'how', 'How does the problem affect other processes or systems?', 'impact', { deep: true, cue: /\b(systems?|downstream|knock.on|other teams?|integrat)\b/ }),

  Q(53, 'valid', 'What evidence supports the problem statement?', 'evidence', { deep: true }),
  Q(54, 'valid', 'What assumptions still need validation?', 'evidence', { deep: true }),
  Q(55, 'valid', 'What research is needed to understand the problem better?', 'evidence', { deep: true }),
  Q(56, 'valid', 'What metrics establish the current baseline?', 'evidence', { cue: /\b(metrics?|baseline|measure|kpis?|numbers?)\b/ }),
  Q(57, 'valid', 'What measurable improvements would indicate success?', 'goal', { deep: true, cue: /\b(reduce|increase|improve|faster|fewer|more|cut)\b/ }),
  Q(58, 'valid', 'What constraints must be considered?', 'constraints', { cue: /\b(budget|regulat|complian|legal|gdpr|deadline|constraints?|limited|only)\b/ }),
  Q(59, 'valid', "What criteria should determine the problem's priority?", 'goal', { deep: true, cue: /\b(priorit|urgent|important|first)\b/ }),
  Q(60, 'valid', 'What is the final validated problem statement?', 'what', { never: true }),
]

const SIGNALS = {
  who: /\b(customers?|users?|clients?|staff|employees?|team|teams|managers?|owners?|patients?|students?|drivers?|technicians?|nurses?|doctors?|members?|parents?|teachers?|engineers?|operators?|planners?|schedulers?|buyers?|sellers?|founders?|consultants?|riders?|guests?|tenants?|volunteers?|people|workers?)\b/,
  where: /\b(departments?|warehouses?|sites?|plants?|factor(y|ies)|stores?|shops?|branch(es)?|offices?|clinics?|hospitals?|online|website|app|systems?|erp|crm|locations?|regions?|floor|depot|kitchen|in the field|production|shop floor|lines?|machines?|fleet|counter|reception|checkout)\b/,
  when: /\b(daily|weekly|monthly|every|each (day|week|month|time)|during|peak|mornings?|evenings?|nights?|weekends?|seasons?|seasonal|often|always|times? a|per (day|week|month)|since|deadlines?|month.end|rush)\b/,
  impact: /\b(costs?|costing|lose|loses|losing|lost|revenue|money|churn|complain|complaints?|frustrat|waste|wasted|risk|fines?|penalt|impact|hurts?|overtime|refunds?)\b/,
  how: /\b(currently|today|right now|spreadsheets?|excel|manual|manually|by hand|phone|calls?|emails?|whatsapp|paper|workarounds?|process|tried|using|use)\b/,
  evidence: /(\d|%|\bsurveys?\b|\binterviews?\b|\bdata\b|\breports?\b|\btickets?\b|\breviews?\b)/,
  goal: /\b(goal|want to|aim|target|reduce|increase|improve|success|so that|in order to|objective)\b/,
  constraints: /\b(budget|regulat|complian|legal|gdpr|constraints?|limited to|no new hires|only in)\b/,
}

const words = (t) => String(t ?? '').trim().split(/\s+/).filter(Boolean)

/** The request plus what the framing (stage1) says, as one lower-case text. */
function readable(text, framing) {
  const f = framing && typeof framing === 'object' ? framing : {}
  const who = f.who && typeof f.who === 'object' ? f.who.primary : f.who
  const parts = [text, f.what, who, f.when, f.where, f.whyHow?.rootCause ?? f.rootCause]
  return parts.filter((p) => typeof p === 'string' && p.trim()).join('. ').toLowerCase()
}

/**
 * What the request already says. `vague`: too short or too broad to say what
 * the specific problem is, so the problem-area questions come first.
 */
export function readRequest(text, framing = null) {
  const t = readable(text, framing)
  const known = Object.fromEntries(Object.entries(SIGNALS).map(([k, re]) => [k, re.test(t)]))
  const n = words(t).length
  known.what = n >= 12
  known.why = /\bbecause\b|\bdue to\b|\bcaused by\b/.test(t)
  known.area = n >= 8
  const vague = n < 12 || Object.values(known).filter(Boolean).length <= 2
  return { text: t, known, vague }
}

function score(q, r) {
  if (q.never) return -Infinity
  const has = !!r.known[q.gap]
  let s = 0
  if (!has) s += q.deep ? 0 : 3        // fills a gap
  else s += q.deep ? 2 : -3            // already said: only a deeper follow-up is worth asking
  if (q.cue && q.cue.test(r.text)) s += 2
  // A vague request first needs its focus and what success means; a clear one, none of the area questions.
  if (q.section === 'area') s += r.vague ? (q.gap === 'area' || q.gap === 'goal' ? 3 : 0) : -2
  return s
}

/**
 * The questions worth asking for this request: at most `max` (8), at most
 * `perSection` (2) from one section and `perGap` (2) about one subject, none of `exclude` (bank ids or the
 * question text), in the bank's order. Never all 60.
 */
export function curateDiscovery(text, { framing = null, max = 8, perSection = 2, perGap = 2, exclude = [] } = {}) {
  const r = readRequest(text, framing)
  const skip = new Set(exclude.map((x) => String(x).trim().toLowerCase()))
  const ranked = DISCOVERY_BANK
    .filter((q) => !skip.has(q.id.toLowerCase()) && !skip.has(q.text.toLowerCase()))
    .map((q) => ({ q, s: score(q, r) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.q.n - b.q.n)
  // Spread over the sections and over what they find out, so no one subject
  // fills the list: first the best question of each section, then the rest
  // by relevance.
  const per = {}
  const gaps = {}
  const out = []
  const take = (q, cap) => {
    if (out.length >= max || out.includes(q)) return
    if ((per[q.section] ?? 0) >= cap || (gaps[q.gap] ?? 0) >= perGap) return
    per[q.section] = (per[q.section] ?? 0) + 1
    gaps[q.gap] = (gaps[q.gap] ?? 0) + 1
    out.push(q)
  }
  for (const { q } of ranked) take(q, 1)
  for (const { q } of ranked) take(q, perSection)
  return out.sort((a, b) => a.n - b.n)
}

/**
 * The groups .0's questions before a plan cover, one question each (user,
 * 2026-12-18: "from each of the who, what, when, where, why/how questions").
 */
export const COVER_GROUPS = [
  { key: 'what', sections: ['what'] },
  { key: 'who', sections: ['who'] },
  { key: 'when', sections: ['when'] },
  { key: 'where', sections: ['where'] },
  { key: 'why-how', sections: ['why', 'how'] },
]

/**
 * One question from each group in COVER_GROUPS, the one that fits this request
 * best: what it leaves open first; where it already answers a group, that
 * group's follow-up (who else is affected, why it happens) instead of asking it
 * again. `exclude`: bank ids or question text already asked or covered.
 */
export function coverDiscovery(text, { framing = null, exclude = [] } = {}) {
  const r = readRequest(text, framing)
  const skip = new Set(exclude.map((x) => String(x).trim().toLowerCase()))
  const out = []
  for (const g of COVER_GROUPS) {
    const best = DISCOVERY_BANK
      .filter((q) => g.sections.includes(q.section) && !skip.has(q.id.toLowerCase()) && !skip.has(q.text.toLowerCase()))
      .map((q) => ({ q, s: score(q, r) }))
      .filter((x) => x.s > -Infinity)
      .sort((a, b) => b.s - a.s || a.q.n - b.q.n)[0]
    if (best) out.push({ ...best.q, group: g.key })
  }
  return out
}

/** A one-line label: "Who: people and stakeholders". */
export const sectionLabel = (key) => DISCOVERY_SECTIONS.find((s) => s.key === key)?.label ?? key

/** The curated questions as a block for a prompt: the bank .0 draws from, grouped by section. */
export function bankBlock(picked) {
  const lines = []
  let last = null
  for (const q of picked) {
    if (q.section !== last) { lines.push(`${sectionLabel(q.section)}:`); last = q.section }
    lines.push(`- ${q.text}`)
  }
  return lines.join('\n')
}
