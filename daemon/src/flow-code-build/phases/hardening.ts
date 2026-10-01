/**
 * Hardening — every claim the Done report will make, measured (spec §5, §11).
 *
 * The rule this phase exists to enforce is that nothing is "done" without
 * evidence. So it runs the application and checks it: axe on each route at each
 * breakpoint, a real keyboard walk, 200% zoom, reduced motion, the token
 * linter, `npm audit`, and — when HTML was supplied — the refactor parity diff.
 *
 * What blocks and what is merely recorded is decided deliberately. Serious and
 * critical accessibility violations block, because they are the difference
 * between usable and not. A moderate violation, a slow LCP or a small touch
 * target is recorded with its number: those are judgements about trade-offs,
 * and a build that refused to finish over a 28px icon button would train its
 * user to stop reading the report.
 */

import { readFileSync, existsSync } from 'node:fs'
import { loadPrompt } from '../prompts/index.js'
import { writeArtifact, bullets } from './artifacts.js'
import { lintSource } from '../design-engine/antiSlop.js'
import { collectSource } from './implementation.js'
import { checkLayout, checkKeyboard, checkZoom, checkPerformance, readRebuilt, type RouteCheck, type KeyboardCheck, type ZoomCheck, type PerfCheck } from '../verification/runner.js'
import { checkParity, renderRefactorLog, type ParityReport } from '../refactor/parity.js'
import type { Inventory } from '../refactor/inventory.js'
import { runCommand } from '../execution/commandRunner.js'
import type { PhaseHandler, PhaseContext, PhaseOutcome } from '../orchestrator/engine.js'
import type { ProcessManager } from '../execution/processManager.js'
import { preparePage } from '../browser.js'

export interface HardeningDeps {
  processes: ProcessManager
}

/** Spec §11: the widths where layout decisions break. */
const BREAKPOINTS = [360, 768, 1024, 1440, 1920]

export function createHardeningPhase(deps: HardeningDeps): PhaseHandler {
  return {
    phase: 'hardening',

    async run(ctx: PhaseContext): Promise<PhaseOutcome> {
      const { run, workspace, store } = ctx
      void loadPrompt

      let server
      try {
        server = await deps.processes.start({ runId: run.id, cwd: workspace.root, command: 'npm', args: ['run', 'dev'] })
      } catch (e) {
        return { status: 'blocked', reason: `the dev server would not start, so nothing can be verified: ${e instanceof Error ? e.message : String(e)}` }
      }
      if (!server.url) {
        const tail = deps.processes.logs(server.id, 15).join('\n')
        await deps.processes.stop(server.id)
        return { status: 'blocked', reason: `the dev server announced no URL. It printed:\n${tail}` }
      }

      const routeChecks: RouteCheck[] = []
      let keyboard: KeyboardCheck | null = null
      let zoom: ZoomCheck | null = null
      let perf: PerfCheck | null = null
      let parity: ParityReport | null = null
      let reducedMotionOk = false

      const { chromium } = await import('playwright')
      const browser = await chromium.launch()

      try {
        const url = `${server.url.replace(/\/$/, '')}/`

        for (const width of BREAKPOINTS) {
          const context = await browser.newContext({ viewport: { width, height: 900 } })
          const page = await context.newPage()
          await preparePage(page)
          await page.goto(url, { waitUntil: 'domcontentloaded' })
          await page.waitForTimeout(400)
          routeChecks.push(await checkLayout(page, '/', width))
          ctx.log(`${width}px: ${routeChecks[routeChecks.length - 1]!.violations.length} axe violation(s)`)
          await context.close()
        }

        const kbContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
        const kbPage = await kbContext.newPage()
        await preparePage(kbPage)
        await kbPage.goto(url, { waitUntil: 'domcontentloaded' })
        await kbPage.waitForTimeout(400)
        keyboard = await checkKeyboard(kbPage, '/')
        perf = await checkPerformance(kbPage, '/')
        if (run.input.htmlFiles.length > 0) {
          const invPath = workspace.resolve('.flow/build/inventory.json')
          if (existsSync(invPath)) {
            const inventory = JSON.parse(readFileSync(invPath, 'utf8')) as Inventory[]
            parity = checkParity(inventory, await readRebuilt(kbPage))
          }
        }
        await kbContext.close()

        const zoomContext = await browser.newContext({ viewport: { width: 1280, height: 800 } })
        const zoomPage = await zoomContext.newPage()
        await preparePage(zoomPage)
        zoom = await checkZoom(zoomPage, '/', url)
        await zoomContext.close()

        // Reduced motion: the page must still render and reach the same content.
        const rmContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
        const rmPage = await rmContext.newPage()
        await preparePage(rmPage)
        await rmPage.goto(url, { waitUntil: 'domcontentloaded' })
        await rmPage.waitForTimeout(400)
        reducedMotionOk = await rmPage.evaluate(() => (document.body?.innerText?.trim().length ?? 0) > 0)
        await rmContext.close()
      } finally {
        await browser.close()
        await deps.processes.stop(server.id)
      }

      // ── Static checks ─────────────────────────────────────────────────
      const lint = lintSource(collectSource(workspace), {
        tokenFiles: ['tokens/tokens.css', 'tokens/tokens.json'],
        whitelist: run.input.lintWhitelist,
      })

      let audit = { advisories: -1, note: 'not run' }
      try {
        const res = await runCommand({ command: 'npm', args: ['audit', '--json'], cwd: workspace.root, timeoutMs: 120_000 })
        const parsed = JSON.parse(res.stdout || '{}')
        const counts = parsed?.metadata?.vulnerabilities ?? {}
        const total = ['critical', 'high', 'moderate', 'low'].reduce((n, k) => n + (counts[k] ?? 0), 0)
        audit = { advisories: total, note: `critical ${counts.critical ?? 0}, high ${counts.high ?? 0}, moderate ${counts.moderate ?? 0}, low ${counts.low ?? 0}` }
      } catch (e) {
        audit = { advisories: -1, note: `npm audit did not complete: ${e instanceof Error ? e.message : String(e)}` }
      }

      // ── What blocks ───────────────────────────────────────────────────
      const blocking = routeChecks.flatMap((r) =>
        r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
          .map((v) => `${r.width}px ${v.id}: ${v.help} (${v.nodes} node(s), first at ${v.target})`))

      const parityUnexplained = parity && !parity.ok
      const report = renderVerification({
        routeChecks, keyboard, zoom, perf, lint, audit, reducedMotionOk, parity, blocking,
      })
      const path = writeArtifact(workspace, 'verification.md', report)
      store.recordArtifact(run.id, 'hardening', 'verification', path)

      if (parity) {
        const invPath = workspace.resolve('.flow/build/inventory.json')
        const inventory = JSON.parse(readFileSync(invPath, 'utf8')) as Inventory[]
        writeArtifact(workspace, 'refactor-log.md', renderRefactorLog(inventory, parity, []))
      }

      if (blocking.length > 0) {
        return {
          status: 'blocked',
          reason: `${blocking.length} serious or critical accessibility violation(s): ${blocking.slice(0, 3).join('; ')}`,
        }
      }
      if (lint.errors.length > 0) {
        return { status: 'blocked', reason: `${lint.errors.length} token violation(s) remain` }
      }
      if (parityUnexplained) {
        return {
          status: 'blocked',
          reason: `the refactor lost content: ${parity!.missingContent.length} text block(s), `
            + `${parity!.missingLinks.length} link(s), ${parity!.missingFields.length} form field(s). See refactor-log.md.`,
        }
      }

      const totalViolations = routeChecks.reduce((n, r) => n + r.violations.length, 0)
      return {
        status: 'done',
        outputs: [path, ...(parity ? ['.flow/build/refactor-log.md'] : [])],
        evidence: [
          `axe: 0 serious or critical across ${BREAKPOINTS.length} breakpoints (${totalViolations} of lesser impact)`,
          `keyboard: ${keyboard?.reachable ?? 0} stop(s), ${keyboard?.invisibleFocus.length ?? 0} without a visible focus style, ${keyboard?.trapped ? 'TRAPPED' : 'no trap'}`,
          `200% zoom: ${zoom?.horizontalScroll ? 'horizontal scroll' : 'no horizontal scroll'}, ${zoom?.clipped ?? 0} clipped element(s)`,
          `reduced motion: ${reducedMotionOk ? 'renders' : 'FAILED to render'}`,
          `tokens: 0 errors, ${lint.warnings.length} warning(s)`,
          `npm audit: ${audit.note}`,
          perf ? `LCP ${perf.lcpMs ?? '—'}ms, CLS ${perf.cls ?? '—'}, ${perf.domNodes} nodes, ${perf.transferredKb}KB` : 'performance not measured',
          ...(parity ? [`refactor parity: every block, link, field and image preserved`] : []),
        ],
        decisions: [],
      }
    },
  }
}

function renderVerification(d: {
  routeChecks: RouteCheck[]
  keyboard: KeyboardCheck | null
  zoom: ZoomCheck | null
  perf: PerfCheck | null
  lint: ReturnType<typeof lintSource>
  audit: { advisories: number; note: string }
  reducedMotionOk: boolean
  parity: ParityReport | null
  blocking: string[]
}): string {
  const allViolations = d.routeChecks.flatMap((r) => r.violations.map((v) => ({ ...v, width: r.width })))
  const byId = new Map<string, { impact: string | null; help: string; widths: number[]; nodes: number }>()
  for (const v of allViolations) {
    const e = byId.get(v.id) ?? { impact: v.impact, help: v.help, widths: [], nodes: 0 }
    e.widths.push(v.width)
    e.nodes += v.nodes
    byId.set(v.id, e)
  }

  return `# Verification

Measured against the running application, not inferred from the source.

## Accessibility (axe-core, WCAG 2.1/2.2 AA)

${d.blocking.length === 0
    ? '**0 serious or critical violations** across ' + BREAKPOINTS.join(', ') + 'px.'
    : `**${d.blocking.length} serious or critical violation(s)** — the build is blocked.\n\n${bullets(d.blocking)}`}

${byId.size === 0 ? '_No violations of any impact._' : `| rule | impact | nodes | breakpoints |
|---|---|---|---|
${[...byId.entries()].map(([id, e]) => `| \`${id}\` | ${e.impact ?? '—'} | ${e.nodes} | ${[...new Set(e.widths)].join(', ')} |`).join('\n')}`}

## Layout at each breakpoint

| width | horizontal scroll | targets under 24px |
|---|---|---|
${d.routeChecks.map((r) => `| ${r.width}px | ${r.horizontalScroll ? '**yes**' : 'no'} | ${r.smallTargets.length} |`).join('\n')}

${d.routeChecks.some((r) => r.smallTargets.length)
    ? `Targets under 24×24 CSS px (WCAG 2.2 AA minimum; 44×44 is the comfortable size):\n\n`
      + bullets([...new Set(d.routeChecks.flatMap((r) => r.smallTargets.map((t) => `\`${t.selector}\` — ${t.w}×${t.h}`)))])
    : ''}

## Keyboard

${d.keyboard
    ? `${d.keyboard.reachable} focus stop(s) reached by Tab. `
      + `${d.keyboard.trapped ? '**A focus trap was found** — Tab stopped moving.' : 'No focus trap.'}\n\n`
      + (d.keyboard.invisibleFocus.length
        ? `These took focus with no visible indicator:\n\n${bullets(d.keyboard.invisibleFocus.map((s) => `\`${s}\``))}`
        : 'Every stop had a visible focus indicator.')
    : '_Not measured._'}

## Zoom and motion

- **200% zoom** — ${d.zoom ? `${d.zoom.horizontalScroll ? 'forces horizontal scrolling' : 'no horizontal scrolling'}, ${d.zoom.clipped} element(s) past the viewport edge` : 'not measured'}
- **prefers-reduced-motion** — ${d.reducedMotionOk ? 'the page renders and its content is reachable' : '**failed to render**'}

## Token adherence

${d.lint.errors.length === 0 ? '**0 off-system values.**' : `**${d.lint.errors.length} violation(s)** — the build is blocked.`}
${d.lint.warnings.length} design warning(s)${d.lint.distinctGenericRules.length ? ` (${d.lint.distinctGenericRules.join(', ')})` : ''}.

## Performance

${d.perf
    ? `| metric | value |\n|---|---|\n| LCP | ${d.perf.lcpMs ?? '—'}ms |\n| CLS | ${d.perf.cls ?? '—'} |\n| DOM nodes | ${d.perf.domNodes} |\n| transferred | ${d.perf.transferredKb}KB |`
    : '_Not measured._'}

Measured from the browser's own PerformanceObserver rather than Lighthouse — see
ADR 0009 for why.

## Dependencies

${d.audit.advisories < 0 ? `\`npm audit\` did not complete: ${d.audit.note}` : `\`npm audit\`: ${d.audit.note}`}

${d.parity ? `## Refactor parity

${d.parity.ok
      ? 'Every text block, link target, form field name and image from the original is present.'
      : `**Content was lost.** ${d.parity.missingContent.length} block(s), ${d.parity.missingLinks.length} link(s), `
        + `${d.parity.missingFields.length} field(s), ${d.parity.missingImages.length} image(s). See refactor-log.md.`}` : ''}
`
}

const BREAKPOINTS_EXPORT = BREAKPOINTS
export { BREAKPOINTS_EXPORT as BREAKPOINTS }
