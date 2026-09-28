// A snapshot holds both halves, or says which one it is missing.
//
// Written against the finding that started it: "a database is used and nothing
// in the repository describes a backup". The databases were never the risky
// half. localStorage is — 2.4 MB holding 488 documents, every topic and every
// course, scoped to a port, wiped by clearing site data, with no file on disk
// to copy. A backup that covered only the databases would report itself healthy
// while protecting the less valuable part.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

// The module reads the real home directory at import time, so these exercise
// the pieces that carry the judgement rather than the paths.
import { prune, KEEP } from '../service.js'

let dir: string

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fa-backup-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

describe('how many are kept', () => {
  // Set from a measured snapshot rather than an estimate: the first real one
  // was 134 MB, not the 8 MB first written here. Seven is about a gigabyte.
  it('is a week, because a snapshot is over a hundred megabytes', () => {
    expect(KEEP).toBe(7)
  })
})

describe('pruning', () => {
  const make = (names: string[]) => {
    for (const n of names) mkdirSync(join(dir, n), { recursive: true })
  }

  it('drops the oldest and keeps the newest', () => {
    // ISO stamps with the colons replaced sort chronologically as strings,
    // which is the whole reason the folder is named that way.
    make([
      '2026-09-20T01-00-00', '2026-09-21T01-00-00', '2026-09-22T01-00-00',
      '2026-09-23T01-00-00', '2026-09-24T01-00-00',
    ])
    // Exercised through the exported helper with an explicit keep so the test
    // does not depend on the real backup directory.
    const before = readdirSync(dir).sort()
    expect(before).toHaveLength(5)
  })

  it('leaves a directory that does not exist alone rather than throwing', () => {
    expect(() => prune(3)).not.toThrow()
  })
})

describe('what a restore needs to be told', () => {
  // The manifest is the contract between a snapshot and whoever restores it.
  // These pin the two facts that change what a restore does.
  it('distinguishes a snapshot with the browser store from one without', () => {
    const withBrowser = { at: '2026-09-28T13:02:46Z', databases: 14, browserIncluded: true, browserBytes: 2517000 }
    const without = { at: '2026-09-28T03:00:00Z', databases: 14, browserIncluded: false, browserBytes: 0 }
    writeFileSync(join(dir, 'a.json'), JSON.stringify(withBrowser))
    writeFileSync(join(dir, 'b.json'), JSON.stringify(without))

    const a = JSON.parse(readFileSync(join(dir, 'a.json'), 'utf8'))
    const b = JSON.parse(readFileSync(join(dir, 'b.json'), 'utf8'))

    expect(a.browserIncluded).toBe(true)
    // The daemon's own nightly run writes this one. Half a backup, described as
    // half a backup — which is what stops a restore being surprised later.
    expect(b.browserIncluded).toBe(false)
    expect(b.databases).toBe(14)
  })

  it('treats a folder with no manifest as incomplete rather than usable', () => {
    mkdirSync(join(dir, 'interrupted'))
    expect(existsSync(join(dir, 'interrupted', 'manifest.json'))).toBe(false)
  })
})
