// daemon/src/envConfig.ts
// Single loader for all API keys and secrets from env.json at the project root.
// Falls back to process.env for values not present in the file (CI / Docker).
import { readFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
// daemon/src/ → daemon/ → project root
const PROJECT_ROOT = join(__dirname, '..', '..')
export const ENV_JSON_PATH = join(PROJECT_ROOT, 'env.json')

let _cache: Record<string, string> | null = null

export async function loadEnvConfig(): Promise<Record<string, string>> {
  if (_cache) return _cache
  try {
    const raw = await readFile(ENV_JSON_PATH, 'utf-8')
    const parsed = JSON.parse(raw)
    // Strip comment keys and coerce all values to strings
    _cache = Object.fromEntries(
      Object.entries(parsed)
        .filter(([k]) => !k.startsWith('_'))
        .map(([k, v]) => [k, String(v ?? '')])
    )
    return _cache
  } catch {
    _cache = {}
    return _cache
  }
}

/** Read a single key — env.json wins, process.env is the fallback. */
export async function getEnv(key: string): Promise<string | undefined> {
  const config = await loadEnvConfig()
  const val = config[key]
  if (val !== undefined && val !== '') return val
  return process.env[key]
}

/** Invalidate the cache so the next call re-reads the file (used after UI saves new credentials). */
export function invalidateEnvCache(): void {
  _cache = null
}
