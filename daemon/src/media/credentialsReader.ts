// daemon/src/media/credentialsReader.ts
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir as getHomedir } from 'node:os'

export interface HiggsfieldCreds {
  keyId: string
  keySecret: string
}

export interface FalCreds {
  key: string
}

export interface MediaCredentials {
  higgsfield?: HiggsfieldCreds
  falai?: FalCreds
}

export function readMediaCredentials(homeDir?: string): MediaCredentials {
  const basePath = homeDir ?? getHomedir()
  const credPath = join(basePath, '.flowagent', 'connections.json')
  if (!existsSync(credPath)) return {}
  try {
    const raw = JSON.parse(readFileSync(credPath, 'utf8'))
    const result: MediaCredentials = {}
    if (raw?.higgsfield?.keyId && raw?.higgsfield?.keySecret) {
      result.higgsfield = { keyId: raw.higgsfield.keyId, keySecret: raw.higgsfield.keySecret }
    }
    // Accept both 'falai' and legacy 'fal' key names
    const falRaw = raw?.falai ?? raw?.fal
    if (falRaw?.key) {
      result.falai = { key: falRaw.key }
    }
    return result
  } catch {
    return {}
  }
}
