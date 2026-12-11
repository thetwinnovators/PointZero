// Comments (user, 2026-12-09: "build comments"). Fake project and people only.
import { describe, it, expect } from 'vitest'
import { addComment, replyTo, resolveThread, reopenThread, threadsOf, openCounts, filterThreads, groupByWhere, commentEvents, mentions, mentionMatches, withMention } from '../comments.js'
import { projectAudit } from '../projectAudit.js'

const NOW = new Date('2026-12-09T10:00:00Z')
const LATER = new Date('2026-12-09T11:00:00Z')
const project = () => ({
  id: 'p1', title: 'Fake clinic bookings', problemStatement: 'Fake: patients miss appointments.',
  clientProfile: { clientName: 'Fake Clinic' }, provenance: { problemStatement: { by: 'you' } },
})
const on = { anchor: 'frame.intake.size', entity: null, label: 'Business context: Size', where: 'Define', quote: '4 clinics, 38 staff' }

describe('comments', () => {
  it('adds a thread and changes nothing but comments', () => {
    const before = project()
    const { item, thread } = addComment(before, { ...on, text: 'Check with Kai: the brief says 5.' }, NOW)
    const { comments, ...rest } = item
    expect(rest).toEqual(before)                                 // the project itself is untouched
    expect(comments).toHaveLength(1)
    expect(thread).toMatchObject({ anchor: 'frame.intake.size', status: 'open', quote: '4 clinics, 38 staff', where: 'Define' })
    expect(thread.messages[0]).toMatchObject({ by: 'you', text: 'Check with Kai: the brief says 5.' })
  })

  it('refuses an empty comment or one with nothing to be about', () => {
    expect(addComment(project(), { ...on, text: '  ' }).error).toMatch(/Write the comment/)
    expect(addComment(project(), { ...on, anchor: null, text: 'x' }).error).toMatch(/Choose what/)
    expect(addComment(null, { ...on, text: 'x' }).error).toMatch(/Open a project/)
  })

  it('replies, resolves and reopens; a reply reopens a resolved thread', () => {
    let { item, thread } = addComment(project(), { ...on, text: 'First' }, NOW)
    item = resolveThread(item, thread.id, 'you', LATER).item
    expect(threadsOf(item)[0]).toMatchObject({ status: 'resolved', resolvedAt: LATER.toISOString() })
    expect(openCounts(item).size).toBe(0)
    item = replyTo(item, thread.id, 'Still wrong', 'you', LATER).item
    expect(threadsOf(item)[0].status).toBe('open')
    expect(threadsOf(item)[0].messages).toHaveLength(2)
    item = resolveThread(item, thread.id).item
    expect(reopenThread(item, thread.id).item.comments[0].status).toBe('open')
    expect(replyTo(item, 'nope', 'x').error).toMatch(/no longer/)
  })

  it('counts open threads per thing, filters, groups and finds mentions', () => {
    let { item } = addComment(project(), { ...on, text: 'One @Kai' }, NOW)
    const second = addComment(item, { ...on, entity: 'e1', where: 'Research', text: 'Two' }, LATER)
    item = second.item
    item = resolveThread(addComment(item, { ...on, text: 'Three' }, LATER).item, second.thread.id).item
    expect(openCounts(item).get('frame.intake.size|')).toBe(2)
    expect(filterThreads(threadsOf(item), 'resolved')).toHaveLength(1)
    expect(filterThreads(threadsOf(item), 'mentions', 'Kai Fake')).toHaveLength(1)
    expect(mentions(threadsOf(item).find((t) => t.messages[0].text === 'Two'), 'Kai Fake')).toBe(false)
    expect(groupByWhere(filterThreads(threadsOf(item), 'open')).map(([w]) => w)).toEqual(['Define'])
  })

  it('lists comments, replies and resolves in Project audit', () => {
    let { item, thread } = addComment(project(), { ...on, text: 'Note' }, NOW)
    item = replyTo(item, thread.id, 'Reply', 'you', LATER).item
    item = resolveThread(item, thread.id, 'you', LATER).item
    expect(commentEvents(item).map((e) => e.title)).toEqual([
      'Comment on Business context: Size', 'Reply on Business context: Size', 'Resolved the comment on Business context: Size',
    ])
    const audit = projectAudit(item, [])
    expect(audit.filter((e) => e.kind === 'comment')).toHaveLength(3)
  })
})

// @ in a comment or a reply offers the people invited to the project (user, 2026-12-09).
describe('mentioning invited people', () => {
  const team = [{ id: 'm1', name: 'Kelly Moss' }, { id: 'm2', name: 'Kevin Ode' }, { id: 'm3', name: 'Ana Ruiz' }]
  it('offers everyone after a bare @, narrows by first or last name, and offers no one without a trailing @', () => {
    expect(mentionMatches('Thanks @', team).map((m) => m.id)).toEqual(['m1', 'm2', 'm3'])
    expect(mentionMatches('Thanks @ke', team).map((m) => m.id)).toEqual(['m1', 'm2'])
    expect(mentionMatches('Thanks @ru', team).map((m) => m.id)).toEqual(['m3'])
    expect(mentionMatches('Thanks', team)).toEqual([])
  })
  it('picking puts @ and the first name in place, which Mentions you then finds', () => {
    const text = withMention('Can you check this @kel', team[0])
    expect(text).toBe('Can you check this @Kelly ')
    expect(mentions({ messages: [{ text }] }, 'Kelly Moss')).toBe(true)
  })
})
