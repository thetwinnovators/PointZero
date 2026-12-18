// src/pointzero/core/team.js — team collaboration, as a simulation (user,
// 2026-12-04). Nobody is emailed and nothing leaves this computer: the people
// you invite are stored with the project in this browser, "join" a moment
// later, and their cursors are acted out on your screen. They never change
// the project; they only point, highlight and tap.

/** The project's owner: you. */
export const OWNER = { id: 'owner', name: 'Mat K.', role: 'owner' }

export const ROLES = [
  { id: 'view', label: 'Can view', note: 'Reads and highlights' },
  { id: 'comment', label: 'Can comment', note: 'Also taps on cards to comment' },
  { id: 'edit', label: 'Can edit', note: 'Also edits cards, which locks them for everyone else while they do' },
]
export const roleLabel = (id) => (id === 'owner' ? 'Owner' : ROLES.find((r) => r.id === id)?.label ?? 'Can view')

/**
 * Who can make a leadership decision (user, 2026-12-09: "show a list of
 * fictitious supervisor or manager's names"). Made-up people, for the demo.
 */
export const LEADERS = [
  { id: 'ldr_amara', name: 'Amara Okafor', role: 'Managing Director' },
  { id: 'ldr_daniel', name: 'Daniel Reyes', role: 'Head of Product' },
  { id: 'ldr_priya', name: 'Priya Nair', role: 'Operations Manager' },
  { id: 'ldr_tom', name: 'Tom Becker', role: 'Finance Director' },
  { id: 'ldr_lena', name: 'Lena Hoffmann', role: 'Engineering Manager' },
  { id: 'ldr_sam', name: 'Sam Whitfield', role: 'Head of Design' },
]

/** Five people to test with; example.com addresses are reserved and reach nobody. */
export const TEST_PEOPLE = [
  { name: 'Kel A.', email: 'kel.a@example.com' },
  { name: 'Eussuf A.', email: 'eussuf.a@example.com' },
  { name: 'Sarika K.', email: 'sarika.k@example.com' },
  { name: 'Nazli U.', email: 'nazli.u@example.com' },
  { name: 'Chech A.', email: 'chech.a@example.com' },
]

/**
 * Each teammate's colour: the avatar outline, the cursor and its name tag, and
 * their highlights. Literal class names, so Tailwind finds them.
 */
export const COLOURS = [
  { id: 1, fill: 'fill-presence-1', bg: 'bg-presence-1', border: 'border-presence-1', text: 'text-presence-1', css: 'var(--color-presence-1)' },
  { id: 2, fill: 'fill-presence-2', bg: 'bg-presence-2', border: 'border-presence-2', text: 'text-presence-2', css: 'var(--color-presence-2)' },
  { id: 3, fill: 'fill-presence-3', bg: 'bg-presence-3', border: 'border-presence-3', text: 'text-presence-3', css: 'var(--color-presence-3)' },
  { id: 4, fill: 'fill-presence-4', bg: 'bg-presence-4', border: 'border-presence-4', text: 'text-presence-4', css: 'var(--color-presence-4)' },
  { id: 5, fill: 'fill-presence-5', bg: 'bg-presence-5', border: 'border-presence-5', text: 'text-presence-5', css: 'var(--color-presence-5)' },
  { id: 6, fill: 'fill-presence-6', bg: 'bg-presence-6', border: 'border-presence-6', text: 'text-presence-6', css: 'var(--color-presence-6)' },
]
export const colourOf = (member) => COLOURS.find((c) => c.id === member?.colour) ?? COLOURS[0]

/** The first colour nobody on the team has yet (they repeat after six). */
export function nextColour(members) {
  const used = new Set(members.map((m) => m.colour))
  return (COLOURS.find((c) => !used.has(c.id)) ?? COLOURS[members.length % COLOURS.length]).id
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1)

/**
 * A name or an email address, as a teammate: { name, email }. A test person's
 * name or address gives both; an address gives a name from its first part
 * ("sam.lee@x.com" → "Sam L."); a name is used as typed. Null when empty or invalid.
 */
export function parseInvitee(input) {
  const text = String(input ?? '').trim()
  if (!text) return null
  const known = TEST_PEOPLE.find((p) => p.name.toLowerCase() === text.toLowerCase() || p.email === text.toLowerCase())
  if (known) return { ...known }
  if (text.includes('@')) {
    if (!EMAIL.test(text)) return null
    const parts = text.split('@')[0].split(/[._-]+/).filter(Boolean)
    if (!parts.length) return null
    const name = parts.length > 1 ? `${cap(parts[0])} ${parts[1].charAt(0).toUpperCase()}.` : cap(parts[0])
    return { name, email: text.toLowerCase() }
  }
  if (text.length > 60) return null
  return { name: text, email: '' }
}

/** Up to two letters: "Kel A." → "KA", "Sarika" → "SA". */
export function initials(name) {
  const words = String(name ?? '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
  if (!words.length) return '?'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + words[1][0]).toUpperCase()
}

const sameAs = (a, b) => (a.email && b.email ? a.email === b.email : a.name.toLowerCase() === b.name.toLowerCase())

/** The team with one more person. Returns { members, error }. */
export function invite(members, input, role = 'view') {
  const who = parseInvitee(input)
  if (!who) return { members, error: 'Enter a name or a valid email address.' }
  if (who.name.toLowerCase() === OWNER.name.toLowerCase()) return { members, error: `${OWNER.name} owns this project.` }
  if (members.some((m) => sameAs(m, who))) return { members, error: `${who.name} is already on this project.` }
  const id = `tm_${who.name.toLowerCase().replace(/[^a-z0-9]+/g, '')}_${members.length + 1}`
  const member = { id, ...who, role: ROLES.some((r) => r.id === role) ? role : 'view', colour: nextColour(members) }
  return { members: [...members, member], error: null, member }
}

export const setRole = (members, id, role) => members.map((m) => (m.id === id ? { ...m, role } : m))
export const removeMember = (members, id) => members.filter((m) => m.id !== id)
const withoutPhoto = (o) => { const out = { ...o }; delete out.photo; return out }
/** A teammate's photo (a small data: URL, kept in this browser), or none. */
export const setPhoto = (members, id, photo) => members.map((m) => (m.id === id ? (photo ? { ...m, photo } : withoutPhoto(m)) : m))

/* ── Stages (core/stages.js, user 2026-12-09) ──────────────────────────────
 * A teammate can be invited to one stage or more. They still see the whole
 * project; their stage's card lists them. `stages` is the list of stage keys;
 * without it (invited from Share) they are on every stage, as the owner is. */

/** Whether a teammate is listed on this stage's card. */
export const inStage = (member, key) => !Array.isArray(member?.stages) || member.stages.includes(key)

/** The teammates listed on a stage, the owner first. */
export const stageMembers = (members, key) => [OWNER, ...members.filter((m) => inStage(m, key))]

/** The team with this person on the stage: someone new is invited to it; someone already on the project is added to it. Returns { members, error, member }. */
export function inviteToStage(members, input, role, key) {
  const who = parseInvitee(input)
  const existing = who ? members.find((m) => sameAs(m, who)) : null
  if (existing) {
    if (inStage(existing, key)) return { members, error: `${existing.name} is already on this stage.` }
    return { members: addToStage(members, existing.id, key), error: null, member: existing }
  }
  const r = invite(members, input, role)
  if (r.error) return r
  return { members: r.members.map((m) => (m.id === r.member.id ? { ...m, stages: [key] } : m)), error: null, member: { ...r.member, stages: [key] } }
}

/** Puts a teammate on one more stage. */
export const addToStage = (members, id, key) => members.map((m) => (m.id === id && Array.isArray(m.stages) && !m.stages.includes(key) ? { ...m, stages: [...m.stages, key] } : m))

/** Takes a teammate off one stage; they stay on the project. `all` is every stage key, for someone who was on all of them. */
export function removeFromStage(members, id, key, all) {
  return members.map((m) => (m.id === id ? { ...m, stages: (Array.isArray(m.stages) ? m.stages : all).filter((k) => k !== key) } : m))
}

/* ── Storage: with the project, in this browser only ───────────────────── */

const key = (projectId) => `pz_team_${projectId}`
const listeners = new Set()

export function loadTeam(projectId) {
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(key(projectId)) ?? '[]')
    return Array.isArray(raw) ? raw.filter((m) => m && m.id && m.name) : []
  } catch { return [] }
}

export function saveTeam(projectId, members) {
  try { globalThis.localStorage?.setItem(key(projectId), JSON.stringify(members)) } catch { /* private mode: kept for this visit only */ }
  for (const fn of listeners) fn(projectId, members)
}

export function onTeamChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/* ── What a simulated teammate does next ───────────────────────────────── */

// How often each permission does each thing. Viewers read and highlight;
// commenters also tap cards; editors also edit cards (locking them for
// everyone else while they do) and change phase more.
const WEIGHTS = {
  view: { move: 5, highlight: 3, tap: 0, edit: 0, navigate: 1, rest: 2 },
  comment: { move: 4, highlight: 3, tap: 2, edit: 0, navigate: 1, rest: 2 },
  edit: { move: 4, highlight: 2, tap: 2, edit: 2, navigate: 2, rest: 1 },
}

/** The next action for a teammate with this permission: move, highlight, tap, edit (editors only), navigate or rest. `rand` returns 0–1. */
export function nextAction(rand, role) {
  const w = WEIGHTS[role] ?? WEIGHTS.view
  const total = Object.values(w).reduce((a, b) => a + b, 0)
  let r = rand() * total
  for (const [k, v] of Object.entries(w)) {
    if (r < v) return k
    r -= v
  }
  return 'rest'
}

/** A phase to move to: one of `open` other than `current`, or null. */
export function nextPhase(rand, current, open) {
  const others = open.filter((p) => p !== current)
  return others.length ? others[Math.floor(rand() * others.length)] : null
}
