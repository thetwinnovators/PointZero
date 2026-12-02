// Phase 5e, part 2: trust levels, teach-back replay, and the cursor's path.
import { describe, it, expect, beforeEach } from 'vitest'
import { manifest } from '../../manifest/index.js'
import { taskFor, buildPlan, trustLevel, validTrust, alwaysAsks, provisionalByTrust, replayTour, TRUST_LEVELS } from '../copilot/doit.js'
import { getTrustSetting, setTrustSetting } from '../copilot/trustSetting.js'
import { humanPath, moveDuration, easeInOutSine } from '../../views/copilot/cursorMotion.js'

const task = taskFor(manifest)
const known = { problem: { value: 'Independent gym owners lose members in the first 90 days', origin: 'user' }, targetUser: { value: 'gym owners', origin: 'user' }, geography: { value: 'UK', origin: 'user' }, goal: { value: 'Decide whether to build', origin: 'user' }, webResearch: { value: 'Yes', origin: 'user' } }

describe('trust levels', () => {
  beforeEach(() => { localStorage.clear() })

  it('offers the four levels, with Automatic as the default', () => {
    expect(TRUST_LEVELS.map((t) => t.id)).toEqual(['auto', 'strict', 'gates', 'risky'])
    expect(getTrustSetting()).toBe('auto')
    expect(validTrust('nonsense')).toBe('auto')
  })

  it('Automatic is strict for the first three runs, then decision points; a chosen level wins', () => {
    expect(trustLevel(0)).toBe('strict')
    expect(trustLevel(3)).toBe('gates')
    expect(trustLevel(0, 'risky')).toBe('risky')
    expect(trustLevel(9, 'strict')).toBe('strict')
  })

  it('remembers the setting in this browser', () => {
    setTrustSetting('risky')
    expect(getTrustSetting()).toBe('risky')
  })

  it('"Ask only for risky steps" lets only the soft approvals go ahead; every hard and human gate still asks', () => {
    const p = buildPlan(task, known, { trust: 'risky', trustSetting: 'risky' })
    const soft = p.steps.filter((s) => s.gate?.class === 'soft').map((s) => s.id)
    expect(soft).toEqual(['approve-statement', 'approve-discovery'])
    for (const s of p.steps) {
      if (s.gate) expect(s.approval).toBe(true)
      expect(s.provisionalByTrust).toBe(!!s.gate && !alwaysAsks(s.gate))
    }
    expect(p.steps.filter((s) => s.provisionalByTrust).map((s) => s.id)).toEqual(soft)
    expect(p.trustSetting).toBe('risky')
  })

  it('no other level skips any gate', () => {
    for (const trust of ['strict', 'gates']) {
      expect(buildPlan(task, known, { trust }).steps.some((s) => s.provisionalByTrust)).toBe(false)
    }
    expect(provisionalByTrust({ gate: { id: 'start-run', class: 'hard' } }, 'risky')).toBe(false)
    expect(provisionalByTrust({ gate: { id: 'confirm-evidence', class: 'human' } }, 'risky')).toBe(false)
  })
})

describe('replay as a guided tour', () => {
  const steps = buildPlan(task, known, { trust: 'gates' }).steps
  const session = (overrides) => ({ id: 'ds_1', sprintId: 'vf_1', steps: steps.map((s) => ({ ...s, status: 'done', result: `${s.label}: done` })), ...overrides })

  it('walks each step on its control, opening the page it happened on, and says how to do it yourself', () => {
    const t = replayTour(session(), manifest.components)
    expect(t.id).toBe('replay.ds_1')
    const byAnchor = Object.fromEntries(t.steps.map((x) => [x.anchor, x]))
    expect(byAnchor['home.composer.start'].route).toBe('/')
    expect(byAnchor['analyse.run.start'].route).toBe('/sprints/vf_1?phase=analyse')
    expect(byAnchor['build.export.pdf'].route).toBe('/sprints/vf_1?phase=build')
    expect(t.steps.every((x) => /To do it yourself: /.test(x.text))).toBe(true)
  })

  it('leaves out steps that did not happen, and project steps when no project was made', () => {
    const s = session()
    s.steps = s.steps.map((x, i) => (i > 2 ? { ...x, status: 'pending' } : x))
    expect(replayTour(s, manifest.components).steps).toHaveLength(3)
    expect(replayTour({ ...session(), sprintId: null }, manifest.components).steps.every((x) => x.route === '/')).toBe(true)
    expect(replayTour({ id: 'x', steps: [] }, manifest.components)).toBeNull()
  })

  it('says when a step used a provisional draft or is waiting in Review', () => {
    const s = session()
    s.steps = s.steps.map((x) => (x.id === 'approve-statement' ? { ...x, provisional: true } : x.id === 'export-report' ? { ...x, status: 'queued' } : x))
    const t = replayTour(s, manifest.components)
    expect(t.steps.find((x) => /Approve/.test(x.text) && /provisionally/.test(x.text))).toBeTruthy()
    expect(t.steps.find((x) => x.anchor === 'build.export.pdf').text).toMatch(/Waiting for your decision in Review/)
  })
})

describe('the cursor path', () => {
  it('starts and ends exactly on its points, with soft ends', () => {
    const p = humanPath({ x: 0, y: 0 }, { x: 400, y: 200 })
    expect(p(0)).toEqual({ x: 0, y: 0 })
    expect(p(1)).toEqual({ x: 400, y: 200 })
    expect(easeInOutSine(0.05)).toBeLessThan(0.01)       // slow start
    expect(1 - easeInOutSine(0.95)).toBeLessThan(0.01)   // slow landing
  })

  it('moves steadily: no step jumps, and it never passes its target', () => {
    const to = { x: 600, y: 300 }
    const p = humanPath({ x: 20, y: 20 }, to, 0.6)
    let last = p(0)
    let maxJump = 0
    for (let i = 1; i <= 60; i++) {
      const q = p(i / 60)
      maxJump = Math.max(maxJump, Math.hypot(q.x - last.x, q.y - last.y))
      expect(q.x).toBeLessThanOrEqual(to.x + 0.001)
      last = q
    }
    expect(maxJump).toBeLessThan(30)   // ~670 px over 60 frames, no lurch
  })

  it('takes longer for longer moves, within the speed setting, and no time with motion off', () => {
    expect(moveDuration(800, 650)).toBeGreaterThan(moveDuration(60, 650))
    expect(moveDuration(5000, 650)).toBe(650)
    expect(moveDuration(800, 0)).toBe(0)
  })
})
