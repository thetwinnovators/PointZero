// pointzero-allow-retired-names
//   The server imports the previous product's sprints before serving.

import { it, expect } from 'vitest'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPointZeroServer } from '../../server.js'
import { FIXTURE, ROWS } from './makeLegacyFixture.js'

it('a fresh server imports legacy sprints before its first request, once', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'pz-startup-'))
  const legacy = join(tmp, 'legacy.db')
  copyFileSync(FIXTURE, legacy)
  const opts = { port: 5180, home: join(tmp, 'home'), dbPath: join(tmp, 'pz.db'), dist: join(tmp, 'none'), legacyDbPath: legacy, ideaScoutSchedule: false }
  try {
    const first = await createPointZeroServer(opts)
    expect(first.legacyImport).toMatchObject({ state: 'imported', imported: ROWS.length })
    const H = { host: 'localhost:5180', authorization: `Bearer ${first.token}` }
    const r = await first.app.inject({ method: 'GET', url: '/api/sprints', headers: H })
    expect(r.json().items.map((i: any) => i.id).sort()).toEqual(ROWS.map((x) => x.id).sort())
    await first.app.close()

    const second = await createPointZeroServer(opts)
    expect(second.legacyImport?.state).toBe('already-imported')
    await second.app.close()
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})
