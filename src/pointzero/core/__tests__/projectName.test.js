// The project's name (usability test, 2026-12-03): "Who renamed my project?
// That's a solution, not my problem." Your title is the name after an
// analysis; the concept name is offered, applied only when you choose it.
import { describe, it, expect } from 'vitest'
import { projectName, nameSuggestion, nameIsSuggested, applySuggestedName, keepOwnName, isUnnamed, renameProject } from '../projectName.js'
import { ideaRow } from '../ideaRows.js'
import { fileName } from '../../views/sprint/downloads.js'

const analysed = { id: 'p1', title: 'Gym members quit after a month', conceptTitle: 'Real-Time Attendance Monitoring System', problemStatement: 'x' }

describe('the project name', () => {
  it('keeps the title you gave after the analysis writes a concept name', () => {
    expect(projectName(analysed)).toBe('Gym members quit after a month')
    expect(nameIsSuggested(analysed)).toBe(false)
    expect(fileName(analysed)).toBe('gym-members-quit-after-a-month')
  })

  it('a project from before this change (no titleSource) is treated as yours', () => {
    expect(analysed.titleSource).toBeUndefined()
    expect(projectName(analysed)).toBe(analysed.title)
  })

  it('offers the concept name; Use this applies it, marked as suggested', () => {
    expect(nameSuggestion(analysed)).toBe('Real-Time Attendance Monitoring System')
    const used = applySuggestedName(analysed, 't')
    expect(used).toMatchObject({ title: 'Real-Time Attendance Monitoring System', titleSource: 'suggested', updatedAt: 't' })
    expect(nameIsSuggested(used)).toBe(true)
    expect(nameSuggestion(used)).toBeNull()
  })

  it('Keep mine stops offering that suggestion, but a different one from a later run is offered', () => {
    const kept = keepOwnName(analysed, 't')
    expect(kept).toMatchObject({ title: analysed.title, titleSource: 'user', nameSuggestionDismissed: analysed.conceptTitle })
    expect(nameSuggestion(kept)).toBeNull()
    expect(nameSuggestion({ ...kept, conceptTitle: 'GymPulse' })).toBe('GymPulse')
  })

  it('a project with no name of its own is shown by the concept name, marked as suggested', () => {
    for (const title of ['', '  ', 'Untitled', 'Untitled project']) {
      const it = { title, conceptTitle: 'GymPulse' }
      expect(isUnnamed(it)).toBe(true)
      expect(projectName(it)).toBe('GymPulse')
      expect(nameIsSuggested(it)).toBe(true)
      expect(nameSuggestion(it)).toBeNull()
    }
    expect(projectName({ title: '' })).toBe('Untitled project')
  })

  it('the Projects list shows your name', () => {
    expect(ideaRow(analysed).title).toBe('Gym members quit after a month')
  })
})

describe('renaming by double-clicking the title', () => {
  it('sets your name, marks it as yours, and ignores an empty name', () => {
    const item = { title: 'Gym retention', titleSource: 'suggested' }
    const r = renameProject(item, '  Gym members   quit early ', '2026-12-04T00:00:00Z')
    expect(r.title).toBe('Gym members quit early')
    expect(r.titleSource).toBe('user')
    expect(r.provenance.title.by).toBe('you')
    expect(nameIsSuggested(r)).toBe(false)
    expect(renameProject(item, '   ')).toBe(item)
    expect(renameProject(item, 'Gym retention')).toBe(item)
  })
})
