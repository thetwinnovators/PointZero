// The capabilities, tested on their judgement rather than their plumbing.
//
// What is worth asserting here is where each one REFUSES: research reporting a
// dead search as a dead search rather than an empty web, venture declining to
// invent a hypothesis, the critic failing a conclusion that rests on one voice,
// the lab refusing an experiment that cannot fail. Those are the behaviours
// that would silently degrade into an agreeable system that always returns
// something.

import { describe, it, expect } from 'vitest'
import {
  createFlowResearchAgent, stanceOf, reliabilityOf, claimFrom, subjectOf, looksLikeNavigation,
  searchQueryFor, subjectFor,
} from '../flowResearchAgent.js'
import { createVentureFlowAgent, assess, frameProblem } from '../ventureFlowAgent.js'
import {
  createFlowCriticAgent, runChecks, recommendationFrom, MIN_SOURCES, OVERCONFIDENCE_CEILING,
} from '../flowCriticAgent.js'
import { createFlowLabAgent, draftExperiment, domainOf } from '../flowLabAgent.js'
import { experimentIsWellFormed, type AgentContext, type FlowEvidence } from '../../contracts/index.js'
import type { AgentDeps } from '../deps.js'

const ctx = (over: Partial<AgentContext> = {}): AgentContext => ({
  task: {
    id: 'task_1', title: 'T', type: 'research_question', objective: 'gather evidence about moats',
    requestedBy: 'user', status: 'running', priority: 'medium',
    childTaskIds: [], goalIds: [], relatedEntityIds: [], inputs: {},
    requiredPermissions: [], dependencies: [], attempts: 1,
    createdAt: '', updatedAt: '',
  },
  taskObjective: 'gather evidence about moats',
  goals: [], relevantMemoryIds: [], relevantGraphEntityIds: [], relevantEvidenceIds: [],
  evidence: [], priorOutputs: {}, permissions: [], tools: [], constraints: [],
  ...over,
})

const evidence = (over: Partial<FlowEvidence> = {}): FlowEvidence => ({
  id: `evd_${Math.random().toString(36).slice(2, 8)}`,
  claim: 'Small teams cannot afford compliance tooling, and most give up entirely.',
  stance: 'supports', kind: 'web_source',
  sourceRef: 'https://example.com/a', reliability: 0.6,
  relatedEntityIds: [], goalIds: [], createdAt: '', ...over,
})

const article = (over: Record<string, any> = {}) => ({
  url: 'https://example.com/a', title: 'A finding', text: 'Some body text. '.repeat(60),
  markdown: '', wordCount: 800, ...over,
})

// ── Flow Research ────────────────────────────────────────────────────────────

describe('Flow Research', () => {
  const deps = (over: Partial<AgentDeps> = {}): AgentDeps => ({
    search: async () => ({
      results: [{ title: 'A finding', url: 'https://a.com/x', content: 'A summary long enough to be a candidate for reading.', engine: 'duckduckgo' }],
      unresponsive: [], allEnginesFailed: false,
    }),
    readArticle: async (url) => article({ url }),
    isAllowedSource: () => ({ ok: true }),
    judgeArticle: () => ({ keep: true }),
    ...over,
  })

  it('turns sources into evidence with provenance', async () => {
    const r = await createFlowResearchAgent(deps()).execute(ctx())
    expect(r.status).toBe('completed')
    expect(r.evidenceCandidates).toHaveLength(1)
    expect(r.evidenceCandidates![0]!.sourceRef).toBe('https://a.com/x')
    expect(r.evidenceCandidates![0]!.reliability).toBeGreaterThan(0)
  })

  // The failure this system has actually hit: SearXNG answering 200 with every
  // engine blocked. Reporting that as "nothing found" is the whole bug.
  it('reports a dead search as broken, never as an empty web', async () => {
    const r = await createFlowResearchAgent(deps({
      search: async () => ({ results: [], unresponsive: [{ engine: 'duckduckgo', reason: 'CAPTCHA' }], allEnginesFailed: true }),
    })).execute(ctx())
    expect(r.status).toBe('blocked')
    expect(r.summary).toMatch(/not working/i)
    expect(r.summary).not.toMatch(/nothing found|no results/i)
  })

  it('distinguishes "we looked and kept nothing" from a dead search', async () => {
    const r = await createFlowResearchAgent(deps({
      judgeArticle: () => ({ keep: false, reason: 'off subject' }),
    })).execute(ctx())
    expect(r.status).toBe('blocked')
    expect(r.summary).toMatch(/Nothing cleared the bar/)
    expect(r.summary).toMatch(/rejected/)
  })

  it('blocks rather than fails when no search is configured', async () => {
    const r = await createFlowResearchAgent({}).execute(ctx())
    expect(r.status).toBe('blocked')
    expect(r.nextRecommendedAction).toMatch(/SEARXNG_URL/)
  })

  // ── Which blocks are worth retrying ────────────────────────────────────────
  //
  // `selfClearing` is the only thing the driver consults before deciding to run
  // a blocked task again, so getting it wrong is not a labelling mistake — it
  // is the difference between waiting out a CAPTCHA and asking a working search
  // the same unanswerable question until something stops you.
  //
  // The live case: "how many emails did I receive from higgsfield?" ran seven
  // times. Every run fetched sources and rejected all of them, and every run
  // declared itself self-clearing on the reasoning that the web might answer
  // differently later. The engine was healthy throughout. What could not be
  // fixed by waiting was the query.
  describe('whether waiting could fix it', () => {
    const shortfallOf = async (over: Partial<AgentDeps>) =>
      (await createFlowResearchAgent(deps(over)).execute(ctx())).shortfall

    it('says a refused engine will clear, because it will', async () => {
      const s = await shortfallOf({
        search: async () => ({
          results: [], unresponsive: [{ engine: 'duckduckgo', reason: 'CAPTCHA' }], allEnginesFailed: true,
        }),
      })
      expect(s?.selfClearing).toBe(true)
    })

    it('says a search that threw will clear', async () => {
      const s = await shortfallOf({ search: async () => { throw new Error('ECONNREFUSED') } })
      expect(s?.selfClearing).toBe(true)
    })

    // The fix. The search WORKED here — engines answered, pages were fetched
    // and read. Only the judgement rejected them, and the judgement is a
    // function of a query that nothing rebuilds between attempts.
    it('says a working search that matched nothing will NOT clear', async () => {
      const s = await shortfallOf({ judgeArticle: () => ({ keep: false, reason: 'off subject' }) })
      expect(s?.selfClearing).toBe(false)
    })

    it('says the same when the allow-list is what rejected everything', async () => {
      const s = await shortfallOf({
        isAllowedSource: () => ({ ok: false, reason: 'profile, not a publication' }),
      })
      expect(s?.selfClearing).toBe(false)
    })

    it('says missing configuration will not clear, because config does not appear', async () => {
      const r = await createFlowResearchAgent({}).execute(ctx())
      expect(r.shortfall?.selfClearing).toBe(false)
    })

    // The distinction stated as one assertion: same agent, same everything but
    // whether the engine answered, opposite verdicts.
    it('separates a broken search from a search that found nothing', async () => {
      const broken = await shortfallOf({
        search: async () => ({
          results: [], unresponsive: [{ engine: 'ddg', reason: 'CAPTCHA' }], allEnginesFailed: true,
        }),
      })
      const fruitless = await shortfallOf({ judgeArticle: () => ({ keep: false, reason: 'off subject' }) })
      expect(broken?.selfClearing).toBe(true)
      expect(fruitless?.selfClearing).toBe(false)
    })

    // Carried on a COMPLETED run, where it feeds the Critic rather than the
    // driver — but a thin result has the same cause as an empty one, and two
    // answers to the same question would be worse than either.
    it('says a thin result will not clear either', async () => {
      const r = await createFlowResearchAgent(deps()).execute(ctx())
      expect(r.status).toBe('completed')
      expect(r.shortfall?.selfClearing).toBe(false)
    })
  })

  it('never fetches a source the allow-list refused', async () => {
    const fetched: string[] = []
    const r = await createFlowResearchAgent(deps({
      isAllowedSource: () => ({ ok: false, reason: 'profile, not a publication' }),
      readArticle: async (url) => { fetched.push(url); return article({ url }) },
    })).execute(ctx())
    expect(fetched).toHaveLength(0)
    expect(r.status).toBe('blocked')
  })

  // An agent that gathers only confirmation is a search engine for a
  // conclusion someone already reached.
  it('flags the absence of disagreement as a risk rather than a success', async () => {
    const r = await createFlowResearchAgent(deps()).execute(ctx())
    expect(r.risks!.join(' ')).toMatch(/only surfaced one side/)
  })

  it('caps confidence well below certainty however unanimous the sources', async () => {
    const r = await createFlowResearchAgent(deps()).execute(ctx())
    expect(r.confidence!).toBeLessThanOrEqual(0.7)
  })

  describe('stance detection', () => {
    it('reads a critical piece as contradicting', () => {
      expect(stanceOf('Why moats are a myth', 'x')).toBe('contradicts')
      expect(stanceOf('The pitfalls of this approach', 'x')).toBe('contradicts')
    })
    it('reads an ordinary piece as supporting', () => {
      expect(stanceOf('How software startups build a moat', 'x')).toBe('supports')
    })
  })

  describe('reliability', () => {
    it('ranks an academic domain above an unknown one', () => {
      expect(reliabilityOf('https://mit.edu/a', 900)).toBeGreaterThan(reliabilityOf('https://blog.xyz/a', 900))
    })
    it('stays inside 0-1 at the extremes', () => {
      expect(reliabilityOf('not a url', 10)).toBeGreaterThanOrEqual(0.1)
      expect(reliabilityOf('https://nih.gov/a', 99999)).toBeLessThanOrEqual(0.95)
    })
  })

  it('takes the first sentence as the claim, not the whole article', () => {
    const claim = claimFrom(article({ text: 'Bootstrapped companies reach profitability sooner. Then a lot more text follows here.' }))
    expect(claim).toBe('Bootstrapped companies reach profitability sooner.')
  })

  // Every string here was produced by a live run and stored as an evidence
  // claim. The first became a hypothesis and then an experiment, and nothing
  // downstream noticed — every other check asks how well SUPPORTED a claim is,
  // and none asked whether it was a sentence.
  describe('navigation chrome is not a claim', () => {
    const NAV = 'Suggested Searches • Climate Change • Artemis • Expedition 64 • Mars perseverance • SpaceX Crew-2 • International Space Station • View All Topics A-Z • Home • Missions'
    const TOC = 'On this page 23 sections • 01 What a useful size should answer • 02 Market size and product opportunity are not the same'

    it('rejects the menu that reached a live experiment', () => {
      expect(looksLikeNavigation(NAV)).toBe(true)
    })

    it('rejects a table of contents', () => {
      expect(looksLikeNavigation(TOC)).toBe(true)
    })

    it('accepts the real claims from the same run', () => {
      expect(looksLikeNavigation('5.2 Researching Potential Business Opportunities Learning Objectives By the end of this section, you will be able to describe the process.')).toBe(false)
      expect(looksLikeNavigation('Small teams cannot afford compliance tooling, and most give up on it entirely.')).toBe(false)
    })

    // Unbounded, both "2024" and "105" contain a zero followed by a digit.
    it('does not mistake ordinary numbers for section labels', () => {
      expect(looksLikeNavigation('In 2024 some 105 companies reported that their compliance spend had risen sharply.')).toBe(false)
    })

    it('rejects anything too short to be a statement', () => {
      expect(looksLikeNavigation('Home About')).toBe(true)
      expect(looksLikeNavigation('')).toBe(true)
    })

    // Falling back to the title would manufacture a claim nobody made.
    it('returns null rather than inventing a claim from the headline', () => {
      expect(claimFrom(article({ title: 'A Confident Headline', text: NAV + ' ' }))).toBeNull()
    })

    it('drops the source rather than storing an unreadable record', async () => {
      const r = await createFlowResearchAgent({
        search: async () => ({
          results: [{ title: 'NASA', url: 'https://science.nasa.gov/x', content: 'A summary long enough to be a candidate for reading.', engine: 'duckduckgo' }],
          unresponsive: [], allEnginesFailed: false,
        }),
        readArticle: async (url) => ({ url, title: 'NASA', text: NAV + ' ', markdown: '', wordCount: 900 }),
        isAllowedSource: () => ({ ok: true }),
        judgeArticle: () => ({ keep: true }),
      }).execute(ctx())
      expect(r.evidenceCandidates ?? []).toHaveLength(0)
      expect(r.status).toBe('blocked')
      expect((r.outputs.rejected as any[])[0].reason).toMatch(/no readable claim/)
    })
  })

  it('reduces an objective to a searchable subject', () => {
    expect(subjectOf('gather evidence about the opportunity space').split(' ').length).toBeLessThanOrEqual(4)
  })

  // The bug this guards produced two real evidence records — a university
  // library guide on spotting fake news, and a 2016 blog post called "Finding
  // the Opportunity Space" — for a task about finding an income opportunity.
  // Both pages existed and both were read correctly. The search had simply
  // been handed the agent's own instructions as the thing to look for.
  describe('searchQueryFor', () => {
    it('searches the subject, not the step instruction', () => {
      const q = searchQueryFor({
        taskObjective: 'find and evaluate a practical AI-related income opportunity',
        title: 'Find a practical AI-related income opportunity',
        goalTitles: ['Increase monthly income'],
        stepObjective: 'Gather evidence about the opportunity space from approved sources',
      })
      expect(q).toMatch(/ai-related/i)
      expect(q).toMatch(/income/i)
      // None of the words that describe the act of researching.
      expect(q).not.toMatch(/gather/i)
      expect(q).not.toMatch(/evidence/i)
      expect(q).not.toMatch(/approved sources/i)
    })

    // Two live tasks are titled "Driver proof" — a placeholder that names no
    // subject at all — while their objective says exactly what is wanted. The
    // objective is tried first for precisely this case.
    it('prefers the objective over a title that is only a placeholder', () => {
      const q = searchQueryFor({
        taskObjective: 'find and evaluate a practical income opportunity',
        title: 'Driver proof',
        stepObjective: 'Gather evidence about the opportunity space from approved sources',
      })
      expect(q).toMatch(/practical income opportunity/i)
      expect(q).not.toMatch(/driver/i)
      expect(q).not.toMatch(/proof/i)
    })

    it('falls back through title and goal before ever using the instruction', () => {
      const q = searchQueryFor({
        title: 'Driver proof',
        goalTitles: ['Increase monthly income'],
        stepObjective: 'Gather evidence about the opportunity space from approved sources',
      })
      // The title alone says too little, so the goal fills it out.
      expect(q).toMatch(/monthly income/i)
      expect(q).not.toMatch(/evidence/i)
    })

    it('keeps "opportunity" when it is part of the subject', () => {
      // The phrase "the opportunity space" is boilerplate; the word on its own
      // is most of what the subject says.
      const q = searchQueryFor({ taskObjective: 'Evaluate an AI-related income opportunity' })
      expect(q).toMatch(/opportunity/i)
    })

    it('never repeats a word, and never runs past ten', () => {
      const q = searchQueryFor({
        taskObjective: 'income income income alpha beta gamma delta epsilon zeta eta theta iota kappa',
      })
      const words = q.split(' ')
      expect(words.length).toBeLessThanOrEqual(10)
      expect(new Set(words.map((w) => w.toLowerCase())).size).toBe(words.length)
    })

    // "find out why…" left a query beginning "out why", because only the
    // first word of the verb phrase was stripped.
    it('strips a multi-word leading verb, not just its first word', () => {
      const q = searchQueryFor({ taskObjective: 'find out why independent providers lose repeat clients' })
      expect(q).not.toMatch(/^out\b/i)
      expect(q).toMatch(/providers/i)
    })

    it('still returns something when every source but the instruction is empty', () => {
      const q = searchQueryFor({ stepObjective: 'Gather evidence about pricing models' })
      expect(q.length).toBeGreaterThan(0)
      expect(q).toMatch(/pricing models/i)
    })
  })

  // The query and the relevance subject are different strings on purpose. A
  // modifier narrows a search usefully and wrecks a lexical relevance test:
  // judging against the whole of "practical AI-related income opportunity"
  // admitted an AI accounting *course*, matched on "practical" and "AI", while
  // rejecting nothing that mattered. Evidence feeds hypotheses, so a page let
  // in wrongly costs more than one missed.
  describe('subjectFor', () => {
    it('drops the describing words and keeps the naming ones', () => {
      expect(subjectFor('practical AI-related income opportunity')).toBe('AI-related income opportunity')
    })

    // The regression. Taking the last three words suits a noun phrase and
    // collapses on a sentence: this objective ended up judged against "book
    // once never", so every fetched page was rejected as a different subject
    // and the task blocked before a hypothesis could be attempted.
    it('names the subject of a sentence, not its tail', () => {
      const s = subjectFor('why independent providers lose clients who book once never return')
      expect(s).toMatch(/providers/i)
      expect(s).not.toMatch(/never|once/i)
    })

    it('leaves a phrase that is already just a subject alone', () => {
      expect(subjectFor('income opportunity')).toBe('income opportunity')
    })

    it('is never the whole query once the query is long', () => {
      const q = 'reliable no-code workflow automation tooling for solo founders'
      expect(subjectFor(q)).not.toBe(q)
      expect(subjectFor(q).split(' ').length).toBeLessThanOrEqual(3)
    })

    it('never returns nothing, which would switch the relevance check off', () => {
      expect(subjectFor('best top new').length).toBeGreaterThan(0)
      expect(subjectFor('')).toBe('')
    })
  })
})

// ── Venture Flow ─────────────────────────────────────────────────────────────

describe('Venture Flow', () => {
  it('refuses to form a hypothesis with no evidence', async () => {
    const r = await createVentureFlowAgent({}).execute(ctx())
    expect(r.status).toBe('blocked')
    expect(r.summary).toMatch(/No evidence/)
  })

  // This used to assert the hypothesis contained "addressable problem", which
  // was a prefix glued to someone else's sentence. Nothing about it could be
  // observed to be false, so the experiment built from it tested nothing.
  it('forms a hypothesis that names who has the problem', async () => {
    const r = await createVentureFlowAgent({}).execute(ctx({
      evidence: [evidence(), evidence({ sourceRef: 'https://b.com/y' }), evidence({ sourceRef: 'https://c.com/z' })],
    }))
    expect(r.status).toBe('completed')
    expect(r.outputs.verdict).toBe('pursue')
    expect(String(r.outputs.hypothesis)).toMatch(/^Small teams cannot afford compliance tooling/)
    expect((r.outputs.hypothesisDetail as any).testable).toBe(true)
    expect((r.outputs.hypothesisDetail as any).falsifiedIf).toBeTruthy()
  })

  describe('assess', () => {
    // §22.3: recommend monitor or do_not_pursue when evidence is weak.
    it('holds a thin case at monitor rather than pursuing it', () => {
      expect(assess([evidence()]).verdict).toBe('monitor')
    })

    it('drops to do_not_pursue when the weight is against it', () => {
      const a = assess([
        evidence({ stance: 'contradicts', reliability: 0.9 }),
        evidence({ stance: 'contradicts', reliability: 0.8 }),
        evidence({ stance: 'supports', reliability: 0.2 }),
      ])
      expect(a.verdict).toBe('do_not_pursue')
    })

    // This fixture lands exactly on CONTRA_SHARE_FOR_MONITOR, which is the
    // case binary floating point gets wrong: 0.6/1.5 is 0.39999999999999997.
    it('drops to monitor on substantial disagreement, including exactly at the line', () => {
      const a = assess([
        evidence({ stance: 'supports', reliability: 0.6 }),
        evidence({ stance: 'contradicts', reliability: 0.6 }),
        evidence({ stance: 'supports', reliability: 0.3 }),
      ])
      expect(a.verdict).toBe('monitor')
    })

    // Weighted, not counted: three weak posts must not outvote one strong one.
    it('weighs by reliability rather than counting heads', () => {
      const byCount = assess([
        evidence({ stance: 'contradicts', reliability: 0.95 }),
        evidence({ stance: 'supports', reliability: 0.15 }),
        evidence({ stance: 'supports', reliability: 0.15 }),
        evidence({ stance: 'supports', reliability: 0.15 }),
      ])
      // Three supporters, one detractor — but the detractor carries the weight.
      expect(byCount.verdict).not.toBe('pursue')
    })

    it('never claims more than 0.65 confidence from web sources', () => {
      const a = assess(Array.from({ length: 20 }, () => evidence({ reliability: 0.95 })))
      expect(a.confidence).toBeLessThanOrEqual(0.65)
    })
  })

  it('states the problem in the evidence’s own words', () => {
    expect(frameProblem('x', [{ claim: 'Small teams cannot afford compliance tooling.' }]))
      .toBe('Small teams cannot afford compliance tooling.')
  })
})

// ── Flow Critic ──────────────────────────────────────────────────────────────

describe('Flow Critic', () => {
  const threeDomains = [
    evidence({ sourceRef: 'https://a.com/1' }),
    evidence({ sourceRef: 'https://b.com/2' }),
    evidence({ sourceRef: 'https://c.com/3', stance: 'contradicts' }),
  ]

  it('refuses to review nothing', async () => {
    const r = await createFlowCriticAgent().execute(ctx())
    expect(r.status).toBe('blocked')
  })

  it('produces a review rather than editing the conclusion', async () => {
    const r = await createFlowCriticAgent().execute(ctx({ evidence: threeDomains }))
    expect(r.status).toBe('completed')
    expect((r.outputs.review as any).recommendation).toBeTruthy()
    // Nothing about the examined claim is returned as changed.
    expect(r.outputs.hypothesis).toBeUndefined()
  })

  describe('checks', () => {
    it('fails a conclusion resting on one domain', () => {
      const findings = runChecks([
        evidence({ sourceRef: 'https://same.com/1' }),
        evidence({ sourceRef: 'https://same.com/2' }),
        evidence({ sourceRef: 'https://same.com/3' }),
      ], 0.5)
      expect(findings.find((f) => f.check === 'source diversity')!.passed).toBe(false)
      expect(recommendationFrom(findings)).toBe('research_more')
    })

    it('fails too small a sample', () => {
      const findings = runChecks([evidence()], 0.4)
      expect(findings.find((f) => f.check === 'sample size')!.passed).toBe(false)
      expect(findings.find((f) => f.check === 'sample size')!.detail).toMatch(String(MIN_SOURCES))
    })

    // Finding no disagreement usually means nobody looked.
    it('treats unanimity as a reason to test first, not to proceed', () => {
      const findings = runChecks([
        evidence({ sourceRef: 'https://a.com/1' }),
        evidence({ sourceRef: 'https://b.com/2' }),
        evidence({ sourceRef: 'https://c.com/3' }),
      ], 0.5)
      expect(findings.find((f) => f.check === 'disagreement sought')!.passed).toBe(false)
      expect(recommendationFrom(findings)).toBe('test_first')
    })

    it('fails a confidence higher than the evidence can carry', () => {
      const findings = runChecks(threeDomains, 0.95)
      const calib = findings.find((f) => f.check === 'confidence calibration')!
      expect(calib.passed).toBe(false)
      expect(calib.detail).toMatch(/higher than/)
      expect(recommendationFrom(findings)).toBe('revise')
    })

    it('passes a well-supported conclusion', () => {
      expect(recommendationFrom(runChecks(threeDomains, 0.5))).toBe('proceed')
    })

    // Added after the live run: if the evidence is not intelligible, nothing
    // measured about how well it is supported means anything.
    it('sends back a well-sourced piece of nonsense', () => {
      const nonsense = threeDomains.map((e) => ({
        ...e, claim: 'Suggested Searches • Climate Change • Artemis • Home • Missions',
      }))
      const findings = runChecks(nonsense, 0.5)
      expect(findings.find((f) => f.check === 'claims are readable')!.passed).toBe(false)
      expect(recommendationFrom(findings)).toBe('research_more')
    })

    it('accepts a confidence right at the ceiling', () => {
      const findings = runChecks(threeDomains, OVERCONFIDENCE_CEILING)
      expect(findings.find((f) => f.check === 'confidence calibration')!.passed).toBe(true)
    })

    // Passing four checks does not rescue a single-voice conclusion, because
    // every other check is measuring that same voice.
    it('does not let other passes outweigh a single-domain failure', () => {
      const findings = runChecks([
        evidence({ sourceRef: 'https://same.com/1', reliability: 0.95, stance: 'contradicts' }),
        evidence({ sourceRef: 'https://same.com/2', reliability: 0.95 }),
        evidence({ sourceRef: 'https://same.com/3', reliability: 0.95 }),
      ], 0.4)
      expect(recommendationFrom(findings)).toBe('research_more')
    })
  })

  it('reports its own confidence in the review, not in the claim', async () => {
    const good = await createFlowCriticAgent().execute(ctx({ evidence: threeDomains }))
    const bad = await createFlowCriticAgent().execute(ctx({
      evidence: [evidence({ sourceRef: 'https://one.com/a' })],
    }))
    expect(good.confidence!).toBeGreaterThan(bad.confidence!)
  })
})

// ── Flow Lab ─────────────────────────────────────────────────────────────────

describe('Flow Lab', () => {
  it('refuses to design a test for nothing', async () => {
    const r = await createFlowLabAgent().execute(ctx())
    expect(r.status).toBe('blocked')
    expect(r.summary).toMatch(/needs something that could be wrong/)
  })

  it('designs an experiment and asks before running it', async () => {
    const r = await createFlowLabAgent().execute(ctx({
      priorOutputs: { hypothesis: 'Small teams will pay for compliance tooling' },
    }))
    expect(r.status).toBe('waiting_for_approval')
    expect(r.approvalRequests).toHaveLength(1)
    expect(r.approvalRequests![0]!.actionType).toBe('experiment_execution')
  })

  // A review that said "do not proceed" is not a suggestion to design around.
  it('honours a do_not_proceed review instead of designing around it', async () => {
    const r = await createFlowLabAgent().execute(ctx({
      priorOutputs: {
        hypothesis: 'A claim',
        review: { recommendation: 'do_not_proceed' },
      },
    }))
    expect(r.status).toBe('blocked')
    expect(r.summary).toMatch(/recommended against/)
  })

  // An experiment that can only succeed is not a test.
  it('always states how the experiment could fail', () => {
    const draft = draftExperiment('A claim', 'venture', 'T')
    expect(draft.failureCriteria.length).toBeGreaterThan(0)
    expect(experimentIsWellFormed(draft)).toBe(true)
  })

  it('keeps the first experiment cheap and reversible', () => {
    const draft = draftExperiment('A claim', 'venture', 'T')
    expect(draft.constraints.join(' ')).toMatch(/No money is spent/)
    expect(draft.constraints.join(' ')).toMatch(/Reversible/)
  })

  it('picks a domain from what the task is about', () => {
    expect(domainOf({ type: 'x', objective: 'improve the trading strategy' })).toBe('trade')
    expect(domainOf({ type: 'x', objective: 'reduce monthly expenses' })).toBe('money')
    expect(domainOf({ type: 'x', objective: 'evaluate a product opportunity' })).toBe('venture')
    expect(domainOf({ type: 'x', objective: 'something else entirely' })).toBe('research')
  })

  it('says plainly that a cheap test narrows rather than settles', async () => {
    const r = await createFlowLabAgent().execute(ctx({ priorOutputs: { hypothesis: 'A claim' } }))
    expect(r.risks!.join(' ')).toMatch(/narrows the question, it does not settle it/)
  })
})

// ── Navigation detection and dates ───────────────────────────────────────────
//
// The table-of-contents rule was `/\b0\d\b/`, which matches the month and day
// of any ISO date. A claim saying "measured over 2026-09-06 to 2026-09-13"
// carries three matches and was refused as a link list — and since
// `recommendationFrom` ranks "claims are readable" first, that one false
// positive overrode every other verdict the Critic reached. Every Poschi
// evidence record states a period, so every one of them hit it.
describe('looksLikeNavigation and dates', () => {
  it('reads a claim stating a date range as prose', () => {
    expect(looksLikeNavigation(
      'Share of providers registering in the window who reached a first confirmed booking. '
      + 'Measured 42% over 2026-09-06 to 2026-09-13, against 61% previously, across 318 record(s).',
    )).toBe(false)
  })

  it('still catches a numbered table of contents', () => {
    expect(looksLikeNavigation('01 Introduction 02 Background 03 Method 04 Results')).toBe(true)
  })

  it('still catches a bullet-separated menu', () => {
    expect(looksLikeNavigation(
      'Suggested Searches • Climate Change • Artemis • Expedition 64 • View All Topics',
    )).toBe(true)
  })

  it('still catches a label list that is mostly capitalised', () => {
    expect(looksLikeNavigation('Home About Us Contact Careers Privacy Policy Terms')).toBe(true)
  })

  it('still catches something too short to be a claim', () => {
    expect(looksLikeNavigation('Read more')).toBe(true)
    expect(looksLikeNavigation('')).toBe(true)
  })
})
