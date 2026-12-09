// One Start, Curated Path update, phase P4: run only what the path needs
// (CP-8; §7 test 6). The model is mocked; the call count is the proof.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { buildPath, pathPlanOf } from '../pathBuilder.js'
import { stageStates, nextBestAction, phaseStates } from '../sprintFlow.js'
import { pathStagesOf, STAGE_KEYS } from '../stageMeta.js'
import { buildStageMessages } from '../prompts.js'

vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn() }))
vi.mock('../storage.js', () => ({ saveItem: vi.fn(async () => {}), loadItem: vi.fn(async () => null) }))

const here = dirname(fileURLToPath(import.meta.url))
const raw = (n) => readFileSync(join(here, 'fixtures', 'stage-raw', `stage${n}.txt`), 'utf8')
const { streamChat } = await import('../../lib/llm/ollama.js')
const { saveItem, loadItem } = await import('../storage.js')
const { runSprint } = await import('../runner.js')

// Each stage's system prompt, to tell from a call which stage it is.
const SYSTEMS = [1, 2, 3, 4, 5, 6].map((n) => buildStageMessages(n, { title: 'x', problemStatement: 'y' }, {})[0].content)

/** Reply to each call with the fixture of the stage it asks for (told by its system prompt). */
// A repair call (lib/llm/callModel.js) ends with the problem sent back; it
// is recorded apart, so `asked` lists the stages a path runs.
const isRepair = (messages) => /could not be used/.test(String(messages.at(-1)?.content ?? ''))

function replyPerStage() {
  const asked = []
  asked.repairs = []
  streamChat.mockImplementation(async function* (messages) {
    // The stage whose prompt shares the longest start with this one (some
    // prompts carry project details further on).
    const text = String(messages[0]?.content ?? '')
    const common = (a) => { let i = 0; while (i < a.length && a[i] === text[i]) i++; return i }
    const lens = SYSTEMS.map(common)
    const n = lens.indexOf(Math.max(...lens)) + 1
    ;(isRepair(messages) ? asked.repairs : asked).push(n)
    yield raw(n)
  })
  return asked
}
const planFor = (selection) => pathPlanOf(buildPath(selection), { at: '2026-12-02T10:00:00.000Z' })
const base = { id: 'vf_p4', title: 'Pharmacy refills', problemStatement: 'Patients do not know when a refill is ready.' }

beforeEach(() => { streamChat.mockReset(); saveItem.mockClear() })

describe('the path decides which stages run (§7 test 6)', () => {
  it('a framing-and-pains path calls the model twice, for stages 1 and 2 only', async () => {
    const item = { ...base, pathPlan: planFor(['painMap']) }
    expect(pathStagesOf(item)).toEqual(['stage1', 'stage2'])
    const asked = replyPerStage()
    await runSprint(item)
    // Stage 2's recorded answer has 5 pain points (6–10 asked): one repair call (F-2).
    expect(streamChat).toHaveBeenCalledTimes(3)
    expect([...asked]).toEqual([1, 2])
    expect(asked.repairs).toEqual([2])
    const final = saveItem.mock.calls.at(-1)[0]
    // Partial: the repaired stage 2 still has 5 pain points (6 to 10 asked).
    // It is kept and shown, but an incomplete stage is not done (agent-quality F3).
    expect(final.status).toBe('partial')
    expect(final.stageErrors.stage2).toBe('model-incomplete')
    expect(final.stage1).toBeTruthy()
    expect(final.stage2).toBeTruthy()
    for (const k of ['stage3', 'stage4', 'stage5', 'stage6']) {
      expect(final[k] ?? null).toBeNull()
      expect(final.stageErrors[k]).toBeNull()              // not run on purpose, not an error
    }
  })

  it('a should-I-build path runs all six, in order', async () => {
    const item = { ...base, pathPlan: planFor(['framing', 'painMap', 'concepts', 'scorecard', 'evidence', 'summary']) }
    const asked = replyPerStage()
    await runSprint(item)
    expect([...asked]).toEqual([1, 2, 3, 4, 5, 6])
    expect(saveItem.mock.calls.at(-1)[0].status).toBe('partial')   // stage 2 incomplete, as above
  })

  it('later stages are not given an incomplete stage (agent-quality F3)', async () => {
    const item = { ...base, pathPlan: planFor(['framing', 'painMap', 'concepts']) }
    const seen = []
    replyPerStage()
    const impl = streamChat.getMockImplementation()
    streamChat.mockImplementation(async function* (messages) { seen.push(messages.map((m) => m.content).join('\n')); yield* impl(messages) })
    await runSprint(item)
    const stage3Prompt = seen.find((t) => t.startsWith(SYSTEMS[2].slice(0, 200)))
    expect(stage3Prompt).toBeTruthy()
    // Stage 2's pain point ids (pp_1...) would appear in stage 3's prompt if it were passed on.
    expect(stage3Prompt).not.toMatch(/pp_1/)
  })

  it('never replaces a stage you wrote, on a full run or its own retry (user, 2026-12-09)', async () => {
    const mine = { what: 'Written by hand', who: { primary: 'Riders' } }
    const item = { ...base, stage1: mine, provenance: { stage1: { by: 'you', at: '2026-12-08T00:00:00Z' } } }
    const asked = replyPerStage()
    await runSprint(item)
    expect([...asked]).toEqual([2, 3, 4, 5, 6])
    const last = saveItem.mock.calls.at(-1)[0]
    expect(last.stage1).toEqual(mine)
    expect(last.provenance.stage1.by).toBe('you')
    saveItem.mockClear()
    const again = replyPerStage()
    await expect(runSprint(item, null, null, { only: ['stage1'] })).rejects.toThrow(/Problem framing has your writing or edits, so PointZero kept it/)
    expect([...again]).toEqual([])
    expect(saveItem).not.toHaveBeenCalled()
  })

  it('never replaces an AI stage you edited, and a retry of several runs only the others', async () => {
    const edited = { what: 'AI framing, then my changes', who: { primary: 'Riders' } }
    const item = { ...base, stage1: edited, provenance: { stage1: { by: 'ai-edited', at: '2026-12-08T00:00:00Z', editedAt: '2026-12-09T00:00:00Z' } } }
    const asked = replyPerStage()
    await runSprint(item, null, null, { only: ['stage1', 'stage2'] })
    expect([...asked]).toEqual([2])
    const last = saveItem.mock.calls.at(-1)[0]
    expect(last.stage1).toEqual(edited)
    expect(last.provenance.stage1.by).toBe('ai-edited')
    expect(last.provenance.stage2.by).toBe('ai')
  })

  it('saves onto the latest copy: what you change during a run is kept', async () => {
    const latest = { ...base, stage4: { mine: 'my feasibility scores' }, provenance: { stage4: { by: 'ai-edited', at: '2026-12-09T00:00:00Z' } }, disposition: { value: 'Parked' } }
    loadItem.mockImplementation(async () => latest)
    const asked = replyPerStage()
    await runSprint(base)
    // Stage 4 became yours during the run: the model's stage 4 is not written over it.
    const last = saveItem.mock.calls.at(-1)[0]
    expect(asked).toContain(4)
    expect(last.stage4).toEqual({ mine: 'my feasibility scores' })
    expect(last.disposition).toEqual({ value: 'Parked' })
    loadItem.mockReset()
  })

  it('a project with no saved path (made before paths) still runs all six', async () => {
    const asked = replyPerStage()
    await runSprint(base)
    expect([...asked]).toEqual([1, 2, 3, 4, 5, 6])
    expect(streamChat).toHaveBeenCalledTimes(6 + asked.repairs.length)
  })

  it('a path with no analysis outputs makes no model call and says why', async () => {
    const item = { ...base, pathPlan: planFor(['interviewGuide']) }
    await expect(runSprint(item)).rejects.toThrow(/no analysis stages/)
    expect(streamChat).not.toHaveBeenCalled()
  })

  it('a stage the path needs that fails makes the run partial, counted against the path', async () => {
    const item = { ...base, pathPlan: planFor(['concepts']) }   // stages 1, 2 and 3
    let i = 0
    streamChat.mockImplementation(async function* () { i++; yield i === 2 ? '' : raw(i) })
    await runSprint(item)
    expect(streamChat).toHaveBeenCalledTimes(3)
    const final = saveItem.mock.calls.at(-1)[0]
    expect(final.status).toBe('partial')
    expect(final.runLogs.at(-1)).toBe('Partial run: 2/3 stages completed. Re-run to retry.')
  })
})

describe('stage states and the next step follow the path', () => {
  const ran = { ...base, pathPlan: planFor(['painMap']), status: 'complete', stage1: { a: 1 }, stage2: { b: 1 }, followUpQuestions: 'Q', problemDiscovery: 'A',
    stageErrors: Object.fromEntries(STAGE_KEYS.map((k) => [k, null])) }

  it('stages outside the path are "skipped", not failed', () => {
    expect(stageStates(ran).map((s) => s.state)).toEqual(['done', 'done', 'skipped', 'skipped', 'skipped', 'skipped'])
  })

  it('Analyse is done when the path\'s stages are, and nothing asks to retry the others', () => {
    expect(phaseStates(ran).analyse).toEqual({ state: 'done', note: '2 of 2 stages' })
    expect(nextBestAction(ran).id).not.toBe('retry-failed')
  })

  it('Retry counts only the path\'s stages', () => {
    const broken = { ...ran, stage2: null, status: 'partial', stageErrors: { ...ran.stageErrors, stage2: 'empty-response' } }
    expect(nextBestAction(broken)).toMatchObject({ id: 'retry-failed', label: 'Retry Pain point map', reason: '1 of 2 stages produced nothing usable.' })
  })

  it('a stage added to the path after a run is Run, not Retry', () => {
    const grown = { ...ran, pathPlan: planFor(['concepts']) }
    expect(nextBestAction(grown)).toMatchObject({ id: 'retry-failed', label: 'Run Solution concepts', reason: '1 of 3 stages on your path have not run yet.' })
  })

  it('Run analysis says how many stages the path needs', () => {
    const fresh = { ...base, pathPlan: planFor(['painMap']), followUpQuestions: 'Q', problemDiscovery: 'A' }
    expect(nextBestAction(fresh).reason).toBe('Discovery is answered; the 2 analysis stages your path needs are next.')
  })
})
