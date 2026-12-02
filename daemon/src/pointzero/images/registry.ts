// daemon/src/pointzero/images/registry.ts — the provider the settings name.
// The one place that knows the provider classes; everything else asks here.

import type { ImageGenerationProvider } from './provider.js'
import type { ResolvedSettings } from './settings.js'
import { CloudflareWorkersAIProvider } from './cloudflare.js'

export interface RegistryOptions { fetchImpl?: typeof fetch; home: string }

export function providerFor(s: ResolvedSettings, o: RegistryOptions): ImageGenerationProvider {
  switch (s.provider) {
    case 'cloudflare':
    default:
      return new CloudflareWorkersAIProvider({ accountId: s.cloudflare.accountId, apiToken: s.cloudflare.apiToken, model: s.model, ...(o.fetchImpl ? { fetchImpl: o.fetchImpl } : {}) })
  }
}
