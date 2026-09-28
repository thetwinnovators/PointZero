// The renderer, run the way the daemon runs it.
//
// ── Why this test spawns a process ───────────────────────────────────────────
//
// Vitest and the daemon do not compile this code the same way, and the
// difference is not cosmetic. The daemon runs through tsx, which uses esbuild,
// which preserves function names by wrapping every named function in a
// `__name(fn, "name")` call and defining `__name` once per module. A function
// passed to `page.evaluate` is serialized and executed in the BROWSER, where
// that module scope does not exist.
//
// So `repaginate` threw "__name is not defined" on its first line, every time,
// in production — while the entire suite passed. The live export returned a 500
// and the report it was asked for never rendered. Nothing that ran under vitest
// could have caught it, because vitest injects no such helper.
//
// This test therefore does the only thing that reproduces the daemon: it runs
// the renderer under tsx, in its own process, and checks that a PDF comes out.
// It is slower than every other test here. It is also the only one standing
// between this file and a repeat of a bug that made the feature dead on
// arrival while looking completely healthy.

import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REPORT_WITH_EVERYTHING } from './fixtures.js'

const SCRIPT = `
import { readFileSync, writeFileSync } from 'node:fs'
import { renderReportPdf } from '../pdf.js'
import { closeHtmlPdfBrowser } from '../htmlPdf.js'

const report = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const r = await renderReportPdf(report)
if (!r.ok) {
  console.log('REFUSED ' + JSON.stringify(r.rejections))
} else {
  writeFileSync(process.argv[3], r.bytes)
  console.log('PAGES ' + r.pages)
}
await closeHtmlPdfBrowser()
`

describe('rendering under the daemon\'s own compiler', () => {
  it('produces a PDF when run through tsx, not only under vitest', () => {
    const dir = mkdtempSync(join(tmpdir(), 'poschi-tsx-'))
    // Inside the source tree: tsx has to resolve the renderer's imports the way
    // the daemon does, and a script in the OS temp directory would not.
    // `fileURLToPath`, not `.pathname`: on Windows the pathname is `/C:/…` and
    // stripping the leading slash is right, but on any other platform it is
    // `/app/…` and stripping it makes the path relative to wherever the process
    // happens to be. That is why this test only ever passed on Windows.
    const here = fileURLToPath(new URL('.', import.meta.url))
    const scriptPath = join(here, 'tsx-render.probe.mts')
    const reportPath = join(dir, 'report.json')
    const outPath = join(dir, 'out.pdf')

    try {
      writeFileSync(scriptPath, SCRIPT)
      writeFileSync(reportPath, JSON.stringify(REPORT_WITH_EVERYTHING()))
      // tsx's CLI through node, which is exactly how the daemon's launcher
      // starts it. Spawning `npx.cmd` instead fails with EINVAL on Windows,
      // and would be a second thing between this test and what it is testing.
      const tsxCli = join(here, '..', '..', '..', '..', '..', 'node_modules', 'tsx', 'dist', 'cli.mjs')
      const out = execFileSync(
        process.execPath,
        [tsxCli, scriptPath, reportPath, outPath],
        { encoding: 'utf8', timeout: 240_000, cwd: here, stdio: ['ignore', 'pipe', 'pipe'] },
      )
      expect(out, out).toContain('PAGES ')
      expect(existsSync(outPath)).toBe(true)
      expect(Number(out.match(/PAGES (\d+)/)?.[1])).toBeGreaterThan(3)
    } finally {
      rmSync(scriptPath, { force: true })
      rmSync(dir, { recursive: true, force: true })
    }
  }, 300_000)
})
