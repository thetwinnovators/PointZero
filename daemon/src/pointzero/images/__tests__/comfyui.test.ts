// ComfyUI provider, with mocked HTTP: the workflow file and its placeholders,
// queue → poll history → fetch the image, errors, cancel, Test connection.

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ComfyUIProvider, fillWorkflow, DEFAULT_WORKFLOW, COMFYUI_WORKFLOW_FILE, COMFYUI_DEFAULT_MODEL } from '../comfyui.js'
import { ImageGenError } from '../provider.js'
import { providerFor } from '../registry.js'
import { ImageSettings } from '../settings.js'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
let home: string
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'pz-comfy-')) })

/** A ComfyUI that queues, is still running on the first poll, then has the image. */
function server(over: Partial<Record<'prompt' | 'history' | 'view', () => Response>> = {}) {
  let polls = 0
  return vi.fn(async (url: string, init: any = {}) => {
    const u = new URL(url)
    if (u.pathname === '/prompt') return over.prompt?.() ?? json({ prompt_id: 'run1', number: 1 })
    if (u.pathname === '/history/run1') {
      if (over.history) return over.history()
      return ++polls < 2 ? json({}) : json({ run1: { status: { status_str: 'success', completed: true }, outputs: { '9': { images: [{ filename: 'PointZero_00001_.png', subfolder: '', type: 'output' }] } } } })
    }
    if (u.pathname === '/view') return over.view?.() ?? new Response(PNG, { headers: { 'content-type': 'image/png' } })
    if (u.pathname === '/interrupt') return json({})
    return json({ error: `unexpected ${init.method ?? 'GET'} ${u.pathname}` }, 404)
  })
}
const provider = (f: any, extra: Record<string, unknown> = {}) => new ComfyUIProvider({ baseUrl: 'http://127.0.0.1:8188/', home, local: true, fetchImpl: f, pollMs: 1, ...extra })

describe('ComfyUIProvider', () => {
  it('fills placeholders in the parsed workflow, keeping numbers as numbers and text as text', () => {
    const g: any = fillWorkflow(DEFAULT_WORKFLOW, { prompt: 'a "quoted" {{seed}} shop', negative_prompt: '', width: 1024, height: 576, steps: 25, seed: 9, model: 'm.safetensors' })
    expect(g['5'].inputs).toMatchObject({ width: 1024, height: 576 })
    expect(g['3'].inputs).toMatchObject({ seed: 9, steps: 25 })
    expect(g['6'].inputs.text).toBe('a "quoted" {{seed}} shop')
    expect(g['4'].inputs.ckpt_name).toBe('m.safetensors')
    expect(fillWorkflow('size {{width}}x{{height}}', { width: 2, height: 3 })).toBe('size 2x3')
  })

  it('writes the editable workflow file once, queues it, polls the history and fetches the image', async () => {
    const f = server()
    const out = await provider(f).generate({ prompt: 'a small corner shop at night', width: 1024, height: 576, seed: 42 })
    expect(out).toMatchObject({ mimeType: 'image/png', model: COMFYUI_DEFAULT_MODEL, seed: 42 })
    expect(existsSync(join(home, COMFYUI_WORKFLOW_FILE))).toBe(true)
    const [url, init] = f.mock.calls[0] as any
    expect(url).toBe('http://127.0.0.1:8188/prompt')
    const body = JSON.parse(init.body)
    expect(body.client_id).toMatch(/^pointzero-/)
    expect(body.prompt['6'].inputs.text).toBe('a small corner shop at night')
    expect(body.prompt['5'].inputs).toMatchObject({ width: 1024, height: 576 })
    const view = f.mock.calls.map((c: any) => c[0]).find((u: string) => u.includes('/view'))
    expect(view).toBe('http://127.0.0.1:8188/view?filename=PointZero_00001_.png&subfolder=&type=output')
  })

  it('uses an edited workflow file, and says so when it is not JSON', async () => {
    const custom = { ...DEFAULT_WORKFLOW, '6': { class_type: 'CLIPTextEncode', inputs: { text: 'ink drawing, {{prompt}}', clip: ['4', 1] } } }
    writeFileSync(join(home, COMFYUI_WORKFLOW_FILE), JSON.stringify(custom))
    const f = server()
    await provider(f).generate({ prompt: 'a shop', seed: 1 })
    expect(JSON.parse((f.mock.calls[0] as any)[1].body).prompt['6'].inputs.text).toBe('ink drawing, a shop')
    writeFileSync(join(home, COMFYUI_WORKFLOW_FILE), '{ not json')
    await expect(provider(server()).generate({ prompt: 'a shop' })).rejects.toMatchObject({ kind: 'not-configured' })
    expect(readFileSync(join(home, COMFYUI_WORKFLOW_FILE), 'utf8')).toBe('{ not json')
  })

  it('names a missing model when ComfyUI refuses the workflow, and reports a failed run', async () => {
    const refused = server({ prompt: () => json({ error: { message: 'Prompt outputs failed validation' } }, 400) })
    await expect(provider(refused).generate({ prompt: 'x' })).rejects.toThrow(/sd_xl_base_1.0.safetensors/)
    const failed = server({ history: () => json({ run1: { status: { status_str: 'error', completed: false, messages: [['execution_error', { exception_message: 'CUDA out of memory' }]] }, outputs: {} } }) })
    await expect(provider(failed).generate({ prompt: 'x' })).rejects.toThrow(/CUDA out of memory/)
  })

  it('stops the run when cancelled, and when it is unreachable says so', async () => {
    const ctrl = new AbortController()
    const f = server({ history: () => { ctrl.abort(); return json({}) } })
    await expect(provider(f).generate({ prompt: 'x' }, ctrl.signal)).rejects.toMatchObject({ kind: 'cancelled' })
    expect(f.mock.calls.some((c: any) => String(c[0]).endsWith('/interrupt'))).toBe(true)
    const down = vi.fn(async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }) })
    const e = await provider(down).generate({ prompt: 'x' }).catch((x) => x)
    expect(e).toBeInstanceOf(ImageGenError)
    expect(e.kind).toBe('unreachable')
    expect(e.message).toMatch(/ComfyUI could not be reached \(ECONNREFUSED\)/)
  })

  it('Test connection reads system_stats and checks the checkpoint is installed', async () => {
    const f = vi.fn(async (url: string) => url.endsWith('/system_stats')
      ? json({ system: { comfyui_version: '0.3.60' } })
      : json({ CheckpointLoaderSimple: { input: { required: { ckpt_name: [['dreamshaper_8.safetensors']] } } } }))
    expect(await provider(f).testConnection()).toMatchObject({ ok: false, message: expect.stringMatching(/no checkpoint called sd_xl_base_1.0.safetensors.*dreamshaper_8/) })
    expect(await provider(f, { model: 'dreamshaper_8.safetensors' }).testConnection()).toMatchObject({ ok: true, message: expect.stringMatching(/ComfyUI 0.3.60 .*on this computer/) })
    const down = vi.fn(async () => { throw new TypeError('fetch failed') })
    expect((await provider(down).testConnection()).message).toMatch(/Is ComfyUI running\?/)
  })

  it('is local only on a loopback address (registry)', () => {
    const settings = new ImageSettings(home, {})
    settings.save({ provider: 'comfyui' } as any)
    expect(providerFor(settings.resolve(), { home }).local).toBe(true)
    settings.save({ comfyuiUrl: 'http://192.168.1.20:8188' } as any)
    const p = providerFor(settings.resolve(), { home })
    expect(p.id).toBe('comfyui')
    expect(p.local).toBe(false)
  })
})
