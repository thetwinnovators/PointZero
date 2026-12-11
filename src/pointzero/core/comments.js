// src/pointzero/core/comments.js — comments on a project (user, 2026-12-09:
// "build comments", from docs/pointzero/mockups/comments-concept.html).
//
// A comment is a note beside the content, never part of it. Each function here
// returns a copy of the project with only `comments` changed: nothing else is
// touched, so a comment can never edit, overwrite or regenerate the project,
// and it is never evidence, validated or client-reported. Comments stay on the
// project on this computer; exports do not include them. .0 has no
// action that posts one.
//
// A thread: { id, anchor, entity, label, where, quote, at, by, status,
//   resolvedAt, resolvedBy, messages: [{ id, at, by, text }] }
// `anchor` and `entity` are the control's data-pz-id and entity id, so Show me
// finds the thing again; `quote` is what it said when the comment was made.

export const QUOTE_MAX = 160
export const TEXT_MAX = 2000

let seq = 0
const newId = (p) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`
const iso = (now) => (now ?? new Date()).toISOString()
const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

/** Every thread on the project, newest first. */
export function threadsOf(item) {
  const list = Array.isArray(item?.comments) ? item.comments.filter((t) => t && t.id && Array.isArray(t.messages)) : []
  return [...list].sort((a, b) => String(b.at).localeCompare(String(a.at)))
}

const withThreads = (item, list) => ({ ...item, comments: list })

/** A new thread on one thing. Returns { item, thread }, or { error }. */
export function addComment(item, { anchor, entity = null, label, where = '', quote = '', text, by = 'you' }, now) {
  const body = String(text ?? '').trim()
  if (!item) return { error: 'Open a project first.' }
  if (!anchor) return { error: 'Choose what the comment is about.' }
  if (!body) return { error: 'Write the comment first.' }
  if (body.length > TEXT_MAX) return { error: `A comment can be up to ${TEXT_MAX.toLocaleString('en-GB')} characters.` }
  const at = iso(now)
  const thread = {
    id: newId('cm_'), anchor, entity: entity ?? null, label: clean(label, 120) || anchor, where: clean(where, 80),
    quote: clean(quote, QUOTE_MAX), at, by, status: 'open', resolvedAt: null, resolvedBy: null,
    messages: [{ id: newId('cmm_'), at, by, text: body }],
  }
  return { item: withThreads(item, [...threadsOf(item), thread]), thread }
}

const update = (item, id, fn) => {
  const list = threadsOf(item)
  if (!list.some((t) => t.id === id)) return { error: 'That comment is no longer on this project.' }
  return { item: withThreads(item, list.map((t) => (t.id === id ? fn(t) : t))) }
}

/** A reply on a thread. A reply reopens a resolved thread. */
export function replyTo(item, id, text, by = 'you', now) {
  const body = String(text ?? '').trim()
  if (!body) return { error: 'Write the reply first.' }
  if (body.length > TEXT_MAX) return { error: `A reply can be up to ${TEXT_MAX.toLocaleString('en-GB')} characters.` }
  return update(item, id, (t) => ({ ...t, status: 'open', resolvedAt: null, resolvedBy: null, messages: [...t.messages, { id: newId('cmm_'), at: iso(now), by, text: body }] }))
}

export const resolveThread = (item, id, by = 'you', now) => update(item, id, (t) => ({ ...t, status: 'resolved', resolvedAt: iso(now), resolvedBy: by }))
export const reopenThread = (item, id) => update(item, id, (t) => ({ ...t, status: 'open', resolvedAt: null, resolvedBy: null }))

/** Open threads per thing on the page, keyed `anchor|entity`, for the pins. */
export function openCounts(item) {
  const m = new Map()
  for (const t of threadsOf(item)) {
    if (t.status !== 'open') continue
    const k = `${t.anchor}|${t.entity ?? ''}`
    m.set(k, (m.get(k) ?? 0) + 1)
  }
  return m
}

/** Whether a thread mentions this person (@ and the first word of their name). */
export function mentions(thread, name) {
  const first = String(name ?? '').trim().split(/\s+/)[0]
  if (!first) return false
  const re = new RegExp(`@${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
  return thread.messages.some((m) => re.test(m.text))
}

// @ mentions while typing (views/comments/mentions.jsx).
const AT_END = /@(\w*)$/

/** Invited people whose name starts with what follows the last @; none when the text does not end in a mention. */
export function mentionMatches(text, team) {
  const at = AT_END.exec(String(text ?? ''))
  if (!at) return []
  const q = at[1].toLowerCase()
  return team.filter((m) => m.name.toLowerCase().startsWith(q) || m.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q))).slice(0, 6)
}

/** The text with the trailing @word replaced by the person's first name. */
export const withMention = (text, m) => String(text ?? '').replace(AT_END, `@${m.name.split(/\s+/)[0]} `)

export const FILTERS = [
  { id: 'open', label: 'Open' },
  { id: 'resolved', label: 'Resolved' },
  { id: 'mentions', label: 'Mentions you' },
]

export function filterThreads(list, filter, me) {
  if (filter === 'resolved') return list.filter((t) => t.status === 'resolved')
  if (filter === 'mentions') return list.filter((t) => mentions(t, me))
  return list.filter((t) => t.status === 'open')
}

/** Threads grouped by where they are, in the order the groups first appear. */
export function groupByWhere(list) {
  const m = new Map()
  for (const t of list) m.set(t.where || 'This project', [...(m.get(t.where || 'This project') ?? []), t])
  return [...m.entries()]
}

/** Comment, reply and resolve events, for Project audit. */
export function commentEvents(item) {
  const out = []
  for (const t of threadsOf(item)) {
    t.messages.forEach((m, i) => out.push({
      id: `cm_${m.id}`, at: m.at, actor: 'you', kind: 'comment',
      title: i === 0 ? `Comment on ${t.label}` : `Reply on ${t.label}`, body: m.text, where: t.where,
    }))
    if (t.status === 'resolved' && t.resolvedAt) out.push({ id: `cmr_${t.id}`, at: t.resolvedAt, actor: 'you', kind: 'comment', title: `Resolved the comment on ${t.label}`, body: t.messages[0]?.text ?? '', where: t.where })
  }
  return out
}
