// daemon/src/integrations/poschi/venture/store.ts
//
// The last venture run, kept so the page can show it without re-running.
//
// Separate from the analyses store because the two have different lifetimes: an
// analysis is a reading of a checkout at a moment, and a venture run is a state
// of an accumulating signal store. Overwriting one when the other runs would
// make a report look fresher than it is.

import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import type { VentureReport } from './analyse.js'

const FILE = 'poschi-venture.json'

export interface StoredVenture extends VentureReport {
  /** The checkout the run was told about, for the report's provenance line. */
  root: string
}

export function writeStoredVenture(configDir: string, stored: StoredVenture): void {
  const target = join(configDir, FILE)
  const tmp = `${target}.tmp`
  writeFileSync(tmp, JSON.stringify(stored), 'utf8')
  renameSync(tmp, target)
}

export function readStoredVenture(configDir: string): StoredVenture | null {
  try {
    return JSON.parse(readFileSync(join(configDir, FILE), 'utf8')) as StoredVenture
  } catch {
    // Absent and unreadable are the same to a caller that has nothing to show,
    // and the route says "not run yet" rather than inventing an empty run.
    return null
  }
}
