// The pre-launch checklist, and the four ways it was wrong before it shipped.
//
// Every case in "not from a word" is a finding this file actually produced
// against a real repository, at the severity stated, about something the
// project does not do. They are here because the same mistake has now been made
// in four different analysers, and it is always the same shape: a gate matching
// an ordinary English word rather than a thing the code does.

import { describe, it, expect } from 'vitest'
import {
  errorStabilityChecks, telemetryChecks, qualityChecks, monetizationChecks,
  seoChecks, journeyChecks, competitiveChecks, complianceChecks, securityChecks,
} from '../launchChecks.js'

const f = (path: string, text: string) => ({ path, text })
const ids = (found: Array<{ id: string }>) => found.map((x) => x.id)

describe('a check fires on what is missing', () => {
  it('reports no llms.txt, and stops once there is one', () => {
    expect(ids(seoChecks([f('index.html', '<html></html>')]))).toContain('LX-SEO-001')
    expect(ids(seoChecks([f('index.html', '<html></html>'), f('llms.txt', '# Thing')])))
      .not.toContain('LX-SEO-001')
  })

  it('reports a canonical that never changes, and accepts one that does', () => {
    const stat = [f('index.html', '<link rel="canonical" href="https://x.com">')]
    expect(ids(seoChecks(stat))).toContain('LX-SEO-005')

    const dyn = [...stat, f('src/seo.ts', "el.setAttribute('href', origin + location.pathname) // canonical")]
    expect(ids(seoChecks(dyn))).not.toContain('LX-SEO-005')
  })

  it('says nothing about a canonical that does not exist — the SEO section already does', () => {
    expect(ids(seoChecks([f('index.html', '<html></html>')]))).not.toContain('LX-SEO-005')
  })

  it('reports network calls with no failure path', () => {
    expect(ids(errorStabilityChecks([f('src/a.ts', 'await fetch("/api/x")')])))
      .toContain('LX-ERR-001')
    expect(ids(errorStabilityChecks([f('src/a.ts', 'try { await fetch("/api/x") } catch (e) { show(e) }')])))
      .not.toContain('LX-ERR-001')
  })

  it('reports a timer with no teardown, and accepts an effect that cleans up', () => {
    expect(ids(errorStabilityChecks([f('src/a.ts', 'setInterval(tick, 1000)')])))
      .toContain('LX-ERR-002')
    expect(ids(errorStabilityChecks([
      f('src/a.ts', 'setInterval(tick, 1000)'),
      f('src/b.ts', 'useEffect(() => { const t = setInterval(tick, 1) ; return () => clearInterval(t) })'),
    ]))).not.toContain('LX-ERR-002')
  })

  it('reports source maps enabled in a production build', () => {
    expect(ids(securityChecks([f('vite.config.ts', 'export default { build: { sourcemap: true } }')])))
      .toContain('LX-SEC-002')
  })

  it('reports a payment integration with no lifecycle webhook', () => {
    const paying = [f('src/pay.ts', "import Stripe from 'stripe'\nconst s = new Stripe(key)")]
    expect(ids(monetizationChecks(paying))).toContain('LX-MON-001')
    expect(ids(monetizationChecks([...paying,
      f('src/hook.ts', "if (event.type === 'customer.subscription.deleted') revoke()")])))
      .not.toContain('LX-MON-001')
  })
})

// ── A word is not a thing the code does ─────────────────────────────────────
describe('not from a word', () => {
  // Reported at HIGH severity: "payment is taken and nothing listens for a
  // subscription ending". The project's only `stripe` was a string in an array
  // of package names inside a build script.
  it('does not read a package name in a string array as a payment integration', () => {
    const build = f('script/build.ts', 'const ext = ["multer", "stripe", "passport", "openai"]')
    expect(ids(monetizationChecks([build]))).not.toContain('LX-MON-001')
  })

  // Reported at MEDIUM: "input is sent to an external AI model and no
  // disclosure was found", from the same string array.
  it('does not read a package name in a string array as an AI integration', () => {
    const build = f('script/build.ts', 'const ext = ["multer", "openai", "passport"]')
    expect(ids(complianceChecks([build]))).not.toContain('LX-CMP-102')
  })

  it('does read a real import of one', () => {
    expect(ids(complianceChecks([f('src/ai.ts', "import OpenAI from 'openai'\nconst c = new OpenAI()")])))
      .toContain('LX-CMP-102')
  })

  // Reported at HIGH: "paid features are gated in the interface and no
  // server-side check was found". The matches were "your plan tier" in help
  // text, "Free tier highlighted" in a preview string, and "Sentry offers a
  // generous free tier" in a tutorial.
  it('does not read the word "tier" in prose as a paid feature gate', () => {
    const prose = f('src/help.tsx', 'Project storage depends on your plan tier — Free tier is 5 projects.')
    expect(ids(monetizationChecks([prose]))).not.toContain('LX-MON-002')
  })

  // A release toggle is not something anybody paid for.
  it('does not read a feature flag as a paid entitlement', () => {
    const flags = f('src/admin.ts', "const enabled = await getFlag('feature_flag_new_editor')")
    expect(ids(monetizationChecks([flags]))).not.toContain('LX-MON-002')
  })

  it('does read a real entitlement gated only in the browser', () => {
    const ui = f('src/Page.tsx', 'if (user.isPro) return <Export />')
    expect(ids(monetizationChecks([ui]))).toContain('LX-MON-002')
  })

  it('does not report it when the server checks the same thing', () => {
    expect(ids(monetizationChecks([
      f('src/Page.tsx', 'if (user.isPro) return <Export />'),
      f('server/api/export.ts', 'if (!user.isPro) return forbidden()'),
    ]))).not.toContain('LX-MON-002')
  })

  // Reported: "no product analytics integration was found", on a codebase
  // calling its own trackPlatformEvent() thirteen times.
  it('recognises a tracker the product wrote itself', () => {
    expect(ids(telemetryChecks([f('src/a.ts', "trackPlatformEvent('signed_up', id)")])))
      .not.toContain('LX-TEL-001')
  })

  it('still reports a product with no tracking of any kind', () => {
    expect(ids(telemetryChecks([f('src/a.ts', 'export const a = 1')]))).toContain('LX-TEL-001')
  })
})

describe('what a check says about itself', () => {
  const [one] = seoChecks([f('index.html', '<html></html>')])

  it('names what it looked for, so a reader can check the call', () => {
    expect(one!.because).toMatch(/Looked for/)
    expect(one!.because).toMatch(/llms\.txt/)
  })

  it('is marked as an absence, which a stale checkout invalidates', () => {
    expect(one!.isAbsence).toBe(true)
  })

  it('never claims more confidence than an absence supports', () => {
    for (const c of [...seoChecks([f('a.html', '')]), ...telemetryChecks([f('a.ts', 'x')])]) {
      expect(c.confidence).toBe('indicated')
    }
  })

  it('says nothing at all about an empty repository', () => {
    // No code, so nothing to be missing from. Every check that fires here would
    // be a finding about a product that does not exist.
    const empty = [f('README.md', '# nothing')]
    const all = [
      ...errorStabilityChecks(empty), ...qualityChecks(empty), ...monetizationChecks(empty),
      ...journeyChecks(empty), ...securityChecks(empty), ...complianceChecks(empty),
    ]
    expect(ids(all)).toEqual([])
  })
})

describe('what counts as documenting the environment', () => {
  const readsEnv = f('src/lib/db.ts', 'export const url = import.meta.env.VITE_SUPABASE_URL')

  it('fires when nothing documents the variables', () => {
    expect(ids(qualityChecks([readsEnv]))).toContain('LX-QUA-001')
  })

  it('accepts the three conventional names', () => {
    for (const name of ['.env.example', '.env.sample', '.env.template']) {
      expect(ids(qualityChecks([readsEnv, f(name, 'VITE_SUPABASE_URL=')])), name)
        .not.toContain('LX-QUA-001')
    }
  })

  // ── The one that was wrong on a real repository ──
  //
  // POSCHI keeps `.env.prod.local.example`, so the exact-name match found
  // nothing and the report said no example file existed. Projects name these
  // per environment all the time.
  it('accepts an example named for an environment', () => {
    expect(ids(qualityChecks([readsEnv, f('.env.prod.local.example', 'VITE_SUPABASE_URL=')])))
      .not.toContain('LX-QUA-001')
  })

  // A typed manifest tells the next person what to set as well as a sample file
  // does, and in a TypeScript project the compiler checks it.
  it('accepts a typed environment declaration', () => {
    const decl = f('src/vite-env.d.ts', 'interface ImportMetaEnv {\n  readonly VITE_SUPABASE_URL: string\n}')
    expect(ids(qualityChecks([readsEnv, decl]))).not.toContain('LX-QUA-001')
  })

  // Not every file with "env" in the name is a manifest of what to set.
  it('is not satisfied by an ordinary file mentioning the environment', () => {
    expect(ids(qualityChecks([readsEnv, f('src/environment.ts', 'export const mode = "dev"')])))
      .toContain('LX-QUA-001')
  })
})
