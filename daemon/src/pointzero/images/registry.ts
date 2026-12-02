// daemon/src/pointzero/images/registry.ts — the provider the settings name.
// The one place that knows the provider classes; everything else asks here.

import type { ImageGenerationProvider } from './provider.js'
import type { ResolvedSettings } from './settings.js'
import { CloudflareWorkersAIProvider } from './cloudflare.js'
import { ComfyUIProvider } from './comfyui.js'
import { PollinationsProvider } from './pollinations.js'
import { isLoopback } from './settings.js'

export interface RegistryOptions { fetchImpl?: typeof fetch; home: string }

export function providerFor(s: ResolvedSettings, o: RegistryOptions): ImageGenerationProvider {
  const fetchImpl = o.fetchImpl ? { fetchImpl: o.fetchImpl } : {}
  switch (s.provider) {
    case 'comfyui':
      return new ComfyUIProvider({ baseUrl: s.comfyuiUrl, model: s.model, home: o.home, local: isLoopback(s.comfyuiUrl), ...fetchImpl })
    case 'pollinations':
      return new PollinationsProvider({ ...(s.pollinationsToken ? { token: s.pollinationsToken } : {}), model: s.model, ...fetchImpl })
    case 'cloudflare':
    default:
      return new CloudflareWorkersAIProvider({ accountId: s.cloudflare.accountId, apiToken: s.cloudflare.apiToken, model: s.model, ...(o.fetchImpl ? { fetchImpl: o.fetchImpl } : {}) })
  }
}
