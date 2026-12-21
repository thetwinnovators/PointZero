import { describe, it, expect, beforeEach } from 'vitest'
import { PROTECT_KEY, protectClients, setProtectClients, subscribeProtect, holdsClientMaterial, claudeAccess, dropBlockedClaude } from '../claudeProtect.js'

const client = (anon) => ({ id: 'p1', projectMode: 'client_discovery', clientProfile: { clientName: 'Harlan & Cole' }, anonymize: { enabled: anon, alias: 'HamCom' } })
const idea = { id: 'p2', projectMode: 'idea', projectType: 'mixed' }

beforeEach(() => localStorage.clear())

describe('the setting', () => {
  it('is on by default and kept across reads', () => {
    expect(protectClients()).toBe(true)
    setProtectClients(false)
    expect(localStorage.getItem(PROTECT_KEY)).toBe('off')
    expect(protectClients()).toBe(false)
    setProtectClients(true)
    expect(protectClients()).toBe(true)
  })
  it('tells subscribers', () => {
    const seen = []
    const off = subscribeProtect((on) => seen.push(on))
    setProtectClients(false); off(); setProtectClients(true)
    expect(seen).toEqual([false])
  })
})

describe('holdsClientMaterial', () => {
  it('is true for a client-discovery project only', () => {
    expect(holdsClientMaterial(client(false))).toBe(true)
    expect(holdsClientMaterial(idea)).toBe(false)
    expect(holdsClientMaterial({ projectMode: 'idea', projectType: 'client' })).toBe(false)
  })
})

describe('claudeAccess', () => {
  it('gives the three states', () => {
    expect(claudeAccess(idea, { protect: true })).toBe('open')
    expect(claudeAccess(client(true), { protect: true })).toBe('masked')
    expect(claudeAccess(client(false), { protect: true })).toBe('blocked')
  })
  it('follows Anonymize off and back on', () => {
    const p = client(true)
    expect(claudeAccess({ ...p, anonymize: { enabled: false } }, { protect: true })).toBe('blocked')
    expect(claudeAccess({ ...p, anonymize: { enabled: true, alias: '' } }, { protect: true })).toBe('masked')
  })
  it('is open for every project when the setting is off', () => {
    expect(claudeAccess(client(false), { protect: false })).toBe('open')
    expect(claudeAccess(client(true), { protect: false })).toBe('open')
  })
  it('reads the stored setting by default', () => {
    expect(claudeAccess(client(false))).toBe('blocked')
    setProtectClients(false)
    expect(claudeAccess(client(false))).toBe('open')
  })
})

describe('dropBlockedClaude', () => {
  const team = [
    { id: 'a', name: 'Kel A.', role: 'edit', claude: true },
    { id: 'b', name: 'Sarika K.', role: 'comment', claude: true, claudeRole: 'view' },
    { id: 'c', name: 'Nazli U.', role: 'view' },
  ]
  it('drops every connected account in a blocked project', () => {
    const { members, dropped } = dropBlockedClaude(client(false), team, { protect: true })
    expect(dropped.map((m) => m.id)).toEqual(['a', 'b'])
    expect(members.some((m) => m.claude || m.claudeRole)).toBe(false)
    expect(members).toHaveLength(3)
  })
  it('drops nothing when masked, open, or the setting is off', () => {
    expect(dropBlockedClaude(client(true), team, { protect: true }).dropped).toEqual([])
    expect(dropBlockedClaude(idea, team, { protect: true }).dropped).toEqual([])
    expect(dropBlockedClaude(client(false), team, { protect: false }).dropped).toEqual([])
  })
  it('returns the same members array when nothing is dropped', () => {
    expect(dropBlockedClaude(client(true), team, { protect: true }).members).toBe(team)
  })
})
