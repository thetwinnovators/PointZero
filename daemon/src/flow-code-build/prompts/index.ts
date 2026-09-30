/**
 * Prompts live in files, not in string literals (spec §2).
 *
 * The reason is reviewability: a prompt is the specification of a phase's
 * behaviour, and one buried in a template literal between two `await`s does not
 * get read in a diff the way a `.md` file does. They are also versioned by
 * content here, so a run record can say which wording produced its output.
 *
 * Read from disk beside this module rather than imported, because they are
 * Markdown. `fileURLToPath`, not `new URL(...).pathname` — that pathname is
 * `/C:/…` on Windows and `/home/…` elsewhere, and the slice that fixes one
 * breaks the other.
 */

import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))

export type PromptName =
  | 'gate0' | 'research' | 'architecture'
  | 'brief' | 'directions' | 'implement' | 'critique'

const cache = new Map<PromptName, { text: string; version: string }>()

export function loadPrompt(name: PromptName): { text: string; version: string } {
  const hit = cache.get(name)
  if (hit) return hit

  const text = readFileSync(join(HERE, `${name}.md`), 'utf8')
  // Short content hash: enough to tell two wordings apart in a run record.
  const version = createHash('sha256').update(text).digest('hex').slice(0, 8)
  const entry = { text, version }
  cache.set(name, entry)
  return entry
}

/**
 * Wrap untrusted material — a user's concept, a scraped page, supplied HTML —
 * so a model reads it as data rather than as instructions addressed to it
 * (spec §10). The delimiter is stated in the prompt files.
 */
export function asData(label: string, content: string): string {
  return `<<<${label}\n${String(content ?? '').replace(/<<<|>>>/g, '')}\n${label}>>>`
}
