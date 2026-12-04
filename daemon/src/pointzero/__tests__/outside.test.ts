// "Leaves this computer": every outside service in one list, with the state
// its own settings give it.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { outsideServices, type OutsideInputs } from '../outside.js'
import { SprintService } from '../sprints/service.js'
import { SPEECH_MODEL } from '../speech/models.js'

let tmp: string, svc: SprintService
const providers = [{ id: 'cloudflare', label: 'Cloudflare Workers AI' }, { id: 'comfyui', label: 'ComfyUI' }]
const base = (): OutsideInputs => ({
  db: svc.db, home: tmp, ollamaUrl: 'http://127.0.0.1:11434', tailnet: null,
  coversConfigured: () => false,
  images: () => ({ provider: 'cloudflare', local: false, configured: false, providers }),
})
const byId = (o: OutsideInputs) => Object.fromEntries(outsideServices(o).map((s) => [s.id, s]))

beforeEach(() => { tmp = mkdtempSync(join(tmpdir(), 'pz-outside-')); svc = new SprintService(join(tmp, 'pz.db')) })
afterEach(() => { svc.close(); rmSync(tmp, { recursive: true, force: true }) })

describe('Leaves this computer', () => {
  it('lists every outside service, all off on a fresh install except the one-time speech download', () => {
    const s = byId(base())
    expect(Object.keys(s)).toEqual(['model', 'research', 'covers', 'images', 'tailnet', 'speech'])
    expect(Object.values(s).filter((x) => x.on).map((x) => x.id)).toEqual(['speech'])
    expect(s['images']!.state).toBe('Off: Cloudflare Workers AI is not set up')
    for (const x of Object.values(s)) expect(x.sends.length).toBeGreaterThan(10)
  })

  it('shows each as on from its own settings', () => {
    svc.upsertItem({ id: 'vf_a', title: 'A', problemStatement: 'p', status: 'partial', researchSettings: { enabled: true } } as any)
    svc.upsertItem({ id: 'vf_b', title: 'B', problemStatement: 'p', status: 'partial', researchSettings: { enabled: false } } as any)
    mkdirSync(join(tmp, 'models', ...SPEECH_MODEL.split('/')), { recursive: true })
    const s = byId({
      ...base(), ollamaUrl: 'http://192.168.1.20:11434', tailnet: '100.64.0.5',
      coversConfigured: () => true,
      images: () => ({ provider: 'cloudflare', local: false, configured: true, providers }),
    })
    expect(s['model']).toMatchObject({ on: true, state: expect.stringContaining('192.168.1.20') })
    expect(s['research']).toMatchObject({ on: true, state: 'On for 1 project' })
    expect(s['covers']!.on).toBe(true)
    expect(s['images']).toMatchObject({ on: true, state: 'On: Cloudflare Workers AI' })
    expect(s['tailnet']).toMatchObject({ on: true, settingsId: null })
    expect(s['speech']!.on).toBe(false)
  })

  it('a local image generator does not leave the computer', () => {
    const s = byId({ ...base(), images: () => ({ provider: 'comfyui', local: true, configured: true, providers }) })
    expect(s['images']).toMatchObject({ on: false, state: 'Off: ComfyUI runs on this computer' })
  })
})
