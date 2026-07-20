// src/venture-flow/buildKit.test.js
// Deterministic pieces of the Build Kit: checklist derivation (incl. the
// FlowTask payload shape — scheduleType is REQUIRED by the daemon or the POST
// 400s, the old wf_notes_to_tasks bug), one-pager assembly, landing-page HTML
// finalization, and the localStorage kit-state fallback (used because the
// daemon PUT allowlist doesn't carry a buildKit field).
import { describe, it, expect, beforeEach } from 'vitest'
import {
  isBuildKitUnlocked,
  deriveLaunchChecklist, checklistTaskPayloads, createChecklistTasks, checklistToText,
  buildOnePagerMarkdown, buildLandingPagePayload, buildExperimentPlanPayload,
  finalizeLandingHtml, painSolutionPairs,
  loadKitState, saveKitState, KIT_STORAGE_KEY,
  ideaName, slugify,
} from './buildKit.js'

// ── Fixtures ──────────────────────────────────────────────────────────────────

function fullItem() {
  return {
    id: 'vf_test1',
    title: 'Fleet Fuel Tracker',
    conceptTitle: 'FuelPulse',
    problemStatement: 'Small trucking fleets lose money to untracked fuel spend.',
    shortSummary: 'Real-time fuel spend tracking for 5-50 truck fleets.',
    compositeScore: 72,
    wedge: 'TRUCKING',
    verdict: 'VALIDATE',
    verdictRationale: 'Composite 72 meets the BUILD bar, but scores carry no recorded evidence.',
    stage1: {
      who: { primary: 'Owner-operators running 5-50 trucks' },
      evidence: [
        { claim: 'Fuel is 30% of operating cost', source: 'ATRI 2024 report' },
        'Drivers report weekly reconciliation pain',
      ],
    },
    stage2: [
      { title: 'Untracked fuel card misuse', severity: 'high', description: 'Cards used for personal fills' },
      { title: 'Manual reconciliation', severity: 'medium', description: 'Hours in spreadsheets weekly' },
      { title: 'No per-truck visibility', severity: 'medium', description: 'Cannot compare truck efficiency' },
    ],
    stage3: [
      { title: 'Card-feed dashboard', pitch: 'Auto-ingest fuel card feeds', v1Scope: 'CSV import + per-truck rollup', successSignal: '5 fleets weekly-active' },
      { title: 'Anomaly alerts', pitch: 'Flag suspicious fills' },
    ],
    stage5: {
      pillars: { Desirability: { score: 8 }, Feasibility: { score: 7 } },
      scoreAudit: {
        mostUncertain: { name: 'Viability.WillingnessToPay', whatWouldResolveIt: 'Pre-sell to 3 fleets' },
      },
    },
    stage6: {
      conceptTitle: 'FuelPulse',
      shortSummary: 'Real-time fuel spend tracking for 5-50 truck fleets.',
      next30Days: [
        'Interview 10 fleet owners about fuel reconciliation',
        'Build a CSV-import prototype',
        'Pre-sell to 3 fleets at $99/mo',
      ],
      assumptions: ['Fleets will share fuel card data', 'Owners check dashboards weekly'],
    },
  }
}

beforeEach(() => {
  localStorage.clear()
})

// ── Unlock rule ───────────────────────────────────────────────────────────────

describe('isBuildKitUnlocked', () => {
  it('unlocks only for BUILD and VALIDATE', () => {
    expect(isBuildKitUnlocked('BUILD')).toBe(true)
    expect(isBuildKitUnlocked('VALIDATE')).toBe(true)
    expect(isBuildKitUnlocked('PARK')).toBe(false)
    expect(isBuildKitUnlocked('DROP')).toBe(false)
    expect(isBuildKitUnlocked(undefined)).toBe(false)
    expect(isBuildKitUnlocked(null)).toBe(false)
  })
})

// ── Checklist derivation ─────────────────────────────────────────────────────

describe('deriveLaunchChecklist', () => {
  it('produces 8-12 steps with titles and descriptions', () => {
    const steps = deriveLaunchChecklist(fullItem())
    expect(steps.length).toBeGreaterThanOrEqual(8)
    expect(steps.length).toBeLessThanOrEqual(12)
    for (const s of steps) {
      expect(typeof s.title).toBe('string')
      expect(s.title.length).toBeGreaterThan(0)
      expect(typeof s.description).toBe('string')
      expect(s.description.length).toBeGreaterThan(0)
    }
  })

  it('includes the sprint next30Days steps', () => {
    const steps = deriveLaunchChecklist(fullItem())
    const all = steps.map((s) => `${s.title} ${s.description}`).join('\n')
    expect(all).toContain('Interview 10 fleet owners')
    expect(all).toContain('Pre-sell to 3 fleets')
  })

  it('still yields at least 8 steps when the item has no stage data', () => {
    const steps = deriveLaunchChecklist({ id: 'x', title: 'Bare Idea' })
    expect(steps.length).toBeGreaterThanOrEqual(8)
    expect(steps.length).toBeLessThanOrEqual(12)
  })

  it('caps at 12 even with an oversized 30-day plan', () => {
    const item = fullItem()
    item.stage6.next30Days = Array.from({ length: 20 }, (_, i) => `Extra step number ${i + 1}`)
    expect(deriveLaunchChecklist(item).length).toBe(12)
  })
})

describe('checklistTaskPayloads — FlowTask payload shape', () => {
  it('every payload carries scheduleType manual (daemon 400s without it)', () => {
    const payloads = checklistTaskPayloads(fullItem())
    expect(payloads.length).toBeGreaterThanOrEqual(8)
    for (const p of payloads) {
      expect(p.scheduleType).toBe('manual')
      expect(typeof p.title).toBe('string')
      expect(p.title.length).toBeGreaterThan(0)
      expect(typeof p.description).toBe('string')
    }
  })

  it('prefixes every title with the idea name', () => {
    const payloads = checklistTaskPayloads(fullItem())
    for (const p of payloads) {
      expect(p.title.startsWith('[FuelPulse]')).toBe(true)
    }
  })

  it('falls back to item.title when conceptTitle is missing', () => {
    const item = fullItem()
    delete item.conceptTitle
    const payloads = checklistTaskPayloads(item)
    expect(payloads[0].title.startsWith('[Fleet Fuel Tracker]')).toBe(true)
  })
})

describe('createChecklistTasks', () => {
  it('creates every task through the injected api and reports counts', async () => {
    const calls = []
    const api = {
      createTask: async (payload) => {
        calls.push(payload)
        return { id: `task_${calls.length}` }
      },
    }
    const res = await createChecklistTasks(fullItem(), api)
    expect(res.error).toBeNull()
    expect(res.total).toBe(calls.length)
    expect(res.created).toBe(calls.length)
    expect(res.taskIds).toHaveLength(calls.length)
    // the wire payloads themselves carry scheduleType
    for (const c of calls) expect(c.scheduleType).toBe('manual')
  })

  it('stops at the first failure and reports the partial count + reason', async () => {
    let n = 0
    const api = {
      createTask: async () => {
        n += 1
        if (n === 3) throw new Error('flowtask /tasks: HTTP 502')
        return { id: `task_${n}` }
      },
    }
    const res = await createChecklistTasks(fullItem(), api)
    expect(res.created).toBe(2)
    expect(res.taskIds).toEqual(['task_1', 'task_2'])
    expect(res.error).toContain('HTTP 502')
    expect(res.total).toBeGreaterThanOrEqual(8)
  })
})

describe('checklistToText', () => {
  it('renders a numbered plain-text checklist for the copy fallback', () => {
    const text = checklistToText(fullItem())
    expect(text).toContain('FuelPulse — Launch checklist')
    expect(text).toMatch(/1\. /)
    expect(text).toMatch(/8\. /)
  })
})

// ── One-pager assembly ────────────────────────────────────────────────────────

describe('buildOnePagerMarkdown', () => {
  it('assembles pitch, verdict, rationale, evidence, assumptions and next steps', () => {
    const md = buildOnePagerMarkdown(fullItem())
    expect(md).toContain('# FuelPulse — One-Pager')
    expect(md).toContain('**Verdict:** VALIDATE')
    expect(md).toContain('Composite 72 meets the BUILD bar')
    expect(md).toContain('**Composite score:** 72 / 100')
    expect(md).toContain('## Pitch')
    expect(md).toContain('Real-time fuel spend tracking')
    expect(md).toContain('## Problem')
    expect(md).toContain('## Solution')
    expect(md).toContain('Card-feed dashboard')
    expect(md).toContain('**v1 scope:** CSV import + per-truck rollup')
    expect(md).toContain('## Evidence')
    expect(md).toContain('Fuel is 30% of operating cost')
    expect(md).toContain('_(source: ATRI 2024 report)_')
    expect(md).toContain('Drivers report weekly reconciliation pain')
    expect(md).toContain('## Riskiest assumptions')
    expect(md).toContain('Fleets will share fuel card data')
    expect(md).toContain('## Next 30 days')
    expect(md).toContain('1. Interview 10 fleet owners')
  })

  it('uses the passed verdictInfo over the stored one', () => {
    const md = buildOnePagerMarkdown(fullItem(), { verdict: 'BUILD', rationale: 'override' })
    expect(md).toContain('**Verdict:** BUILD — override')
  })

  it('degrades gracefully on a bare item — no empty sections, still valid', () => {
    const md = buildOnePagerMarkdown({ id: 'x', title: 'Bare', problemStatement: 'A problem.' })
    expect(md).toContain('# Bare — One-Pager')
    expect(md).toContain('## Problem')
    expect(md).not.toContain('## Evidence')
    expect(md).not.toContain('## Next 30 days')
    expect(md).not.toContain('undefined')
  })
})

// ── Landing page finalization ─────────────────────────────────────────────────

const GOOD_PAGE = '<!DOCTYPE html>\n<html><head><style>body{background:#0b0e14}</style></head><body><h1>Hi</h1><form id="fm-waitlist-form"><input id="fm-waitlist-email" type="email"><button>Join</button></form><p id="fm-waitlist-msg"></p><a id="fm-waitlist-mailto" href="#">email</a></body></html>'

describe('finalizeLandingHtml', () => {
  const item = fullItem()

  it('passes a clean document through and appends the waitlist handler once', () => {
    const out = finalizeLandingHtml(GOOD_PAGE, item)
    expect(out).not.toBeNull()
    expect(out.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(out.match(/<script>/g)).toHaveLength(1)
    expect(out).toContain('fm_waitlist_fuelpulse')       // localStorage key from the slug
    expect(out).toContain('WAITLIST CAPTURE')            // the honest hosting note
    expect(out).toContain('founder@example.com')         // mailto fallback placeholder
    // handler lands before </body>
    expect(out.indexOf('<script>')).toBeLessThan(out.indexOf('</body>'))
  })

  it('strips markdown fences and chatter around the document', () => {
    const raw = `Sure! Here is your page:\n\n\`\`\`html\n${GOOD_PAGE}\n\`\`\`\nLet me know if you need anything else!`
    const out = finalizeLandingHtml(raw, item)
    expect(out).not.toBeNull()
    expect(out.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(out.endsWith('</html>')).toBe(true)
    expect(out).not.toContain('```')
    expect(out).not.toContain('Sure!')
  })

  it('removes model-authored scripts so the deterministic handler is the only JS', () => {
    const withScript = GOOD_PAGE.replace('</body>', '<script src="https://evil.cdn/x.js"></script><script>alert(1)</script></body>')
    const out = finalizeLandingHtml(withScript, item)
    expect(out).not.toContain('evil.cdn')
    expect(out).not.toContain('alert(1)')
    expect(out.match(/<script>/g)).toHaveLength(1)   // only the appended handler
  })

  it('injects the fallback waitlist section when the model dropped the form', () => {
    const noForm = '<!DOCTYPE html><html><head></head><body><h1>Hi</h1></body></html>'
    const out = finalizeLandingHtml(noForm, item)
    expect(out).toContain('fm-waitlist-form')
    expect(out).toContain('fm-waitlist-email')
    expect(out).toContain('fm-waitlist-mailto')
  })

  it('returns null for output that is not an HTML document', () => {
    expect(finalizeLandingHtml('I could not generate the page, sorry.', item)).toBeNull()
    expect(finalizeLandingHtml('', item)).toBeNull()
    expect(finalizeLandingHtml(null, item)).toBeNull()
    expect(finalizeLandingHtml('<html>no body tag here</html>', item)).toBeNull()
  })
})

// ── LLM payload builders (shape only — generation itself is not tested) ──────

describe('LLM payload builders', () => {
  it('landing payload demands a strict HTML-only skeleton with the real content', () => {
    const { message, systemOverride } = buildLandingPagePayload(fullItem())
    expect(systemOverride.length).toBeGreaterThan(0)
    expect(message).toContain('FuelPulse')
    expect(message).toContain('<!DOCTYPE html>')
    expect(message).toContain('fm-waitlist-form')
    expect(message).toContain('Untracked fuel card misuse')     // pain from stage2
    expect(message).toContain('Card-feed dashboard')            // solution from stage3
    expect(message).toContain('Do NOT write any <script>')
  })

  it('pain→solution pairs always number exactly three, padded when sparse', () => {
    expect(painSolutionPairs(fullItem())).toHaveLength(3)
    const sparse = painSolutionPairs({ id: 'x', title: 'Bare' })
    expect(sparse).toHaveLength(3)
    for (const p of sparse) {
      expect(p.pain.length).toBeGreaterThan(0)
      expect(p.solution.length).toBeGreaterThan(0)
    }
  })

  it('experiment payload carries assumptions and the most uncertain score area', () => {
    const { message } = buildExperimentPlanPayload(fullItem())
    expect(message).toContain('Fleets will share fuel card data')
    expect(message).toContain('Viability.WillingnessToPay')
    expect(message).toContain('Pre-sell to 3 fleets')
    expect(message).toContain('Kill criterion')
  })
})

// ── Kit-state persistence (localStorage fallback) ─────────────────────────────

describe('kit state persistence', () => {
  it('returns null when nothing is stored', () => {
    expect(loadKitState('vf_nope')).toBeNull()
    expect(loadKitState(null)).toBeNull()
  })

  it('save → load round-trips and stamps generatedAt', () => {
    const saved = saveKitState('vf_a', { documents: ['doc_1'], tasksCreated: 3 })
    expect(saved.documents).toEqual(['doc_1'])
    expect(saved.tasksCreated).toBe(3)
    expect(typeof saved.generatedAt).toBe('string')
    const loaded = loadKitState('vf_a')
    expect(loaded).toEqual(saved)
  })

  it('merges artifacts per-key and preserves untouched top-level fields', () => {
    saveKitState('vf_b', { documents: ['doc_1'], tasksCreated: 2, artifacts: { onePager: { docId: 'doc_1' } } })
    const next = saveKitState('vf_b', { artifacts: { landingPage: { docId: 'doc_2', html: '<html/>' } } })
    expect(next.artifacts.onePager.docId).toBe('doc_1')       // earlier artifact kept
    expect(next.artifacts.landingPage.docId).toBe('doc_2')
    expect(next.documents).toEqual(['doc_1'])                 // not clobbered by artifact-only patch
    expect(next.tasksCreated).toBe(2)
  })

  it('keeps kits for different items separate', () => {
    saveKitState('vf_one', { tasksCreated: 1 })
    saveKitState('vf_two', { tasksCreated: 9 })
    expect(loadKitState('vf_one').tasksCreated).toBe(1)
    expect(loadKitState('vf_two').tasksCreated).toBe(9)
  })

  it('recovers from a corrupt storage blob', () => {
    localStorage.setItem(KIT_STORAGE_KEY, '{not json')
    expect(loadKitState('vf_c')).toBeNull()
    const saved = saveKitState('vf_c', { tasksCreated: 1 })
    expect(saved.tasksCreated).toBe(1)
    expect(loadKitState('vf_c').tasksCreated).toBe(1)
  })
})

// ── Helpers ───────────────────────────────────────────────────────────────────

describe('helpers', () => {
  it('ideaName prefers conceptTitle, falls back to title, then a default', () => {
    expect(ideaName(fullItem())).toBe('FuelPulse')
    expect(ideaName({ title: 'Only Title' })).toBe('Only Title')
    expect(ideaName({})).toBe('Untitled idea')
  })

  it('slugify produces a filesystem/localStorage-safe slug', () => {
    expect(slugify('FuelPulse')).toBe('fuelpulse')
    expect(slugify('  Fleet Fuel — Tracker!! ')).toBe('fleet-fuel-tracker')
    expect(slugify('')).toBe('idea')
  })
})
