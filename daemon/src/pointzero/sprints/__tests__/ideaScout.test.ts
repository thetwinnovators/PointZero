import { describe, it, vi } from 'vitest'
import assert from 'node:assert/strict'
import { IdeaScout, buildEvidence, extractIdeaArray, isDuplicate, scoutMayRead, blendsUnrelated } from '../ideaScout.js'

const RICH_STATE = {
  userTopics: [{ name: 'AI agents' }, { name: 'n8n automation' }],
  searches: { 'claude code tutorial': { count: 3, lastAt: '2026-07-18T00:00:00Z' } },
  saves: { a: { item: { title: 'Agentic workflows explained', type: 'article' }, savedAt: '2026-07-17T00:00:00Z' } },
  memoryEntries: { m1: { category: 'research_focus', content: 'Building local-first AI tooling' } },
}

const LLM_JSON = JSON.stringify([
  {
    title: 'Local Agent Audit Kit',
    problem_statement: 'Teams adopting local AI agents cannot see what the agents actually did.',
    target_user: 'Solo builders running local agents',
    wedge: 'A drop-in audit log for Ollama-based agents',
    why_now: 'Local agent adoption is accelerating.',
    citations: ['E1', 'E3'],
  },
])

function makeDeps(overrides: Partial<{
  state: any; docs: any[]; existing: any[]; llm: string | Error
}> = {}) {
  const saved: any[] = []
  const notifications: any[] = []
  const llm = overrides.llm ?? LLM_JSON
  const deps = {
    loadState: vi.fn(async () => overrides.state === undefined ? RICH_STATE : overrides.state),
    listDocuments: vi.fn(() => overrides.docs ?? [{ title: 'MCP deep dive', excerpt: 'Protocol notes' }]),
    listVentureItems: vi.fn(() => overrides.existing ?? []),
    generate: vi.fn(async () => { if (llm instanceof Error) throw llm; return llm as string }),
    saveItem: vi.fn((i: any) => { saved.push(i) }),
    notify: vi.fn((n: any) => { notifications.push(n) }),
    now: () => 1_750_000_000_000,
  }
  return { deps, saved, notifications }
}

describe('buildEvidence', () => {
  it('bundles topics, searches, saves, documents, memory, and radar extras', () => {
    const ev = buildEvidence(RICH_STATE, [{ title: 'Doc A', excerpt: 'x' }], {
      signals: [{ painText: 'n8n flows break silently', source: 'reddit', intensityScore: 8 }],
      clusters: [{ clusterName: 'agent observability', signalCount: 5, opportunityScore: 72 }],
    })
    const kinds = ev.map(e => e.kind)
    for (const k of ['topic', 'search', 'save', 'document', 'memory', 'signal', 'cluster']) {
      assert.ok(kinds.includes(k as any), `missing kind ${k}`)
    }
  })

  // The real state.json keys userTopics by topic id. This fixture used an
  // array, so an Array.isArray guard passed every test while silently
  // dropping all 22 of the user's followed topics in production.
  it('reads userTopics keyed by id, the shape the app actually writes', () => {
    const ev = buildEvidence({
      userTopics: {
        utopic_a: { id: 'utopic_a', name: 'Agentic AI', slug: 'agentic-ai', query: 'agentic AI', followed: true },
        utopic_b: { id: 'utopic_b', name: 'UX Design', slug: 'ux-design', query: 'UX Design', followed: true },
      },
    }, [])
    const topics = ev.filter(e => e.kind === 'topic').map(e => e.text)
    assert.equal(topics.length, 2)
    assert.ok(topics.some(t => t.includes('Agentic AI')), 'Agentic AI missing')
    assert.ok(topics.some(t => t.includes('query: UX Design')), 'query missing')
  })

  it('handles a null/empty state without throwing', () => {
    assert.deepEqual(buildEvidence(null, []), [])
  })
})

describe('extractIdeaArray', () => {
  it('parses a clean JSON array', () => {
    assert.equal(extractIdeaArray(LLM_JSON).length, 1)
  })

  it('salvages JSON wrapped in fences and prose (7B failure mode)', () => {
    const messy = 'Here are the ideas:\n```json\n' + LLM_JSON + '\n```\nHope this helps!'
    assert.equal(extractIdeaArray(messy).length, 1)
  })

  it('drops entries missing title or problem_statement', () => {
    const arr = extractIdeaArray(JSON.stringify([{ title: 'x' }, { problem_statement: 'y' }]))
    assert.equal(arr.length, 0)
  })
})

describe('isDuplicate', () => {
  it('flags near-identical titles', () => {
    assert.equal(isDuplicate(
      { title: 'Local Agent Audit Kit', problem_statement: 'different words entirely here' },
      [{ title: 'Local agent audit kit', problemStatement: 'anything' }],
    ), true)
  })

  it('passes genuinely different ideas', () => {
    assert.equal(isDuplicate(
      { title: 'Vertical farm sensor mesh', problem_statement: 'Greenhouses lack cheap climate telemetry' },
      [{ title: 'Local Agent Audit Kit', problemStatement: 'Agent observability tooling' }],
    ), false)
  })
})

describe('IdeaScout.runOnce', () => {
  it('declines to invent on insufficient evidence — no LLM call', async () => {
    const { deps } = makeDeps({ state: null, docs: [] })
    const scout = new IdeaScout(deps)
    const res = await scout.runOnce()
    assert.equal(res.state, 'insufficient-evidence')
    assert.equal(deps.generate.mock.calls.length, 0)
  })

  it('happy path: saves a cited draft with resolved evidence + notifies once', async () => {
    const { deps, saved, notifications } = makeDeps()
    const scout = new IdeaScout(deps)
    const res = await scout.runOnce()
    assert.equal(res.state, 'saved')
    assert.equal(res.saved, 1)
    assert.equal(saved.length, 1)
    const item = saved[0]
    // 'proposed', not 'draft': a scouted idea waits for the user to approve it
    // before it joins the Projects list.
    assert.equal(item.status, 'proposed')
    assert.equal(item.source, 'idea_scout')
    assert.ok(item.id.startsWith('vf_scout_'))
    assert.equal(item.evidenceSummary.length, 2)                 // E1 + E3 resolved
    assert.match(item.evidenceSummary[0], /^\[topic\]/)          // E1 = first topic
    assert.match(item.problemStatement, /Target user:/)
    assert.equal(notifications.length, 1)
    assert.equal(notifications[0].eventType, 'idea_scout_results')
  })

  it('skips duplicates of existing ideas (verdicts respected) and does not notify', async () => {
    const { deps, saved, notifications } = makeDeps({
      existing: [{ id: 'x', title: 'Local Agent Audit Kit', problemStatement: 'agents audit log', status: 'dropped' }],
    })
    const scout = new IdeaScout(deps)
    const res = await scout.runOnce()
    assert.equal(res.saved, 0)
    assert.equal(res.skippedDuplicates, 1)
    assert.equal(saved.length, 0)
    assert.equal(notifications.length, 0)
  })

  it('drops uncited candidates', async () => {
    const uncited = JSON.stringify([{ title: 'Generic SaaS', problem_statement: 'A thing.', citations: [] }])
    const { deps, saved } = makeDeps({ llm: uncited })
    const res = await new IdeaScout(deps).runOnce()
    assert.equal(res.state, 'no-candidates')
    assert.equal(saved.length, 0)
  })

  it('LLM failure surfaces as llm-failed with the message, no notification', async () => {
    const { deps, notifications } = makeDeps({ llm: new Error('Ollama request timed out after 180s') })
    const res = await new IdeaScout(deps).runOnce()
    assert.equal(res.state, 'llm-failed')
    assert.match(res.message ?? '', /timed out/)
    assert.equal(notifications.length, 0)
  })

  it('citations referencing out-of-range evidence are ignored, valid ones kept', async () => {
    const partial = JSON.stringify([{
      title: 'Radar Digest Bot', problem_statement: 'Pain signals go unread for weeks.',
      citations: ['E2', 'E99'],
    }])
    const { deps, saved } = makeDeps({ llm: partial })
    const res = await new IdeaScout(deps).runOnce()
    assert.equal(res.saved, 1)
    assert.equal(saved[0].evidenceSummary.length, 1)  // only E2 resolved
  })
})

// agent-quality F5: Scout made one idea out of a physio clinic and a fibre
// ISP. Made-up projects only.
describe('Idea Scout keeps projects apart (agent-quality F5)', () => {
  const DOCS = [
    { title: 'Missed physio appointments', excerpt: 'Patients at a physiotherapy clinic miss appointments and online booking is abandoned half way.' },
    { title: 'Early cancellations at a fibre broadband provider', excerpt: 'Residential fibre subscribers cancel within ninety days after installation delays and router faults.' },
    { title: 'Physio booking reminders', excerpt: 'Physiotherapy clinic patients forget appointments; reminders and online booking could cut missed appointments.' },
  ]

  it('never reads a client project, its own drafts, proposed or practice projects', () => {
    assert.equal(scoutMayRead({ projectMode: 'client_discovery' }), false)
    assert.equal(scoutMayRead({ source: 'idea_scout' }), false)
    assert.equal(scoutMayRead({ status: 'proposed' }), false)
    assert.equal(scoutMayRead({ source: 'practice' }), false)
    assert.equal(scoutMayRead({ projectMode: 'idea', status: 'complete' }), true)
  })

  it('drops a draft that blends two unrelated projects, keeps one about a single subject', async () => {
    const llm = JSON.stringify([
      { title: 'Telehealth engagement for clinics and ISPs', problem_statement: 'No-shows and churn.', citations: ['E1', 'E2'] },
      { title: 'Physio reminder service', problem_statement: 'Clinic patients miss physiotherapy appointments.', citations: ['E1', 'E3'] },
    ])
    const { deps, saved } = makeDeps({ state: null, docs: DOCS, llm })
    const res = await new IdeaScout(deps).runOnce()
    assert.equal(res.saved, 1)
    assert.equal(res.skippedBlends, 1)
    assert.equal(saved[0].title, 'Physio reminder service')
  })

  it('no longer tells the model every idea needs two citations', async () => {
    const { deps } = makeDeps({ state: null, docs: DOCS })
    await new IdeaScout(deps).runOnce()
    const prompt = String((deps.generate.mock.calls as unknown as string[][])[0]?.[0] ?? '')
    assert.doesNotMatch(prompt, /MUST cite 2\+/)
    assert.match(prompt, /Never combine entries about different organisations/)
    assert.equal(blendsUnrelated(['[document] Document: Physio clinic missed appointments', '[document] Document: Physio clinic appointment reminders']), false)
  })
})
