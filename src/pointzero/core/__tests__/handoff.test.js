// The implementation prompts on the Build page: written by code from the
// record, one per step, and never filling a gap with something made up.
import { describe, it, expect } from 'vitest'
import { implementationPrompts, promptsMarkdown, scopeItems, handoffReadiness, toolOf } from '../handoff.js'

const item = (over = {}) => ({
  id: 's1', title: 'Shift Handover',
  problemStatement: 'Night staff rewrite the same handover notes into three systems every shift.',
  stage1: { who: { primary: 'Care home shift managers', adjacent: ['Agency staff'] } },
  stage2: [
    { id: 'pp_1', title: 'Notes typed three times', severity: 'significant', description: 'Same note, three systems.' },
    { id: 'pp_2', title: 'Missed medication flags', severity: 'critical' },
    { id: 'pp_3', title: 'Unrelated pain', severity: 'minor' },
  ],
  stage3: [{ title: 'Handover capture', pitch: 'One note, posted everywhere it is needed.', mechanism: 'Type once; it posts to each system.',
    addressesPainIds: ['pp_1', 'pp_2'], v1Scope: '1. Capture a note 2. Push it to two systems 3. Flag medication changes', successSignal: 'Five managers complete a handover in the tool' }],
  stage6: { assumptions: ['Managers will type the note once'], next30Days: ['Interview five managers'] },
  ...over,
})

describe('scopeItems', () => {
  it('splits numbered items, lines and semicolons; one sentence stays one', () => {
    expect(scopeItems('1. Capture a note 2. Push it 3. Flag changes')).toEqual(['Capture a note', 'Push it', 'Flag changes'])
    expect(scopeItems('- Capture\n- Push')).toEqual(['Capture', 'Push'])
    expect(scopeItems('Capture; push; flag.')).toEqual(['Capture', 'push', 'flag'])
    expect(scopeItems('Capture a note and push it to two systems.')).toEqual(['Capture a note and push it to two systems'])
    expect(scopeItems('')).toEqual([])
  })
})

describe('implementationPrompts', () => {
  it('needs a solution concept, and says so when there is none', () => {
    expect(handoffReadiness(item({ stage3: [] })).reason).toMatch(/no solution concept/)
    expect(implementationPrompts(item({ stage3: null })).prompts).toEqual([])
  })

  it('with no recorded v1 scope, the tool proposes one and waits, then builds one capability at a time', () => {
    const r = implementationPrompts(item({ stage3: [{ title: 'X', pitch: 'Does a thing.' }] }))
    expect(r.prompts.map((p) => p.id)).toEqual(['brief', 'scope', 'setup', 'capability-next', 'measure', 'review', 'deploy', 'first-users'])
    expect(r.brief).toMatch(/Not recorded yet\. It is agreed in the next step/)
    expect(r.prompts[1].text).toMatch(/at most three capabilities[\s\S]*Wait for my yes/)
  })

  it('orders brief, setup, one prompt per capability, measure, review, first users', () => {
    const r = implementationPrompts(item())
    expect(r.prompts.map((p) => p.id)).toEqual(['brief', 'setup', 'capability-1', 'capability-2', 'capability-3', 'measure', 'review', 'deploy', 'first-users'])
    expect(r.prompts[3].title).toBe('Build capability 2 of 3: Push it to two systems')
    expect(r.prompts[3].text).toMatch(/Show me both and wait for my yes/)
  })

  it('the brief carries the record: user, the pains the concept addresses, scope, signal, assumptions', () => {
    const { brief } = implementationPrompts(item())
    expect(brief).toContain('Care home shift managers')
    expect(brief).toContain('Missed medication flags (critical)')
    expect(brief).not.toContain('Unrelated pain')
    expect(brief).toContain('3. Flag medication changes')
    expect(brief).toContain('Five managers complete a handover in the tool')
    expect(brief).toContain('Managers will type the note once')
  })

  it('names the brief file for the chosen tool', () => {
    expect(implementationPrompts(item(), { tool: 'claude-code' }).prompts[0].title).toBe('Save the project brief as CLAUDE.md')
    expect(implementationPrompts(item(), { tool: 'cursor' }).prompts[1].text).toContain('.cursor/rules/project.mdc')
    expect(toolOf('nope').file).toBe('CLAUDE.md')
  })

  it('tells the tool to ask where the record has nothing, instead of inventing it', () => {
    const r = implementationPrompts(item({ stage1: {}, stage6: {}, stage3: [{ title: 'X', v1Scope: 'One thing' }] }))
    expect(r.brief).toMatch(/Who it is for \(v1\)\n\nNot recorded\. Ask me/)
    expect(r.prompts.find((p) => p.id === 'measure').text).toMatch(/Ask me what result/)
    expect(r.prompts.find((p) => p.id === 'setup').text).toMatch(/Propose a stack/)
  })

  it('uses the technical specification when there is one, and a verdict short of Build narrows the brief', () => {
    const r = implementationPrompts(item({ techSpecNotes: 'Use SQLite and Fastify.' }), { verdict: 'VALIDATE' })
    expect(r.prompts[1].text).toContain('Use SQLite and Fastify.')
    expect(r.brief).toMatch(/verdict is Validate, not Build/)
  })

  it('every task has a purpose and subtasks, and the file lists them before its AI prompt', () => {
    const r = implementationPrompts(item())
    for (const p of r.prompts) { expect(p.why.length).toBeGreaterThan(20); expect(p.subtasks.length).toBeGreaterThan(0) }
    const md = promptsMarkdown(r)
    expect(md).toMatch(/## 1\. Save the project brief as CLAUDE\.md[\s\S]*\*\*Purpose:\*\*[\s\S]*\*\*Subtasks:\*\*\n\n- \[ \] Create CLAUDE\.md[\s\S]*\*\*AI prompt:\*\*/)
  })

  it('downloads as one Markdown file with every prompt fenced', () => {
    const md = promptsMarkdown(implementationPrompts(item()))
    expect(md).toMatch(/^# Shift Handover: launch readiness tasks and AI prompts for Claude Code/)
    expect(md.match(/^````text$/gm)).toHaveLength(9)
    expect(promptsMarkdown({ ok: false })).toBe('')
  })
})

// A prototype to show the client (user, 2026-12-10): screens with labelled sample
// data, no back end or hosting, and the assumptions as questions for the client.
describe('implementationPrompts, prototype for the client', () => {
  it('builds one screen per scope item, from a brief that rules out real data and hosting', () => {
    const r = implementationPrompts(item(), { target: 'prototype' })
    expect(r.ok).toBe(true)
    expect(r.prompts.map((p) => p.id)).toEqual(['brief', 'story', 'setup', 'screen-1', 'screen-2', 'screen-3', 'walkthrough', 'review', 'share'])
    expect(r.prompts[0].title).toBe('Save the prototype brief as CLAUDE.md')
    expect(r.brief).toMatch(/no back end, no sign-in, no real integrations and no real data/)
    expect(r.brief).toMatch(/labelled "Sample data" on screen/)
    expect(r.brief).toMatch(/## Still assumed[\s\S]*Managers will type the note once/)
    expect(r.prompts.find((p) => p.id === 'share').text).toMatch(/Do not put it online/)
    expect(promptsMarkdown(r)).toMatch(/^# .*: prototype for the client and AI prompts for Claude Code/)
  })

  it('with no recorded scope, agrees the screens first and builds them one at a time', () => {
    const r = implementationPrompts(item({ stage3: [{ title: 'Handover capture', pitch: 'One note.' }] }), { target: 'prototype' })
    expect(r.prompts.map((p) => p.id)).toEqual(['brief', 'story', 'setup', 'screen-next', 'walkthrough', 'review', 'share'])
    expect(r.prompts[1].text).toMatch(/Propose three to five screens/)
  })
})
