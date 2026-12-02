// daemon/src/pointzero/images/comfyui.ts — ComfyUI, an image server you run
// yourself. On this computer (127.0.0.1, localhost) prompts never leave it.
//
//   POST {base}/prompt        { prompt: <workflow>, client_id }  → { prompt_id }
//   GET  {base}/history/{id}  until the run has outputs (or an error)
//   GET  {base}/view?filename&subfolder&type   the image
//   GET  {base}/system_stats  Test connection
//
// The workflow is ComfyUI's API format ("Save (API Format)" in ComfyUI) and
// lives in <home>/images-comfyui-workflow.json, made from a plain SD txt2img
// graph the first time it is needed. Edit it to change the graph; these
// placeholders are filled in, as whole values or inside text:
//   {{prompt}} {{negative_prompt}} {{width}} {{height}} {{steps}} {{seed}} {{model}}
// They are filled into the parsed JSON, never pasted into its text, so a
// prompt cannot change the graph.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  type GenerateInput, type GeneratedImage, type ImageGenerationProvider,
  ImageGenError, kindForStatus, sniffImage, fetchWithTimeout, errorDetail, randomSeed,
} from './provider.js'

export const COMFYUI_DEFAULT_MODEL = 'sd_xl_base_1.0.safetensors'
export const COMFYUI_WORKFLOW_FILE = 'images-comfyui-workflow.json'

/** A plain text-to-image graph for an SD or SDXL checkpoint. */
export const DEFAULT_WORKFLOW = {
  '3': { class_type: 'KSampler', inputs: { seed: '{{seed}}', steps: '{{steps}}', cfg: 7, sampler_name: 'euler', scheduler: 'normal', denoise: 1, model: ['4', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0] } },
  '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: '{{model}}' } },
  '5': { class_type: 'EmptyLatentImage', inputs: { width: '{{width}}', height: '{{height}}', batch_size: 1 } },
  '6': { class_type: 'CLIPTextEncode', inputs: { text: '{{prompt}}', clip: ['4', 1] } },
  '7': { class_type: 'CLIPTextEncode', inputs: { text: '{{negative_prompt}}', clip: ['4', 1] } },
  '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
  '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'PointZero', images: ['8', 0] } },
}

/** The workflow with its placeholders filled; whole-value placeholders keep their type. */
export function fillWorkflow(node: unknown, values: Record<string, string | number>): unknown {
  if (typeof node === 'string') {
    const whole = /^\{\{(\w+)\}\}$/.exec(node)
    if (whole && whole[1]! in values) return values[whole[1]!]
    return node.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in values ? String(values[k]) : m))
  }
  if (Array.isArray(node)) return node.map((n) => fillWorkflow(n, values))
  if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, fillWorkflow(v, values)]))
  return node
}

export interface ComfyUIOptions {
  baseUrl: string
  model?: string
  /** PointZero's folder, where the workflow file lives. */
  home: string
  local: boolean
  fetchImpl?: typeof fetch
  timeoutMs?: number
  pollMs?: number
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) { reject(new ImageGenError('cancelled', 'Cancelled.')); return }
  const t = setTimeout(resolve, ms)
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new ImageGenError('cancelled', 'Cancelled.')) }, { once: true })
})

export class ComfyUIProvider implements ImageGenerationProvider {
  readonly id = 'comfyui'
  readonly local: boolean
  readonly model: string
  private readonly base: string
  private readonly doFetch: typeof fetch
  private readonly timeoutMs: number
  private readonly pollMs: number

  constructor(private readonly o: ComfyUIOptions) {
    this.base = o.baseUrl.replace(/\/+$/, '')
    this.local = o.local
    this.model = (o.model ?? '').trim() || COMFYUI_DEFAULT_MODEL
    this.doFetch = o.fetchImpl ?? fetch
    this.timeoutMs = o.timeoutMs ?? 300_000
    this.pollMs = o.pollMs ?? 1000
  }

  /** The workflow file, made from the default graph the first time. */
  workflow(): unknown {
    const file = join(this.o.home, COMFYUI_WORKFLOW_FILE)
    if (!existsSync(file)) writeFileSync(file, JSON.stringify(DEFAULT_WORKFLOW, null, 2) + '\n')
    try { return JSON.parse(readFileSync(file, 'utf8')) } catch {
      throw new ImageGenError('not-configured', `${COMFYUI_WORKFLOW_FILE} in PointZero's folder is not valid JSON. Fix it, or delete it to get the default graph back.`)
    }
  }

  private async call(path: string, init: RequestInit, signal?: AbortSignal, timeoutMs = 30_000): Promise<Response> {
    return fetchWithTimeout(this.doFetch, `${this.base}${path}`, init, timeoutMs, signal, 'ComfyUI')
  }

  async generate(input: GenerateInput, signal?: AbortSignal): Promise<GeneratedImage> {
    const seed = input.seed ?? randomSeed()
    const graph = fillWorkflow(this.workflow(), {
      prompt: input.prompt, negative_prompt: input.negativePrompt ?? '',
      width: input.width ?? 1024, height: input.height ?? 1024, steps: input.steps ?? 25, seed, model: this.model,
    })
    const started = Date.now()
    const res = await this.call('/prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: graph, client_id: `pointzero-${randomUUID()}` }) }, signal)
    if (!res.ok) {
      const detail = await errorDetail(res)
      const kind = res.status === 400 ? 'bad-request' : kindForStatus(res.status)
      throw new ImageGenError(kind, res.status === 400
        ? `ComfyUI did not accept the workflow${detail ? `: ${detail}` : ''}. Check that the model “${this.model}” is installed and that ${COMFYUI_WORKFLOW_FILE} is in API format.`
        : `ComfyUI answered ${res.status}${detail ? `: ${detail}` : '.'}`)
    }
    const id = String(((await res.json().catch(() => ({}))) as any)?.prompt_id ?? '')
    if (!id) throw new ImageGenError('transient', 'ComfyUI did not say which run it started.')

    try {
      for (;;) {
        if (Date.now() - started > this.timeoutMs) throw new ImageGenError('transient', `ComfyUI did not finish within ${Math.round(this.timeoutMs / 1000)} seconds.`)
        await sleep(this.pollMs, signal)
        const h = await this.call(`/history/${encodeURIComponent(id)}`, {}, signal)
        if (!h.ok) throw new ImageGenError(kindForStatus(h.status), `ComfyUI answered ${h.status} while making the image.`)
        const run = ((await h.json().catch(() => ({}))) as any)?.[id]
        if (!run) continue
        if (run.status?.status_str === 'error') {
          const msg = (run.status?.messages ?? []).find((m: any) => m?.[0] === 'execution_error')?.[1]?.exception_message
          throw new ImageGenError('bad-request', `ComfyUI could not run the workflow${msg ? `: ${String(msg).slice(0, 200)}` : '.'}`)
        }
        const image = Object.values(run.outputs ?? {}).flatMap((o: any) => o?.images ?? []).find((i: any) => i?.filename) as any
        if (!image) {
          if (run.status?.completed) throw new ImageGenError('bad-request', `The workflow finished without an image. ${COMFYUI_WORKFLOW_FILE} needs a SaveImage node.`)
          continue
        }
        const q = new URLSearchParams({ filename: String(image.filename), subfolder: String(image.subfolder ?? ''), type: String(image.type ?? 'output') })
        const v = await this.call(`/view?${q}`, {}, signal, 60_000)
        if (!v.ok) throw new ImageGenError(kindForStatus(v.status), `ComfyUI answered ${v.status} for the image.`)
        const bytes = Buffer.from(await v.arrayBuffer())
        const mimeType = sniffImage(bytes)
        if (!mimeType) throw new ImageGenError('transient', 'ComfyUI\'s answer was not an image.')
        return { bytes, mimeType, model: this.model, seed }
      }
    } catch (e) {
      // Cancelled or failed: stop the run so ComfyUI does not go on working for nothing.
      if (e instanceof ImageGenError && (e.kind === 'cancelled' || e.kind === 'transient')) {
        await this.call('/interrupt', { method: 'POST' }, undefined, 5000).catch(() => null)
      }
      throw e
    }
  }

  async testConnection(signal?: AbortSignal): Promise<{ ok: boolean; message: string }> {
    try {
      const res = await this.call('/system_stats', {}, signal, 10_000)
      if (!res.ok) return { ok: false, message: `ComfyUI answered ${res.status} at ${this.base}.` }
      const j: any = await res.json().catch(() => ({}))
      const version = j?.system?.comfyui_version ? ` ${j.system.comfyui_version}` : ''
      let models: string[] = []
      try {
        const info = await this.call('/object_info/CheckpointLoaderSimple', {}, signal, 10_000)
        if (info.ok) models = ((await info.json()) as any)?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] ?? []
      } catch { /* older ComfyUI: skip the model check */ }
      if (models.length && !models.includes(this.model)) {
        return { ok: false, message: `ComfyUI${version} answers, but has no checkpoint called ${this.model}. It has: ${models.slice(0, 5).join(', ')}${models.length > 5 ? ', …' : ''}.` }
      }
      return { ok: true, message: `Connected to ComfyUI${version} at ${this.base}${this.local ? ', on this computer' : ''}. Model: ${this.model}.` }
    } catch (e: any) {
      return { ok: false, message: `${e?.message ?? e} Is ComfyUI running?` }
    }
  }
}
