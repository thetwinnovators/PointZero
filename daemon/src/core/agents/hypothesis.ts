// daemon/src/core/agents/hypothesis.ts
//
// Turning evidence into a claim that could be wrong.
//
// ── What was wrong before ────────────────────────────────────────────────────
//
// Venture Flow's "hypothesis" was a prefix glued to the first sentence of the
// first evidence record:
//
//   "There is an addressable problem here: <someone else's sentence>"
//
// Live, that produced: "There is an addressable problem here: Suggested
// Searches • Climate Change • Artemis • Expedition 64 • Mars perseverance…"
//
// The navigation menu is fixed elsewhere. The deeper fault survived that fix:
// even with a perfectly extracted sentence, restating it is not a hypothesis.
// Nothing about "there is an addressable problem here" can be observed to be
// false, so the experiment designed from it cannot test anything, and the
// critic reviewing it has nothing to review.
//
// ── What a hypothesis needs ──────────────────────────────────────────────────
//
// Three slots, and it is not one without all three:
//
//   subject       who has the problem — a group you could go and ask
//   claim         what is true of them, stated so it could be untrue
//   falsifiedIf   the observation that would kill it
//
// ── Why the gaps are the point ───────────────────────────────────────────────
//
// When a slot cannot be filled from the evidence, this says so and marks the
// hypothesis untestable. That is the whole improvement. The old version always
// returned something, which meant "the evidence supports a specific claim about
// a specific group" and "we read four articles about a topic" produced
// identical-looking output. Most research lands in the second case, and a
// system that cannot say so will keep manufacturing confident nonsense from it.

/**
 * Groups that can have a problem. A hypothesis about "the market" or "AI" is
 * not testable, because there is nobody to go and ask.
 *
 * The list is the ceiling on what this can ever find: an actor missing here is
 * invisible however clearly the evidence names it. "providers" was missing, and
 * it is the central actor of a service marketplace — evidence reading
 * "independent providers struggle to hold on to clients who book once" yielded
 * no subject at all. Worth re-reading whenever a domain is added.
 */
const ACTORS = [
  'teams', 'team', 'businesses', 'business', 'startups', 'startup',
  'founders', 'founder', 'developers', 'engineers', 'designers',
  'marketers', 'customers', 'users', 'companies', 'company',
  'vendors', 'freelancers', 'agencies', 'enterprises', 'consultants',
  'operators', 'owners', 'managers', 'buyers', 'clients', 'merchants',
  'creators', 'researchers', 'students', 'employers', 'employees',
  // Service businesses and the people who run them — the actors a booking or
  // scheduling marketplace is actually about.
  'providers', 'provider', 'practitioners', 'practitioner',
  'contractors', 'contractor', 'suppliers', 'supplier',
  'sellers', 'seller', 'retailers', 'retailer',
  'hosts', 'host', 'tutors', 'tutor', 'therapists', 'therapist',
  'coaches', 'coach', 'stylists', 'stylist', 'salons', 'salon',
  'shops', 'shop', 'artists', 'artist', 'technicians', 'technician',
  'patients', 'patient', 'members', 'member', 'subscribers', 'subscriber',
]

/** Qualifiers that narrow an actor into a group you could actually sample.
 *  "Small teams" is findable; "teams" is everyone. */
const QUALIFIERS = [
  'small', 'solo', 'independent', 'early-stage', 'early stage', 'new',
  'growing', 'large', 'enterprise', 'mid-size', 'midsize', 'individual',
  'first-time', 'non-technical', 'technical', 'remote', 'local',
]

/** Phrases that mark a stated difficulty rather than a description. */
// Each frame receives the trimmed remainder, so it supplies its own separating
// space. Without it the first live output read "cannot affordcompliance
// tooling" — the capture begins with a space and trimming removed it.
const PAIN_PATTERNS: Array<{ re: RegExp; frame: (m: string) => string }> = [
  { re: /\b(?:can(?:no|')t afford|cannot afford)\b([^.;]{0,70})/i, frame: (m) => `cannot afford ${m}` },
  { re: /\b(?:struggle[sd]? (?:to|with))\b([^.;]{0,70})/i,          frame: (m) => `struggle to ${m}` },
  { re: /\b(?:lack(?:s|ed)?)\b([^.;]{0,70})/i,                      frame: (m) => `lack ${m}` },
  { re: /\b(?:too expensive|costs? too much)\b([^.;]{0,70})/i,      frame: (m) => `find it too expensive ${m}` },
  { re: /\b(?:no time (?:for|to))\b([^.;]{0,70})/i,                 frame: (m) => `have no time for ${m}` },
  { re: /\b(?:(?:is|are) (?:hard|difficult) to)\b([^.;]{0,70})/i,   frame: (m) => `find it hard to ${m}` },
  { re: /\b(?:spend too (?:much|long))\b([^.;]{0,70})/i,            frame: (m) => `spend too much ${m}` },
  { re: /\b(?:manually|by hand)\b([^.;]{0,70})/i,                   frame: (m) => `still do it manually ${m}` },
  { re: /\b(?:fail(?:s|ed)? to)\b([^.;]{0,70})/i,                   frame: (m) => `fail to ${m}` },
  { re: /\b(?:give up on|abandon(?:s|ed)?)\b([^.;]{0,70})/i,        frame: (m) => `give up on ${m}` },

  // ── Written to the reader, not about them ─────────────────────────────────
  //
  // The patterns above expect an article to describe a group in the third
  // person: "providers struggle to…". Practical business writing does not. It
  // addresses the reader — "you are already losing clients", "your clients
  // cannot book you easily", "people who visited once never come back" — and a
  // real, on-subject article about salons losing clients matched none of the
  // ten patterns above. That blind spot covers most of the useful web.
  //
  // These are last so a third-person statement still wins when one exists: it
  // names the group as well as the difficulty, which is strictly more.
  { re: /\b(?:can(?:no|')?t)\s+([a-z][^.;]{4,60})/i,                frame: (m) => `cannot ${m}` },
  { re: /\b(?:never (?:come|came|comes) back|do(?:es)? not (?:come back|return))\b([^.;]{0,60})/i,
    frame: (m) => `do not come back ${m}` },
  { re: /\b(?:los(?:e|es|ing))\s+([a-z][^.;]{4,60})/i,              frame: (m) => `are losing ${m}` },
  { re: /\b(?:waiting (?:for|on)|back and forth)\b([^.;]{0,60})/i,  frame: (m) => `are left waiting ${m}` },
]

export interface Hypothesis {
  /** Who. Empty when the evidence never names a group. */
  subject: string
  /** What is true of them, stated so it could be untrue. */
  claim: string
  /** The one-line statement, for display. */
  statement: string
  /** The observation that would show it is wrong. */
  falsifiedIf: string
  /** Whether all three slots were actually filled from evidence. */
  testable: boolean
  /** What the evidence does not establish. Populated when `testable` is false,
   *  and worth reading when it is true. */
  gaps: string[]
  /** Evidence records the subject and claim were drawn from. */
  drawnFrom: string[]
}

const clean = (s: string) => String(s ?? '').replace(/\s+/g, ' ').trim()

/**
 * The group the evidence keeps talking about.
 *
 * Requires the same actor in at least two records. One article can describe
 * anyone; a subject that appears once is that article's framing, not a finding,
 * and building a hypothesis on it would be quoting a single source as though
 * it were a pattern.
 */
export function findSubject(claims: string[]): { subject: string; sources: number } {
  const counts = new Map<string, Set<number>>()

  claims.forEach((raw, i) => {
    const text = clean(raw).toLowerCase()
    for (const actor of ACTORS) {
      // Match the actor, optionally preceded by a qualifier that narrows it.
      const re = new RegExp(`\\b(?:(${QUALIFIERS.join('|')})\\s+)?(${actor})\\b`, 'g')
      let m: RegExpExecArray | null
      while ((m = re.exec(text)) !== null) {
        const phrase = clean(`${m[1] ?? ''} ${m[2]}`)
        if (!counts.has(phrase)) counts.set(phrase, new Set())
        counts.get(phrase)!.add(i)
      }
    }
  })

  // Prefer a qualified group over a bare one at the same support: "small teams"
  // is a group you could sample, "teams" is everyone.
  const ranked = [...counts.entries()]
    .map(([phrase, sources]) => ({ phrase, sources: sources.size, qualified: phrase.includes(' ') }))
    .filter((x) => x.sources >= 2)
    .sort((a, b) =>
      b.sources - a.sources
      || Number(b.qualified) - Number(a.qualified)
      || b.phrase.length - a.phrase.length)

  return ranked[0]
    ? { subject: ranked[0].phrase, sources: ranked[0].sources }
    : { subject: '', sources: 0 }
}

/**
 * Whether a captured phrase is prose or something else wearing its shape.
 *
 * The patterns capture a run of characters after a trigger word, and on a page
 * with no full stop nearby that run keeps going into whatever came next. A live
 * run produced "Clients are losing Clients Zenoti gives you tools for automated
 * campaigns, email" — a vendor's feature list, captured because it followed the
 * word "losing" and read as a sentence to a regular expression.
 *
 * The signal is a capital letter mid-clause, not the proportion of them: two
 * capitals in ten words is a fifth of the phrase and reads as unremarkable to a
 * ratio test, while "Clients Zenoti" in the middle of a sentence is decisive.
 * Ordinary prose capitalises its first word and nothing else; a product name
 * sitting inside a clause means the clause came from a page selling something.
 */
function looksLikeCopy(phrase: string): boolean {
  const words = phrase.split(/\s+/).filter(Boolean)
  if (words.length < 3) return true
  // A capture that rambles has run past the end of its sentence.
  if (words.length > 12) return true
  // Position 0 is the frame's own word, supplied by this file.
  const body = words.slice(1)
  const capitalised = body.filter((w) => /^[A-Z]/.test(w)).length
  return capitalised >= 2
}

/** The difficulty the evidence states, if it states one. */
export function findPain(claims: string[]): { claim: string; sourceIndex: number } {
  for (let i = 0; i < claims.length; i++) {
    const text = clean(claims[i] ?? '')
    for (const { re, frame } of PAIN_PATTERNS) {
      const m = text.match(re)
      if (m) {
        const phrase = clean(frame(clean(m[1] ?? '')))
        // A pain phrase with nothing after it says a difficulty exists without
        // saying what about — untestable, so not worth returning.
        if (phrase.split(' ').length < 3) continue
        // ...and one that is really product copy says nothing at all, however
        // well it reads.
        if (looksLikeCopy(phrase)) continue
        return { claim: phrase, sourceIndex: i }
      }
    }
  }
  return { claim: '', sourceIndex: -1 }
}

/**
 * Build a hypothesis, or say why one cannot be built.
 *
 * Never returns a confident-sounding sentence it cannot support. When the
 * subject or the claim is missing, `testable` is false and `gaps` names what
 * the evidence failed to establish — and downstream, an untestable hypothesis
 * is not allowed to carry a "pursue" verdict.
 */
export function buildHypothesis(
  evidence: Array<{ id: string; claim: string; excerpt?: string }>,
  objective: string,
): Hypothesis {
  // Read the passage, not just the headline sentence.
  //
  // This used to search `claim` alone — the first sentence of each article.
  // An article's opening line is a hook, not a problem statement, so the
  // search almost never found a group or a difficulty and every run ended at
  // "the evidence never names a group who has this problem". Measured over
  // real articles: claims alone yielded a subject in 0 of 3 and a pain in 0 of
  // 3; claim plus the stored passage yielded both in 2 of 3. The evidence had
  // been saying who and what all along, one paragraph further down.
  const texts = evidence.map((e) => clean(`${e.claim ?? ''} ${e.excerpt ?? ''}`))
  const { subject, sources } = findSubject(texts)
  const { claim, sourceIndex } = findPain(texts)

  const gaps: string[] = []
  if (!subject) {
    gaps.push('The evidence never names a group who has this problem, so there is nobody to test the claim against.')
  }
  if (!claim) {
    gaps.push('The evidence describes a subject but does not state a difficulty anyone actually has.')
  }
  if (subject && sources < 3) {
    // Not disqualifying, but it changes what the hypothesis is worth.
    gaps.push(`"${subject}" appears in only ${sources} source(s) — thin ground for a claim about a whole group.`)
  }

  const testable = Boolean(subject && claim)

  if (!testable) {
    const topic = clean(objective).slice(0, 80)
    return {
      subject,
      claim,
      // Deliberately not phrased as a finding. It reports the state of the
      // evidence, which is the honest thing to have after reading four
      // articles that did not add up to a claim.
      statement: `No testable hypothesis yet for "${topic}" — ${gaps[0]}`,
      falsifiedIf: '',
      testable: false,
      gaps,
      drawnFrom: evidence.map((e) => e.id),
    }
  }

  const statement = `${subject} ${claim}`
  return {
    subject,
    claim,
    statement: statement.charAt(0).toUpperCase() + statement.slice(1),
    // Stated as an observation rather than a negation, so it names something
    // you could actually go and look for.
    falsifiedIf: `A representative sample of ${subject} is found not to ${claim.replace(/^(?:cannot|can't)\b/, 'be unable to')} — for example, most already have a working answer they are content with.`,
    testable: true,
    gaps,
    drawnFrom: [
      ...(sourceIndex >= 0 && evidence[sourceIndex] ? [evidence[sourceIndex]!.id] : []),
      ...evidence.map((e) => e.id),
    ].filter((v, i, a) => a.indexOf(v) === i),
  }
}
