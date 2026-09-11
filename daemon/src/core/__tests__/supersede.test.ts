// Setting work aside without pretending it never happened.
//
// Nine tasks were blocked on evidence gathered by a search that was querying
// the agent's own instructions. Deleting them would erase the record of what
// the system did while it was broken; retrying them would resume at the blocked
// step over the same bad evidence; and cancelling them would leave 28 memory
// candidates from those runs queued for approval.
//
// So the tests below are about a distinction, not a feature: "we stopped this"
// and "what this produced is unsound" have to be different facts, and only the
// second may reach into the learning chain.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFlowOs, type FlowOs } from '../bootstrap.js'
import { mayLearnFrom, supersessionInvalidatesRecords, SUPERSESSION_CODES } from '../contracts/index.js'

describe('supersession', () => {
  let dir: string
  let os: FlowOs

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'supersede-'))
    os = createFlowOs(dir)
  })
  afterEach(() => {
    try { os.store.close() } catch { /* closed */ }
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* lock */ }
  })

  const task = (over: Record<string, unknown> = {}) => os.store.createTask({
    title: 'T', type: 'research', objective: 'find something out', requestedBy: 'user', ...over,
  })

  const candidateFor = (taskId: string) => os.store.createMemoryCandidate({
    type: 'knowledge', statement: 'Something the broken run concluded',
    reason: 'proposed by an agent', evidenceRefs: [], createdByActor: 'agent',
    taskId, confidence: 0.5, goalIds: [], relatedEntityIds: [], decisionIds: [],
    lifecycle: 'candidate',
  })

  it('only a defect invalidates the records', () => {
    expect(supersessionInvalidatesRecords('invalid_records')).toBe(true)
    for (const code of SUPERSESSION_CODES.filter((c) => c !== 'invalid_records')) {
      // Deciding to stop says nothing about whether what was found is true.
      expect(supersessionInvalidatesRecords(code), code).toBe(false)
    }
  })

  it('records why, in a form something can branch on', async () => {
    const t = task()
    const { task: after } = await os.orchestrator.supersedeTask(t.id, {
      code: 'invalid_records',
      detail: 'evidence gathered by a search that queried the step instruction',
    })
    expect(after.supersession?.code).toBe('invalid_records')
    expect(after.supersession?.invalidatesRecords).toBe(true)
    expect(after.supersession?.supersededAt).toBeTruthy()
    expect(after.status).toBe('cancelled')
    // The detail is for a person; the code is what the learning chain reads.
    expect(after.supersession?.detail).toMatch(/step instruction/)
  })

  it('keeps the task, its runs and its audit trail', async () => {
    const t = task()
    const run = os.store.startRun({ agentId: 'flow-research', taskId: t.id, toolsUsed: [], permissionChecks: [] })
    os.store.finishRun(run.id, { status: 'completed', outputSummary: '2 evidence records' })

    await os.orchestrator.supersedeTask(t.id, { code: 'invalid_records', detail: 'bad pipeline' })

    // Nothing is deleted. A record of what the system did while it was broken
    // is worth keeping — erasing it makes the same bug harder to recognise.
    expect(os.store.getTask(t.id)).not.toBeNull()
    expect(os.store.listRuns({ taskId: t.id })).toHaveLength(1)
    expect(os.store.listAudit({ limit: 50 }).some((a) => a.taskId === t.id)).toBe(true)
  })

  it('withdraws the memory candidates that run already produced', async () => {
    const t = task()
    candidateFor(t.id)
    candidateFor(t.id)
    const other = task({ title: 'Unrelated' })
    candidateFor(other.id)

    const { withdrawnCandidates } = await os.orchestrator.supersedeTask(t.id, {
      code: 'invalid_records', detail: 'bad pipeline',
    })

    expect(withdrawnCandidates).toBe(2)
    const all = os.store.listMemoryCandidates({ limit: 100 })
    // Leaving these pending would put a broken pipeline's conclusions in front
    // of the user for approval, which is the one way an invalidated run can
    // still do damage.
    expect(all.filter((c) => c.taskId === t.id).every((c) => c.lifecycle === 'rejected')).toBe(true)
    // And an unrelated task's candidate is untouched.
    expect(all.find((c) => c.taskId === other.id)?.lifecycle).toBe('candidate')
  })

  it('leaves candidates alone when the records were never in question', async () => {
    const t = task()
    candidateFor(t.id)
    const { withdrawnCandidates } = await os.orchestrator.supersedeTask(t.id, {
      code: 'duplicate', detail: 'the same work exists as task_x',
    })
    expect(withdrawnCandidates).toBe(0)
    expect(os.store.listMemoryCandidates({ limit: 10 })[0]!.lifecycle).toBe('candidate')
  })

  it('links the replacement, so the history says what happened next', async () => {
    const t = task()
    const replacement = task({ title: 'Re-run with the corrected pipeline' })
    const { task: after } = await os.orchestrator.supersedeTask(t.id, {
      code: 'invalid_records', detail: 'bad pipeline', replacementTaskId: replacement.id,
    })
    expect(after.supersession?.replacementTaskId).toBe(replacement.id)
  })

  it('is idempotent — a second call does not withdraw anything twice', async () => {
    const t = task()
    candidateFor(t.id)
    const first = await os.orchestrator.supersedeTask(t.id, { code: 'invalid_records', detail: 'x' })
    const second = await os.orchestrator.supersedeTask(t.id, { code: 'invalid_records', detail: 'x' })
    expect(first.withdrawnCandidates).toBe(1)
    expect(second.withdrawnCandidates).toBe(0)
  })

  it('supersedes a finished task without disturbing the status it ended with', async () => {
    const t = task()
    os.store.updateTaskStatus(t.id, 'queued')
    os.store.updateTaskStatus(t.id, 'running')
    os.store.updateTaskStatus(t.id, 'completed')
    const { task: after } = await os.orchestrator.supersedeTask(t.id, {
      code: 'obsolete', detail: 'the question stopped mattering',
    })
    // Superseding is a judgement about the work, not a new outcome for it.
    expect(after.status).toBe('completed')
    expect(after.supersession?.code).toBe('obsolete')
  })

  describe('the learning gate', () => {
    it('lets ordinary work through', () => {
      expect(mayLearnFrom({ supersession: undefined })).toBe(true)
      expect(mayLearnFrom({
        supersession: { code: 'withdrawn', detail: '', invalidatesRecords: false, supersededAt: '' },
      })).toBe(true)
    })

    it('closes on invalidated records', () => {
      expect(mayLearnFrom({
        supersession: { code: 'invalid_records', detail: '', invalidatesRecords: true, supersededAt: '' },
      })).toBe(false)
    })
  })

  it('patchTask cannot be used to move a task through the status machine', () => {
    const t = task()
    os.store.updateTaskStatus(t.id, 'queued')
    os.store.updateTaskStatus(t.id, 'running')
    os.store.updateTaskStatus(t.id, 'completed')
    // A second door into `status` would be a way to land a completed task back
    // in running without the transition check noticing.
    const patched = os.store.patchTask(t.id, { statusMessage: 'noted' } as any)
    expect(patched.status).toBe('completed')
    expect(patched.statusMessage).toBe('noted')
  })

  // Three of five live lessons came from invalidated runs — one was a NASA
  // navigation menu, one a vendor's feature list. Stopping future derivation
  // does not retire a lesson that is already counting toward promotion.
  describe('lessons already drawn from the bad work', () => {
    const lessonOn = (outcomeIds: string[]) => os.store.createLesson({
      statement: 'There is an addressable problem here: Suggested Searches • Climate Change',
      outcomeIds, evidenceRefs: [], confidence: 0.4, supportingOutcomeCount: outcomeIds.length,
      goalIds: [], relatedEntityIds: [], status: 'candidate',
    })

    it('retires a lesson whose every outcome came from the invalidated task', async () => {
      const t = task()
      const o = os.store.createOutcome({
        taskId: t.id, summary: 'finished', actual: 'x', verdict: 'inconclusive',
        measurements: [], goalIds: [],
      })
      const lesson = lessonOn([o.id])

      const { supersededLessons } = await os.orchestrator.supersedeTask(t.id, {
        code: 'invalid_records', detail: 'bad pipeline',
      })

      expect(supersededLessons).toBe(1)
      expect(os.store.listLessons(10).find((l) => l.id === lesson.id)?.status).toBe('superseded')
    })

    it('leaves a lesson that also rests on sound work', async () => {
      const bad = task()
      const good = task({ title: 'Sound work' })
      const o1 = os.store.createOutcome({
        taskId: bad.id, summary: 'a', actual: 'x', verdict: 'inconclusive', measurements: [], goalIds: [],
      })
      const o2 = os.store.createOutcome({
        taskId: good.id, summary: 'b', actual: 'y', verdict: 'as_expected', measurements: [], goalIds: [],
      })
      const lesson = lessonOn([o1.id, o2.id])

      const { supersededLessons } = await os.orchestrator.supersedeTask(bad.id, {
        code: 'invalid_records', detail: 'bad pipeline',
      })

      // Weakened, not false. Deleting it would lose the sound half.
      expect(supersededLessons).toBe(0)
      expect(os.store.listLessons(10).find((l) => l.id === lesson.id)?.status).toBe('candidate')
    })

    it('does not retire lessons when the records were never in question', async () => {
      const t = task()
      const o = os.store.createOutcome({
        taskId: t.id, summary: 'finished', actual: 'x', verdict: 'as_expected', measurements: [], goalIds: [],
      })
      lessonOn([o.id])
      const { supersededLessons } = await os.orchestrator.supersedeTask(t.id, {
        code: 'obsolete', detail: 'the question stopped mattering',
      })
      expect(supersededLessons).toBe(0)
    })
  })
})