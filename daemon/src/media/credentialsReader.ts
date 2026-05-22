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
  const path = join(basePath, '.flowmap', 'connections.json')
  if (!existsSync(path)) return {}
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8'))
    const result: MediaCredentials = {}
    if (raw?.higgsfield?.keyId && raw?.higgsfield?.keySecret) {
      result.higgsfield = { keyId: raw.higgsfield.keyId, keySecret: raw.higgsfield.keySecret }
    }
    if (raw?.falai?.key) {
      result.falai = { key: raw.falai.key }
    }
    return result
  } catch {
    return {}
  }
}
