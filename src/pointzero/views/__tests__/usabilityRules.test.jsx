// Usability rules as checks (Client Discovery update §5.3 and test 12): each
// screen has one main heading (UX-1), at most one primary button (UX-10), and
// a name on every button and link (UX-5, UX-16). Known breaks are listed
// against their usability issue (docs/pointzero/usability/issues.md), so they
// cannot spread and the list says when one is fixed.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

const store = vi.hoisted(() => ({ items: [] }))
vi.mock('../../core/storage.js', async (orig) => ({ ...(await orig()), loadItems: vi.fn(async () => store.items.map((i) => structuredClone(i))), saveItem: vi.fn(async () => {}) }))
vi.mock('../../core/runner.js', () => ({ runSprint: vi.fn(async () => {}) }))
vi.mock('../../lib/llm/ollama.js', () => ({ streamChat: vi.fn(async function* () { yield 'text' }) }))
vi.mock('../../core/api.js', () => ({
  getProposalSettings: vi.fn(async () => ({ company: {}, rates: {} })), saveProposalSettings: vi.fn(async (x) => x),
  auditCopilot: vi.fn(async () => ({})), scoutIdeas: vi.fn(), guideHealth: vi.fn(async () => ({ items: [] })),
  researchSearch: vi.fn(), researchHealth: vi.fn(async () => ({ health: { ok: true } })), planResearch: vi.fn(),
  startResearch: vi.fn(), getResearchRun: vi.fn(), cancelResearch: vi.fn(), exportSprintPdf: vi.fn(),
  getResearchSettings: vi.fn(async () => ({ settings: { searxngUrl: 'http://127.0.0.1:8888', engines: [], freshMonths: 12, agingMonths: 36 } })), saveResearchSettings: vi.fn(), testResearch: vi.fn(),
  listAttachments: vi.fn(async () => ({ attachments: [] })), attachmentInfo: vi.fn(async () => ({ maxBytes: 20971520, types: [], ollamaRemote: false })), retrieveAttachments: vi.fn(async () => ({ passages: [], storedOnly: [] })),
  uploadAttachment: vi.fn(), setAttachmentPermission: vi.fn(), deleteAttachment: vi.fn(), attachmentLayout: vi.fn(async () => ({ kind: 'passages' })), attachmentText: vi.fn(async () => ({ passages: [] })), attachmentFile: vi.fn(),
  getCoverSettings: vi.fn(async () => ({ configured: false })), saveCoverSettings: vi.fn(), listCovers: vi.fn(async () => ({ covers: {} })), chooseCover: vi.fn(),
  getImageSettings: vi.fn(async () => ({ provider: 'cloudflare', model: '@cf/black-forest-labs/flux-1-schnell', models: { cloudflare: '@cf/black-forest-labs/flux-1-schnell' }, providers: [{ id: 'cloudflare', label: 'Cloudflare Workers AI', local: false, experimental: false, defaultModel: '@cf/black-forest-labs/flux-1-schnell', models: [] }], configured: false, local: false, cloudflare: { accountId: '', hasAccountId: false, hasToken: false, fromEnv: { accountId: false, apiToken: false } }, comfyuiUrl: '', pollinations: { hasToken: false }, dailyCap: 20 })),
  getImageQuota: vi.fn(async () => ({ used: 0, cap: 20, remaining: 20, resetsAt: '2026-12-03T00:00:00.000Z' })), saveImageSettings: vi.fn(), testImageProvider: vi.fn(), listSavedImages: vi.fn(async () => ({ images: [] })),
  listBackups: vi.fn(async () => ({ folder: 'C:/Users/me/.pointzero/backups', keep: 7, daily: true, lastBackupAt: null, backups: [] })), createBackup: vi.fn(), checkBackup: vi.fn(), restoreBackup: vi.fn(),
  getOutsideServices: vi.fn(async () => ({ services: [] })),
}))
vi.mock('../../lib/llm/health.js', () => ({ refreshHealth: vi.fn(async () => ({ state: 'ok' })), subscribeHealth: (fn) => { fn({ state: 'ok', model: 'qwen2.5:7b' }); return () => {} }, getHealth: () => ({ state: 'ok' }), listModels: vi.fn(async () => []), isThinkingModel: () => false }))

import HomeView from '../home/HomeView.jsx'
import IdeasView from '../ideas/IdeasView.jsx'
import SprintWorkspace from '../sprint/SprintWorkspace.jsx'
import ReviewRepository from '../review/ReviewRepository.jsx'
import { openReview, closeReview } from '../review/reviewHubStore.js'
import HelpView from '../help/HelpView.jsx'
import SettingsView from '../settings/SettingsView.jsx'
import NotFound from '../../NotFound.jsx'

const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const sprint = (extra = {}) => ({
  id: 's1', title: 'Gym churn', problemStatement: 'Independent gym owners lose members silently.', status: 'complete',
  followUpQuestions: 'Q1', problemDiscovery: 'A1', updatedAt: '2026-12-01T00:00:00Z',
  stage1: { what: 'x' }, stage2: [], stage3: [], stage4: [], stage6: { next30Days: ['a'] },
  stage5: { pillars: Object.fromEntries(NAMES.map((n) => [n, { score: 7, evidence: [] }])) },
  stageErrors: { stage1: null, stage2: null, stage3: null, stage4: null, stage5: null, stage6: null },
  ...extra,
})
const failed = () => sprint({ stage2: null, stageErrors: { stage1: null, stage2: 'truncated', stage3: null, stage4: null, stage5: null, stage6: null } })

/** Known breaks of a rule on a screen, with the usability issue that tracks each. Remove a line when its issue is fixed. */
const KNOWN = {}   // PZ-UX-001 fixed in D1: the header defers to the screen's own main action

function audit(root = document.body) {
  const visible = (e) => !e.closest('[hidden],[aria-hidden="true"],.sr-only')
  const controls = [...root.querySelectorAll('button, a[href]')].filter(visible)
  const named = (e) => (e.getAttribute('aria-label') || e.getAttribute('title') || e.textContent || '').trim()
  return {
    h1: [...root.querySelectorAll('h1')].filter(visible).length,
    primary: controls.filter((b) => /\bbg-action\b/.test(b.className) && /\btext-page\b/.test(b.className)).map(named),
    unnamed: controls.filter((b) => !named(b) && !b.getAttribute('aria-labelledby')).map((b) => b.outerHTML.slice(0, 80)),
  }
}

async function check(label, ready) {
  await ready()
  const a = audit()
  const known = KNOWN[label]
  expect(a.h1, `${label}: one main heading (UX-1)`).toBe(1)
  expect(a.unnamed, `${label}: every button and link has a name (UX-5)`).toEqual([])
  if (known?.primary) expect(a.primary.length, `${label}: known break ${known.issue}; when fixed, remove it from KNOWN`).toBe(known.primary)
  else expect(a.primary.length, `${label}: at most one primary button (UX-10): ${a.primary.join(', ')}`).toBeLessThanOrEqual(1)
}

const at = (path, element, route = '*') => render(<MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={element} /></Routes></MemoryRouter>)

beforeEach(() => { store.items = [] })

describe('usability rules on every screen', () => {
  it('New project', async () => { at('/', <HomeView />); await check('New project', () => screen.findByRole('heading', { level: 1 })) })
  it('Ideas', async () => { store.items = [sprint()]; at('/ideas', <IdeasView />); await check('Ideas', () => screen.findByRole('link', { name: 'Gym churn' })) })
  // Review is a modal over the page now (user, 2026-12-04), not a screen: it
  // is a named dialog, and says plainly when nothing is waiting.
  it('Review', async () => {
    openReview()
    at('/', <ReviewRepository />)
    expect(await screen.findByRole('dialog', { name: 'Review' })).toBeTruthy()
    expect(await screen.findByRole('heading', { name: 'Nothing is waiting for you' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Back to your work' })).toBeTruthy()
    closeReview()
  })
  it('Help', async () => { at('/help', <HelpView />); await check('Help', () => screen.findByLabelText('Search help')) })
  it('Settings', async () => { at('/settings', <SettingsView />); await check('Settings', () => screen.findByRole('heading', { name: 'Settings', level: 1 })) })
  it('Page not found', async () => { at('/nowhere', <NotFound />); await check('Page not found', () => screen.findByRole('heading', { level: 1 })) })

  for (const phase of ['define', 'analyse', 'decide', 'build']) {
    it(`Project: ${phase}`, async () => {
      store.items = [sprint()]
      at(`/sprints/s1?phase=${phase}`, <SprintWorkspace />, '/sprints/:id')
      await check(`Project: ${phase}`, () => screen.findByText('Gym churn', { selector: 'h1' }))
    })
  }

  it('Client project: frame', async () => {
    store.items = [{ id: 'c1', projectMode: 'client_discovery', status: 'draft', title: 'Northwind: slow refills', problemStatement: 'Repeat prescriptions are slow and patients keep calling.', clientProfile: { problemYours: 'Repeat prescriptions are slow and patients keep calling.' }, knownUnknown: {}, anonymize: { enabled: false, alias: '' } }]
    at('/sprints/c1?phase=frame', <SprintWorkspace />, '/sprints/:id')
    await check('Client project: frame', () => screen.findByText('Northwind: slow refills', { selector: 'h1' }))
  })

  it('Client project: hypotheses', async () => {
    store.items = [{ id: 'c1', projectMode: 'client_discovery', status: 'draft', title: 'Northwind: slow refills', problemStatement: 'Repeat prescriptions are slow and patients keep calling.', clientProfile: { problemYours: 'Repeat prescriptions are slow and patients keep calling.' }, knownUnknown: {}, anonymize: { enabled: false, alias: '' },
      hypotheses: [
        { id: 'h1', statement: 'We believe that store managers want fewer calls because calls interrupt dispensing.', type: 'stakeholder', basis: { kind: 'you' }, status: 'assumed', risk: 'high', origin: 'you', review: null },
        { id: 'h2', statement: 'We believe that patients would use a status page because they call to ask.', type: 'user', basis: { kind: 'model', fields: ['problemYours'] }, status: 'assumed', risk: null, origin: 'model', model: 'm', review: 'pending' },
      ] }]
    at('/sprints/c1?phase=validate', <SprintWorkspace />, '/sprints/:id')
    await check('Client project: hypotheses', () => screen.findByText('Northwind: slow refills', { selector: 'h1' }))
  })

  it('Client project: business', async () => {
    store.items = [{ id: 'c1', projectMode: 'client_discovery', status: 'draft', title: 'Northwind: slow refills', problemStatement: 'Repeat prescriptions are slow and patients keep calling.', clientProfile: { problemYours: 'Repeat prescriptions are slow and patients keep calling.' }, knownUnknown: {}, anonymize: { enabled: false, alias: '' },
      businessModel: [{ id: 'dx_1', kind: 'canvas', block: 'revenue', text: 'Most revenue comes from prescription fees.', basis: { kind: 'you' }, hypothesisIds: [], origin: 'you', review: null }],
      stakeholders: [{ id: 'dx_2', kind: 'stakeholders', text: 'Store managers', group: 'operator', influence: 'high', heard: 'no', basis: { kind: 'model' }, hypothesisIds: [], origin: 'model', model: 'm', review: 'pending' }] }]
    at('/sprints/c1?phase=business', <SprintWorkspace />, '/sprints/:id')
    await check('Client project: business', () => screen.findByText('Northwind: slow refills', { selector: 'h1' }))
  })

  it('Client project: users and intents', async () => {
    const e = (id, x) => ({ id, basis: { kind: 'you' }, hypothesisIds: [], origin: 'you', review: null, ...x })
    store.items = [{ id: 'c1', projectMode: 'client_discovery', status: 'draft', title: 'Northwind: slow refills', problemStatement: 'Repeat prescriptions are slow and patients keep calling.', clientProfile: { problemYours: 'Repeat prescriptions are slow and patients keep calling.' }, knownUnknown: {}, anonymize: { enabled: false, alias: '' },
      intents: [e('in_b', { kind: 'business', text: 'Fewer refill calls.', serves: [] }), e('in_u', { kind: 'user', text: 'see when my refill is ready', serves: ['in_b'] }), e('in_s', { kind: 'ui', screen: 'Refill status', text: 'See each refill', serves: ['in_u'] }), e('in_x', { kind: 'business', text: 'Grow online orders.', serves: [] })] }]
    at('/sprints/c1?phase=users', <SprintWorkspace />, '/sprints/:id')
    await check('Client project: users and intents', () => screen.findByText('Northwind: slow refills', { selector: 'h1' }))
  })

  it('Build, with a failed stage', async () => {
    store.items = [failed()]
    at('/sprints/s1?phase=build', <SprintWorkspace />, '/sprints/:id')
    await check('Build, with a failed stage', () => screen.findByText('Gym churn', { selector: 'h1' }))
  })
})
