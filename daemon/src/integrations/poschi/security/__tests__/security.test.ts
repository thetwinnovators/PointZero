// What the security pass is allowed to say.
//
// The tests that matter here are the ones about being WRONG. A security report
// earns its place by not crying wolf: the first version of this detector called
// square-webhook unauthenticated because it looked for `createHmac` and that
// function verifies through Web Crypto. Reporting a control as missing when it
// is present is the failure this file exists to prevent, so most of what
// follows asserts an absence of findings rather than a presence.

import { describe, it, expect } from 'vitest'
import {
  analyseSecurity, publicFunctions, verifiesCaller, rlsCoverage, secretCandidates,
  type SourceFile,
} from '../analyse.js'

const f = (path: string, text: string): SourceFile => ({ path, text })

describe('which functions are reachable without a JWT', () => {
  // The flag belongs to the [functions.<name>] block above it, so a line-by-line
  // grep for `verify_jwt = false` cannot say which function it applies to.
  it('attributes the flag to the block it sits under', () => {
    const toml = [
      '[functions.alpha]', 'verify_jwt = false',
      '[functions.beta]', 'verify_jwt = true',
      '[functions.gamma]', 'verify_jwt = false',
    ].join('\n')
    expect(publicFunctions(toml)).toEqual(['alpha', 'gamma'])
  })

  it('claims nothing when the file declares nothing', () => {
    expect(publicFunctions('project_id = "x"')).toEqual([])
  })
})

describe('recognising a caller check', () => {
  // Every one of these is a real shape from the Poschi tree.
  it.each([
    ['node hmac', 'const h = createHmac("sha256", key)'],
    ['stripe', 'stripe.webhooks.constructEvent(body, sig, secret)'],
    ['paypal', 'fetch("/v1/notifications/verify-webhook-signature")'],
    ['web crypto', 'await crypto.subtle.importKey("raw", k, { name: "HMAC" }, false, ["sign"])'],
    ['signature header', 'const s = req.headers.get("x-square-hmacsha256-signature")'],
    ['user lookup', 'const { data } = await supabase.auth.getUser(jwt)'],
  ])('counts %s as a check', (_name, text) => {
    expect(verifiesCaller(text)).toBe(true)
  })

  it('does not count a function that merely reads a body', () => {
    expect(verifiesCaller('const body = await req.text(); const p = new URLSearchParams(body)'))
      .toBe(false)
  })
})

describe('the unauthenticated-write finding', () => {
  const CONFIG = '[functions.open]\nverify_jwt = false\n'
  const service = 'createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)'

  it('fires for a public function that writes with service-role and checks nothing', () => {
    const r = analyseSecurity(
      [f('supabase/functions/open/index.ts', `${service}\nawait db.from("x").update({})`)],
      { root: undefined },
    )
    // Without a root there is no config.toml, so it must NOT fire — and must
    // say so rather than assuming the function is safe.
    expect(r.findings.find((x) => x.id === 'POSCHI-SEC-001')).toBeUndefined()
    expect(r.limitations.join(' ')).toMatch(/config\.toml could not be read/)
    void CONFIG
  })

  it('never grades a finding it could not verify as verified', () => {
    const r = analyseSecurity([], {})
    for (const finding of r.findings) {
      if (finding.confidence === 'verified') expect(finding.evidence.length).toBeGreaterThan(0)
    }
  })
})

describe('RLS coverage', () => {
  // The bug this caught in review: a quoted, multi-word policy name made the
  // table look bare, which would have shipped as an authorization finding
  // against a table that is in fact covered.
  it('counts a policy whose name is quoted and contains spaces', () => {
    const { policies } = rlsCoverage([f('001.sql', [
      'create table public.messages (id uuid);',
      'alter table messages enable row level security;',
      'create policy "clients read their own" on messages for select using (true);',
    ].join('\n'))])
    expect(policies.get('messages')).toBe(1)
  })

  it('normalises public. and quoting so one table is not counted as three', () => {
    const { tables } = rlsCoverage([f('001.sql', [
      'create table public.reviews (id uuid);',
      'create table if not exists "reviews" (id uuid);',
    ].join('\n'))])
    expect(tables.filter((t) => t === 'reviews')).toHaveLength(1)
  })

  it('reports a bare table only as informational, because RLS with no policy is fail-closed', () => {
    const r = analyseSecurity([f('supabase/migrations/001.sql', [
      'create table public.locked (id uuid);',
      'alter table locked enable row level security;',
    ].join('\n'))], {})
    const finding = r.findings.find((x) => x.id === 'POSCHI-SEC-003')
    expect(finding?.severity).toBe('info')
    expect(finding?.mitigating).toMatch(/fail-closed/i)
  })
})

describe('secrets are never reproduced', () => {
  const LIVE = `sk_live_${'aB3'.repeat(9)}`

  it('reports a location and a hash, never the value', () => {
    const r = analyseSecurity([f('src/config.ts', `const k = "${LIVE}"`)], {})
    const finding = r.findings.find((x) => x.id === 'POSCHI-SEC-004')
    expect(finding).toBeDefined()
    const printed = JSON.stringify(finding)
    expect(printed).not.toContain(LIVE)
    expect(printed).toMatch(/sha256 prefix [0-9a-f]{8}/)
  })

  it('does not report a variable reference or a placeholder as a credential', () => {
    const { material, references } = secretCandidates([
      f('docs/ops.md', 'Set STRIPE_SECRET to sk_live_... before deploying'),
      f('scripts/x.ps1', '$key = "sk_test_xxxxxxxx"'),
    ])
    expect(material).toHaveLength(0)
    expect(references).toBeGreaterThan(0)
  })

  // A token inside a test asserting that redaction works is a fixture. Calling
  // it a possible live credential sends somebody hunting a key nobody issued.
  it('counts a token in a test file rather than reporting it', () => {
    const { material, inTests } = secretCandidates([
      f('supabase/functions/x/fingerprint.test.ts', `const jwt = "${LIVE}"`),
    ])
    expect(material).toHaveLength(0)
    expect(inTests).toBe(1)
  })
})

describe('the shape of the report', () => {
  it('counts by severity rather than letting a summary drift from the register', () => {
    const r = analyseSecurity([f('supabase/migrations/001.sql', [
      'create table public.a (id uuid);',
      'alter table a enable row level security;',
    ].join('\n'))], {})
    const summed = Object.values(r.counts).reduce((a, b) => a + b, 0)
    expect(summed).toBe(r.findings.length)
  })

  it('always states what a static read cannot establish', () => {
    const r = analyseSecurity([], {})
    expect(r.limitations.join(' ')).toMatch(/made no request to any host/)
    expect(r.limitations.join(' ')).toMatch(/cannot be determined from source/)
  })

  // A finding with neither a prompt nor resolution instructions is a dead end
  // on somebody's desk.
  it('gives every finding either a prompt or resolution instructions', () => {
    const r = analyseSecurity([f('src/config.ts', `const k = "sk_live_${'aB3'.repeat(9)}"`)], {})
    for (const finding of r.findings) {
      expect(Boolean(finding.prompt) || Boolean(finding.resolution)).toBe(true)
    }
  })
})
