// Client Discovery D1: modes, the known/unknown tracker computed by code, and
// Anonymize (Client Discovery update §2.4, §3.1, CD-3, CD-14, test 6).
import { describe, it, expect } from 'vitest'
import {
  MODES, isClientProject, basisOf, trackerSummary, validateClientStart, maskClient, maskItem,
  clientProjectTitle, uniqueName, projectTitle, aliasOf, INTAKE_FIELDS, CD_PHASES,
} from '../clientDiscovery.js'
import { createItem } from '../storage.js'
import { respond } from '../copilot/engine.js'
import { buildCopilotMessages } from '../copilot/context.js'
import { manifest } from '../../manifest/index.js'

const client = (profile = {}, ku = {}, anonymize = null) => ({
  ...createItem('Northwind: slow prescriptions', profile.problemYours ?? 'x', { mode: 'client_discovery' }),
  clientProfile: profile, knownUnknown: ku, anonymize,
})

describe('modes', () => {
  it('has the two cards from the spec, and every earlier project is an idea', () => {
    expect(MODES.idea.title).toBe('Evaluate an idea')
    expect(MODES.client_discovery.title).toBe('Understand a client')
    expect(isClientProject(createItem('t', 'p'))).toBe(false)
    expect(isClientProject({ title: 'old', projectMode: undefined })).toBe(false)
    expect(isClientProject(createItem('t', 'p', { mode: 'client_discovery' }))).toBe(true)
    expect(CD_PHASES.map((p) => p.label)).toEqual(['Define', 'Business context', 'Intent discovery', 'Research', 'Hypotheses & validation plan'])
  })
})

describe('the known/unknown tracker (computed by code)', () => {
  it('an empty field is Unknown whatever it was marked; a filled one is Assumed until you say where it came from', () => {
    const it = client({ industry: 'Pharmacy', size: '' }, { size: { state: 'known-client' } })
    expect(basisOf(it, 'industry')).toBe('assumed')
    expect(basisOf(it, 'size')).toBe('unknown')
    expect(basisOf(client({ industry: 'Pharmacy' }, { industry: { state: 'known-public' } }), 'industry')).toBe('known-public')
  })

  it('counts each state, and completeness is the known share of the weight', () => {
    expect(trackerSummary(client()).completeness).toBe(0)
    expect(trackerSummary(client()).counts.unknown).toBe(INTAKE_FIELDS.length)
    const all = Object.fromEntries(INTAKE_FIELDS.map((f) => [f.key, 'v']))
    const known = Object.fromEntries(INTAKE_FIELDS.map((f) => [f.key, { state: 'known-client' }]))
    expect(trackerSummary(client(all, known)).completeness).toBe(100)
    expect(trackerSummary(client(all)).completeness).toBe(0)       // all assumed: nothing is known yet
    const half = trackerSummary(client({ problemYours: 'p', industry: 'i' }, { problemYours: { state: 'known-client' } }))
    expect(half.counts).toMatchObject({ 'known-client': 1, assumed: 1 })
    expect(half.completeness).toBeGreaterThan(0)
  })

  it('names the three things most worth finding out, by weight, never the optional client name', () => {
    const t = trackerSummary(client({ problemYours: 'p' }, { problemYours: { state: 'known-client' } }))
    expect(t.worthFindingOut).toHaveLength(3)
    expect(t.worthFindingOut.map((w) => w.key)).not.toContain('clientName')
    expect(t.worthFindingOut[0].weight).toBeGreaterThanOrEqual(t.worthFindingOut[2].weight)
  })
})

describe('starting a client project', () => {
  it('needs only the problem, with a reason', () => {
    expect(validateClientStart({ problem: '' }).reason).toBe('Describe the problem to start.')
    expect(validateClientStart({ problem: 'short' })).toMatchObject({ ok: true, hint: expect.stringMatching(/a few questions/) })
    expect(validateClientStart({ problem: 'Patients call the pharmacy many times to ask about repeat prescriptions.' }).ok).toBe(true)
  })

  it('titles it from the client and the problem, with the alias when anonymized', () => {
    expect(clientProjectTitle({ clientName: 'Northwind', problem: 'Patients call many times about prescriptions. More text.' })).toBe('Northwind: Patients call many times about prescriptions')
    expect(clientProjectTitle({ clientName: 'Northwind', problem: 'Patients call many times.' }, { enabled: true, alias: 'Retailer A' })).toBe('Retailer A: Patients call many times')
    expect(clientProjectTitle({ clientName: 'Northwind', problem: 'Patients call.' }, { enabled: true })).toBe('The client: Patients call')
  })

  // Usability test, 2026-12-03: every project started from the same chip was
  // called "The client: I need to understand my client's needs…".
  it('five similar client projects from the same chip get five readable, different names', () => {
    const chip = "I need to understand my client's needs: "
    const problems = [
      'Patients miss 15% of dental appointments.',
      'Patients miss appointments and the slots go unused.',
      'Reception staff spend hours rebooking cancellations.',
      'Patients do not know they can book online.',
      'Patients miss 15% of dental appointments.',
    ]
    const taken = []
    for (const p of problems) {
      const t = uniqueName(clientProjectTitle({ clientName: 'Northbridge Dental', problem: chip + p, industry: 'dental clinic' }, { enabled: true, alias: '' }), taken, new Date(2026, 11, 3))
      expect(t).not.toMatch(/I need to understand/)
      expect(t).not.toMatch(/Northbridge/)
      taken.push(t)
    }
    expect(new Set(taken).size).toBe(5)
    expect(taken[0]).toBe('Dental clinic: Patients miss 15% of dental appointments')
    expect(taken[4]).toBe('Dental clinic: Patients miss 15% of dental appointments (3 Dec)')
  })

  it('uses the alias you chose over the industry, and the name when Anonymize is off', () => {
    expect(clientProjectTitle({ clientName: 'Northbridge Dental', problem: 'No-shows.', industry: 'dental clinic' }, { enabled: true, alias: 'Clinic A' })).toBe('Clinic A: No-shows')
    expect(clientProjectTitle({ clientName: 'Northbridge Dental', problem: 'No-shows.', industry: 'dental clinic' }, { enabled: false })).toBe('Northbridge Dental: No-shows')
    expect(clientProjectTitle({ clientName: '', problem: 'No-shows.', industry: 'dental clinic' })).toBe('Dental clinic: No-shows')
    // Not said twice when the problem starts with who it is about.
    expect(clientProjectTitle({ clientName: 'Northbridge Dental', problem: 'Northbridge Dental has 15% no-shows.' }, { enabled: true, alias: '' })).toBe('The client has 15% no-shows')
    expect(clientProjectTitle({ clientName: 'Northbridge Dental', problem: 'Northbridge Dental has 15% no-shows.' })).toBe('Northbridge Dental has 15% no-shows')
  })

  it('a unique name adds a date only on a clash, then a number', () => {
    const d = new Date(2026, 11, 3)
    expect(uniqueName('Gym churn', ['Other'], d)).toBe('Gym churn')
    expect(uniqueName('Gym churn', ['gym churn'], d)).toBe('Gym churn (3 Dec)')
    expect(uniqueName('Gym churn', ['Gym churn', 'Gym churn (3 Dec)'], d)).toBe('Gym churn (3 Dec) 2')
  })
})

describe('Anonymize (CD-14, test 6)', () => {
  it('a title made with Anonymize on never holds the name, even inside the problem', () => {
    const t = clientProjectTitle({ clientName: 'Northwind', problem: 'Patients keep phoning Northwind about refills.' }, { enabled: true, alias: '' })
    expect(t).toBe('The client: Patients keep phoning the client about refills')
  })
  const on = client({ clientName: 'Northwind', problemYours: 'Northwind patients call a lot. At Northwind\'s stores, staff answer.' }, {}, { enabled: true, alias: '' })

  it('masks the name, whole words and any case, keeping possessives; capitalised at a sentence start', () => {
    expect(maskClient('northwind patients call. Northwind\'s staff answer; Northwinds is another firm.', on))
      .toBe('The client patients call. The client\'s staff answer; Northwinds is another firm.')
    expect(maskClient('Ask Northwind.', on)).toBe('Ask the client.')
  })

  it('uses your alias, and does nothing when off', () => {
    expect(maskClient('Ask Northwind.', { ...on, anonymize: { enabled: true, alias: 'Retailer A' } })).toBe('Ask Retailer A.')
    expect(maskClient('Ask Northwind.', { ...on, anonymize: { enabled: false } })).toBe('Ask Northwind.')
    expect(aliasOf({ ...on, anonymize: null })).toBeNull()
  })

  it('a masked copy has no trace of the name in any text field, and the title is masked too', () => {
    const it = { ...on, title: 'Northwind: patients call', stage1: { what: 'At NORTHWIND, calls pile up.' } }
    const masked = maskItem(it)
    expect(JSON.stringify(masked).toLowerCase()).not.toContain('northwind')
    expect(masked.clientProfile.clientName).toBe('the client')
    expect(projectTitle(it)).toBe('The client: patients call')
    expect(it.clientProfile.clientName).toBe('Northwind')                  // the original is untouched
  })
})

describe('Agent .0 in a client project (CD-18)', () => {
  const item = { id: 'c', projectMode: 'client_discovery', title: 'Northwind: slow refills', clientProfile: { clientName: 'Northwind', problemYours: 'Refills at Northwind are slow.' }, anonymize: { enabled: true, alias: '' } }
  const chat = () => (async function* () { yield '' })()

  it('refuses idea actions and Do it for me; only moving between phases is offered', async () => {
    const run = await respond({ text: '/run', item, chat, manifest })
    expect(run.proposals).toEqual([])
    expect(run.refusals[0]).toMatchObject({ action: 'runAnalysis' })
    const doit = await respond({ text: '/do research this', item, chat, manifest })
    expect(doit.doit).toBeUndefined()
    const { messages } = buildCopilotMessages({ question: 'what next?', item, phase: 'frame', manifest })
    const all = messages.map((m) => m.content).join('\n')
    expect(all).toMatch(/Actions: navigate \{to: frame/)
    expect(all).not.toMatch(/updateField/)
    expect(all).not.toMatch(/Northwind/)
    expect(all).toMatch(/The client: slow refills/)
  })

  // User, 2026-12-09: "Agent .0 should be able to improve or shorten the statement."
  it('/improve proposes a shorter statement to apply; nothing changes until you apply it', async () => {
    const long = { ...item, problemStatement: `Refills are slow. ${'Background notes. '.repeat(600)}` }
    const said = () => (async function* () { yield 'Patients wait two days for refills at a busy clinic.' })()
    const r = await respond({ text: '/improve', item: long, chat: said, manifest })
    expect(r.refusals).toEqual([])
    expect(r.proposals[0]).toMatchObject({ action: 'updateField', args: { field: 'problemStatement', value: 'Patients wait two days for refills at a busy clinic.' } })
    expect(r.text).toMatch(/the model read the first 8,000 characters/)
    expect(long.problemStatement.startsWith('Refills are slow.')).toBe(true)       // yours is untouched
    // Other fields stay yours alone.
    const other = await respond({ text: '/prd', item, chat: said, manifest })
    expect(other.proposals).toEqual([])
  })
})
