// daemon/src/pointzero/outside.ts: "Leaves this computer" (roadmap 0c, F-3b).
//
// Every service that can send something off this computer, in one list, each
// with its current state, worked out from the same settings the services
// themselves read. Read-only: each service is still turned on or off in its
// own place.
//
//   GET /api/outside   { services: OutsideService[] }

import type Database from 'better-sqlite3'
import type { FastifyInstance } from 'fastify'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { SPEECH_MODEL } from './speech/models.js'

export interface OutsideService {
  id: 'model' | 'research' | 'covers' | 'images' | 'tailnet' | 'speech'
  name: string
  on: boolean
  state: string
  sends: string
  /** The Settings card where it is changed; null when it is not changed in Settings. */
  settingsId: string | null
}

export interface OutsideInputs {
  db: Database.Database
  home: string
  ollamaUrl: string
  coversConfigured: () => boolean
  images: () => { provider: string; local: boolean; configured: boolean; providers: Array<{ id: string; label: string }> }
  tailnet: string | null
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function outsideServices(o: OutsideInputs): OutsideService[] {
  const modelHost = (() => { try { return new URL(o.ollamaUrl).hostname } catch { return '' } })()
  const modelRemote = !LOOPBACK.has(modelHost)
  const researchProjects = (o.db.prepare(`SELECT COUNT(*) AS n FROM sprints
    WHERE json_valid(research_settings_json) AND json_extract(research_settings_json, '$.enabled') = 1`).get() as { n: number }).n
  const covers = o.coversConfigured()
  const img = o.images()
  const imgLabel = img.providers.find((p) => p.id === img.provider)?.label ?? img.provider
  const imagesOut = img.configured && !img.local
  const speechHere = existsSync(join(o.home, 'models', ...SPEECH_MODEL.split('/')))

  return [
    {
      id: 'model', name: 'The model', on: modelRemote,
      state: modelRemote ? `On: the model runs on another computer (${modelHost})` : 'Off: the model runs on this computer',
      sends: 'Prompts with your project text, for every analysis and every Agent .0 answer.',
      settingsId: 'settings-model',
    },
    {
      id: 'research', name: 'Web research', on: researchProjects > 0,
      state: researchProjects > 0 ? `On for ${plural(researchProjects, 'project', 'projects')}` : 'Off: no project has it on',
      sends: 'Your search queries, through your SearXNG service, to the search engines it uses.',
      settingsId: 'settings-research',
    },
    {
      id: 'covers', name: 'Card photos', on: covers,
      state: covers ? 'On: an Unsplash key is saved' : 'Off: no Unsplash key',
      sends: 'Two to four generic words for each project, to Unsplash. The photos load from Unsplash.',
      settingsId: 'settings-covers',
    },
    {
      id: 'images', name: 'Image generation', on: imagesOut,
      state: imagesOut ? `On: ${imgLabel}` : img.configured ? `Off: ${imgLabel} runs on this computer` : `Off: ${imgLabel} is not set up`,
      sends: 'The description of each image you approve, to the provider. Nothing is sent until you select Generate.',
      settingsId: 'settings-images',
    },
    {
      id: 'tailnet', name: 'Your other devices', on: !!o.tailnet,
      state: o.tailnet ? `On: paired devices on your Tailscale network can open PointZero at ${o.tailnet}` : 'Off: only this computer can open PointZero',
      sends: 'Your projects, to your own paired devices over Tailscale; to no one else. It is set where PointZero is started.',
      settingsId: null,
    },
    {
      id: 'speech', name: 'Dictation model', on: !speechHere,
      state: speechHere ? 'Off: the speech model is already on this computer' : 'Once: downloaded from huggingface.co the first time you dictate',
      sends: 'Nothing of yours: it only downloads the model. Your voice stays on this computer.',
      settingsId: null,
    },
  ]
}

export function registerOutsideRoutes(api: FastifyInstance, o: OutsideInputs, requireAuth: (req: any, reply: any) => boolean): void {
  api.get('/outside', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { services: outsideServices(o) }
  })
}
