// Team collaboration, simulated (user, 2026-12-04): invites, permissions,
// colours, removal, storage and what a teammate does next.
import { describe, it, expect, beforeEach } from 'vitest'
import {
  OWNER, ROLES, TEST_PEOPLE, COLOURS, parseInvitee, initials, invite, setRole, removeMember,
  nextColour, colourOf, loadTeam, saveTeam, onTeamChange, nextAction, nextPhase, roleLabel,
} from '../team.js'

const seq = (...xs) => { let i = 0; return () => xs[i++ % xs.length] }

describe('team simulation', () => {
  beforeEach(() => globalThis.localStorage?.clear?.())

  it('has Mat K. as owner and three permissions', () => {
    expect(OWNER).toMatchObject({ name: 'Mat K.', role: 'owner' })
    expect(ROLES.map((r) => r.label)).toEqual(['Can view', 'Can comment', 'Can edit'])
    expect(roleLabel('owner')).toBe('Owner')
    expect(TEST_PEOPLE.map((p) => p.name)).toEqual(['Kel A.', 'Eussuf A.', 'Sarika K.', 'Nazli U.', 'Chech A.'])
    expect(TEST_PEOPLE.every((p) => p.email.endsWith('@example.com'))).toBe(true)
  })

  it('reads a name or an email address', () => {
    expect(parseInvitee('kel.a@example.com')).toEqual({ name: 'Kel A.', email: 'kel.a@example.com' })
    expect(parseInvitee('chech a.')).toEqual({ name: 'Chech A.', email: 'chech.a@example.com' })
    expect(parseInvitee('sam.lee@acme.org')).toEqual({ name: 'Sam L.', email: 'sam.lee@acme.org' })
    expect(parseInvitee('Priya')).toEqual({ name: 'Priya', email: '' })
    expect(parseInvitee('not@an')).toBeNull()
    expect(parseInvitee('  ')).toBeNull()
  })

  it('makes initials', () => {
    expect(initials('Kel A.')).toBe('KA')
    expect(initials('Sarika')).toBe('SA')
    expect(initials('')).toBe('?')
  })

  it('invites with a permission and a colour nobody else has, and refuses repeats', () => {
    let r = invite([], 'Kel A.', 'edit')
    expect(r.error).toBeNull()
    expect(r.member).toMatchObject({ name: 'Kel A.', role: 'edit', colour: 1 })
    r = invite(r.members, 'eussuf.a@example.com', 'comment')
    expect(r.member.colour).toBe(2)
    expect(invite(r.members, 'KEL.A@example.com').error).toMatch(/already/)
    expect(invite(r.members, 'Mat K.').error).toMatch(/owns/)
    expect(invite(r.members, 'bad@').error).toMatch(/valid/)
    expect(invite([], 'Nazli U.', 'admin').member.role).toBe('view')
  })

  it('every person on a team of five has a different colour', () => {
    let members = []
    for (const p of TEST_PEOPLE) members = invite(members, p.email).members
    expect(new Set(members.map((m) => m.colour)).size).toBe(5)
    expect(members.every((m) => COLOURS.includes(colourOf(m)))).toBe(true)
    // A removed person's colour is free for the next one.
    const fewer = removeMember(members, members[1].id)
    expect(nextColour(fewer)).toBe(members[1].colour)
  })

  it('changes a permission and removes a person', () => {
    const { members } = invite([], 'Sarika K.', 'view')
    const id = members[0].id
    expect(setRole(members, id, 'edit')[0].role).toBe('edit')
    expect(removeMember(members, id)).toEqual([])
  })

  it('saves the team per project and tells listeners', () => {
    const seen = []
    const off = onTeamChange((pid, list) => seen.push([pid, list.length]))
    const { members } = invite([], 'Chech A.')
    saveTeam('p1', members)
    off()
    expect(seen).toEqual([['p1', 1]])
    if (globalThis.localStorage) {
      expect(loadTeam('p1')).toHaveLength(1)
      expect(loadTeam('p2')).toEqual([])
    }
  })

  it('picks actions by permission: viewers never tap', () => {
    const many = Array.from({ length: 200 }, (_, i) => nextAction(() => i / 200, 'view'))
    expect(many).not.toContain('tap')
    expect(many).toContain('highlight')
    const edits = Array.from({ length: 200 }, (_, i) => nextAction(() => i / 200, 'edit'))
    expect(edits).toContain('tap')
    expect(edits).toContain('navigate')
  })

  it('only editors edit (and lock) a card', () => {
    const all = (role) => Array.from({ length: 300 }, (_, i) => nextAction(() => i / 300, role))
    expect(all('view')).not.toContain('edit')
    expect(all('comment')).not.toContain('edit')
    expect(all('edit')).toContain('edit')
  })

  it('moves to another open phase, or nowhere', () => {
    expect(nextPhase(seq(0), 'define', ['define', 'analyse'])).toBe('analyse')
    expect(nextPhase(seq(0.99), 'define', ['define', 'analyse', 'decide'])).toBe('decide')
    expect(nextPhase(seq(0.5), 'define', ['define'])).toBeNull()
  })
})
