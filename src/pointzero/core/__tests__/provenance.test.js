// Who wrote what: the AI or you (Phase 5e, the user's request 2026-12-01).
// Origins are recorded where content is written, shown in the app, and
// carried into the exports; older sprints infer only their stages as AI.
import { describe, it, expect, vi } from 'vitest'
import { markAI, markEdited, markYou, originOf, combinedOrigin, originText, originSuffix, applyOrigin, isAI } from '../provenance.js'
import { planAction, applyAction, undoAction } from '../copilot/actions.js'
import { buildMarkdownSummary } from '../sprintDocs.js'

const base = { id: 's', title: 'Gym churn', problemStatement: 'Owners lose members.', followUpQuestions: 'Q1', stage1: { what: 'x' }, stage2: [] }

describe('origin records', () => {
  it('the AI wrote it; your edit makes it "AI, edited by you"; your own writing is yours', () => {
    let it = markAI(base, 'followUpQuestions', { model: 'qwen2.5:7b', via: 'generate' })
    expect(originOf(it, 'followUpQuestions')).toMatchObject({ by: 'ai', model: 'qwen2.5:7b', via: 'generate' })
    it = markEdited(it, 'followUpQuestions')
    expect(originOf(it, 'followUpQuestions')).toMatchObject({ by: 'ai-edited', model: 'qwen2.5:7b' })
    expect(originOf(markEdited(base, 'problemStatement'), 'problemStatement').by).toBe('you')
    expect(originOf(markYou(it, 'followUpQuestions'), 'followUpQuestions').by).toBe('you')
  })

  it('older projects: stages are inferred as AI, other filled fields say the origin was not recorded, empty fields have none', () => {
    expect(originOf(base, 'stage1')).toMatchObject({ by: 'ai', inferred: true })
    expect(originOf(base, 'problemStatement')).toEqual({ by: 'unknown' })
    expect(originOf(base, 'stage2')).toBeNull()
    expect(originOf(base, 'prdNotes')).toBeNull()
    expect(markEdited(base, 'stage1').provenance.stage1.by).toBe('ai-edited')        // editing an inferred AI stage
  })

  it('several fields shown together take the most AI-like origin', () => {
    const it = markYou(markAI({ ...base, stage3: [1] }, 'stage3'), 'stage1')
    expect(combinedOrigin(it, ['stage1', 'stage3']).by).toBe('ai')
  })

  it('says it in words, with the model', () => {
    expect(originText({ by: 'ai', model: 'qwen2.5:7b', via: 'analysis' })).toMatchObject({ label: 'AI', detail: expect.stringMatching(/qwen2\.5:7b.*the analysis/) })
    expect(originText({ by: 'ai-edited' }).label).toBe('AI, edited by you')
    expect(originText({ by: 'unknown' }).label).toBe('Origin not recorded')
    expect(isAI({ by: 'you' })).toBe(false)
  })

  it('applyOrigin follows what the page was told, and Undo puts the old record back', () => {
    const it = applyOrigin(base, 'problemStatement', { by: 'ai' }, 'm')
    expect(it.provenance.problemStatement).toMatchObject({ by: 'ai', model: 'm', via: 'copilot' })
    expect(applyOrigin(it, 'problemStatement', { by: 'ai-edited' }, 'm').provenance.problemStatement.by).toBe('ai-edited')
    expect(applyOrigin(it, 'problemStatement', { restore: { by: 'you', at: 't' } }).provenance.problemStatement).toEqual({ by: 'you', at: 't' })
    expect(applyOrigin(it, 'problemStatement', { restore: null }).provenance.problemStatement).toBeUndefined()
    expect(applyOrigin(base, 'title', {}).provenance.title.by).toBe('you')
  })
})

describe('Agent .0 applies record the origin', () => {
  it('Apply marks the field AI, or "AI, edited by you" if you changed the draft; Undo restores the previous origin', async () => {
    let item = markYou({ ...base }, 'problemStatement')
    const host = { latest: () => item, env: {}, updateField: vi.fn(async (f, v, meta) => { item = applyOrigin({ ...item, [f]: v }, f, meta, 'm') }) }
    const plan = planAction(item, { action: 'updateField', args: { field: 'problemStatement', value: 'Sharper statement.' } }).plan
    const r = await applyAction(host, plan)
    expect(item.provenance.problemStatement.by).toBe('ai')
    await undoAction(host, r.undo)
    expect(item.provenance.problemStatement.by).toBe('you')
    await applyAction(host, { ...plan, edited: true })
    expect(item.provenance.problemStatement.by).toBe('ai-edited')
  })
})

describe('exports', () => {
  it('the Markdown report marks AI sections and explains the marks', () => {
    const it = markAI({ ...base, prdNotes: 'PRD text', stage2: [{ pain: 'x' }] }, ['prdNotes'])
    const md = buildMarkdownSummary(it)
    expect(md).toMatch(/## Product Requirements Document \(AI\)/)
    expect(md).toMatch(/## Problem\n/)                                                 // origin not recorded: no mark
    expect(md).toMatch(/Sections marked \(AI\) were written by the AI/)
    expect(originSuffix(markEdited(it, 'prdNotes'), 'prdNotes')).toBe(' (AI, edited by you)')
    expect(buildMarkdownSummary({ id: 'n', title: 'T', problemStatement: 'mine', provenance: { problemStatement: { by: 'you' } } })).not.toMatch(/Sections marked/)
  })
})
