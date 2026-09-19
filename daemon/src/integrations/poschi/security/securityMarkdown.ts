// daemon/src/integrations/poschi/security/securityMarkdown.ts
//
// The executive report, rendered from the analysis rather than written.
//
// One function builds the Markdown and the PDF is rendered from the same
// object, so the two cannot disagree about a severity count — the defect that
// makes a pair of security documents useless, because the reader cannot tell
// which one is stale.

import { createHash } from 'node:crypto'
import { screen } from '../reports/documentGate.js'
import type { SecurityReport, SecurityFinding, Severity } from './analyse.js'

const SEVERITY_LABEL: Record<Severity, string> = {
  critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Informational',
}
const CONFIDENCE_LABEL: Record<string, string> = {
  verified: 'Confirmed', indicated: 'High', hypothesis: 'Low',
}

/**
 * Overall posture, derived from the counts rather than chosen.
 *
 * A posture line is the only sentence most readers keep, so it must be a
 * function of the findings. Writing it by hand is how a report says "reasonable
 * baseline" above a register with an unauthenticated write endpoint in it.
 */
export function posture(r: SecurityReport): string {
  if (r.findings.length === 0 && r.limitations.length > 0) return 'Not enough evidence'
  if (r.counts.critical > 0) return 'Critical attention'
  if (r.counts.high > 1) return 'Needs urgent remediation'
  if (r.counts.high === 1) return 'Material improvement needed'
  if (r.counts.medium > 0) return 'Material improvement needed'
  return 'Reasonable baseline'
}

const bullet = (lines: string[]): string => lines.map((l) => `- ${l}`).join('\n')

function findingSection(f: SecurityFinding): string {
  const out: string[] = []
  out.push(`### ${f.id} — ${f.title}`)
  out.push('')
  out.push(`**Severity** ${SEVERITY_LABEL[f.severity]} · **Confidence** `
    + `${CONFIDENCE_LABEL[f.confidence] ?? f.confidence} · **Category** ${f.category}`
    + (f.cwe ? ` · **${f.cwe}**` : '') + (f.asvs ? ` · **OWASP ASVS 5.0 ${f.asvs}**` : ''))
  out.push('')
  out.push(`**Affected**`)
  out.push(bullet(f.components.map((c) => `\`${c}\``)))
  out.push('')
  out.push(`**Preconditions.** ${f.preconditions}`)
  out.push('')
  out.push(`**Impact.** ${f.impact}`)
  out.push('')
  out.push('**Evidence observed locally**')
  out.push(bullet(f.evidence))
  out.push('')
  if (f.mitigating) {
    out.push(`**What argues the severity down.** ${f.mitigating}`)
    out.push('')
  }
  out.push(`**Why it matters.** ${f.whyItMatters}`)
  out.push('')
  out.push(`**Remediation.** ${f.remediation}`)
  out.push('')
  out.push(`**Verification / acceptance.** ${f.verification}`)
  out.push('')
  out.push(`**Approval required before implementation:** ${f.needsApproval ? 'Yes' : 'No'}`)
  out.push('')
  if (f.prompt) {
    out.push('#### Claude Code Implementation Prompt')
    out.push('')
    out.push('```')
    out.push(f.prompt)
    out.push('```')
  } else if (f.resolution) {
    out.push('#### Resolution Instructions')
    out.push('')
    out.push('This finding cannot be honestly closed from repository evidence alone, so it '
      + 'carries no coding prompt.')
    out.push('')
    out.push('```')
    out.push(f.resolution)
    out.push('```')
  }
  out.push('')
  return out.join('\n')
}

/**
 * The assessment as the download routes want it: gated, hashed, counted.
 *
 * Both the .md and the .pdf come through here, so a rejection stops both and a
 * count cannot differ between them. The hash is over the exact bytes served.
 */
export function buildSecurityMarkdown(
  r: SecurityReport,
  meta: MarkdownMeta,
): { ok: true; markdown: string; sha256: string; findings: number }
  | { ok: false; rejections: Array<{ path: string; detail: string }> } {
  const markdown = renderSecurityMarkdown(r, meta)
  // Sectioned so a rejection names the heading rather than an offset into
  // twenty thousand characters.
  const sections: Array<[string, string]> = markdown
    .split(/\n(?=## )/)
    .map((s, i) => [s.match(/^##\s+(.+)$/m)?.[1]?.trim() ?? `section ${i}`, s])
  const rejections = screen(sections, (label) => `security assessment · ${label}`)
  if (rejections.length > 0) return { ok: false, rejections }
  return {
    ok: true,
    markdown,
    sha256: createHash('sha256').update(markdown).digest('hex'),
    findings: r.findings.length,
  }
}

export interface MarkdownMeta {
  /** The checkout the analysis read. */
  root: string
  /** Revision identifier, or null when the folder is not a git checkout. */
  revision: string | null
  /** Files present in the checkout, as distinct from files read. */
  filesPresent: number
  date: string
}

export function renderSecurityMarkdown(r: SecurityReport, meta: MarkdownMeta): string {
  const out: string[] = []
  const sev = (s: Severity) => `${SEVERITY_LABEL[s]}: ${r.counts[s]}`

  // ── A. Cover and scope ──
  out.push('# POSCHI Local Codebase Security Assessment')
  out.push('')
  out.push(`**Assessment date** ${meta.date}  `)
  out.push(`**Repository** \`${meta.root}\`  `)
  out.push(`**Revision** ${meta.revision ?? 'not a git checkout — no commit to pin this to'}  `)
  out.push('**Classification** Internal / Confidential  ')
  out.push('**Assessment type** Authorized static source and configuration review  ')
  out.push('**Prepared by** FlowAgent')
  out.push('')
  out.push('**Scope.** Application source, edge functions, database migrations and row-level '
    + 'security policies, Supabase project configuration, environment-variable usage, '
    + 'documentation and deployment scripts, in the local checkout named above.')
  out.push('')
  out.push('**Not in scope.** No exploit was attempted. No request was made to any host. No port '
    + 'scan, credential test, destructive test or production request was performed, and no '
    + 'external communication was sent. Deployed infrastructure, cloud IAM, CDN, WAF and the '
    + 'live database were not assessed, because none of them are represented in the repository.')
  out.push('')
  out.push('---')
  out.push('')

  // ── B. Executive summary ──
  out.push('## Executive summary')
  out.push('')
  out.push(`**Overall posture: ${posture(r)}.**`)
  out.push('')
  out.push(`**Findings by severity.** ${(['critical', 'high', 'medium', 'low', 'info'] as Severity[])
    .map(sev).join(' · ')}`)
  out.push('')
  if (r.findings.length > 0) {
    out.push('**Top risks.**')
    out.push(bullet(r.findings.slice(0, 5).map((f) =>
      `**${f.id}** (${SEVERITY_LABEL[f.severity]}) — ${f.title}`)))
    out.push('')
    out.push('**Immediate actions.**')
    out.push(bullet(r.findings.slice(0, 3).map((f, i) => `${i + 1}. ${f.remediation}`)))
    out.push('')
  }
  const secretFinding = r.findings.find((f) => f.id === 'POSCHI-SEC-004')
  out.push(`**Does any possible secret exposure need urgent manual review?** `
    + (secretFinding
      ? 'Yes. Candidate credential material was found in tracked files and only the account owner '
        + 'can say whether it is live. See ' + secretFinding.id + '.'
      : 'No. No string with the length and character mix of live key material was found outside '
        + 'test fixtures.'))
  out.push('')
  out.push('**Important limitation.** Every statement here is about files. Nothing in this '
    + 'document establishes how the deployed system behaves.')
  out.push('')

  // ── C. Architecture and attack surface ──
  out.push('## Architecture and attack surface')
  out.push('')
  out.push('Only what the repository evidences.')
  out.push('')
  out.push(bullet([
    '**Client/server boundary.** A Vite single-page application calling Supabase directly, with '
      + 'privileged work in Supabase edge functions.',
    '**Data store and access model.** PostgreSQL through Supabase, with row-level security as the '
      + 'primary authorization control and a service-role key used by server-side functions to '
      + 'bypass it deliberately.',
    '**Trust boundaries.** Browser to Supabase gateway; gateway to edge function; edge function to '
      + 'database as service-role; external senders (payment and messaging providers) to public '
      + 'edge functions.',
    '**Sensitive data categories seen in schema and code.** Profiles and contact details, '
      + 'appointments, messages, intake form submissions, uploaded media, payments, invoices, '
      + 'payouts and disputes.',
    '**Privileged surfaces.** Admin routes in the application, and edge functions holding the '
      + 'service-role key.',
  ]))
  out.push('')
  out.push(`**Files read by this pass:** ${r.scanned} source files`
    + (meta.filesPresent ? ` of ${meta.filesPresent} present` : '')
    + (r.extraRead.length ? `, plus ${r.extraRead.join(', ')}` : '') + '.')
  out.push('')

  // ── D. Findings register ──
  out.push('## Findings register')
  out.push('')
  if (r.findings.length === 0) {
    out.push('No findings were produced. That is a statement about these detectors and these '
      + 'files, not a clean bill of health.')
  } else {
    out.push('| ID | Severity | Confidence | Title | Component | CWE | ASVS | Disposition |')
    out.push('| --- | --- | --- | --- | --- | --- | --- | --- |')
    for (const f of r.findings) {
      out.push(`| ${f.id} | ${SEVERITY_LABEL[f.severity]} | `
        + `${CONFIDENCE_LABEL[f.confidence] ?? f.confidence} | ${f.title} | `
        + `\`${f.components[0] ?? '—'}\`${f.components.length > 1
          ? ` +${f.components.length - 1}` : ''} | ${f.cwe ?? '—'} | ${f.asvs ?? '—'} | `
        + `${f.prompt ? 'Engineering change' : 'Owner verification'} |`)
    }
  }
  out.push('')

  // ── E. Detailed findings ──
  out.push('## Detailed findings')
  out.push('')
  for (const f of r.findings) out.push(findingSection(f))

  // ── F. Roadmap ──
  out.push('## Security improvement roadmap')
  out.push('')
  const band = (name: string, list: SecurityFinding[], note: string) => {
    out.push(`### ${name}`)
    out.push('')
    if (list.length === 0) { out.push('_Nothing in this band._'); out.push(''); return }
    out.push(note)
    out.push('')
    out.push('| Finding | Owner role | Effort | Approval | Success criteria |')
    out.push('| --- | --- | --- | --- | --- |')
    for (const f of list) {
      const effort = f.severity === 'high' ? '0.5–2 days'
        : f.severity === 'medium' ? '0.5–1 day' : 'under half a day'
      out.push(`| ${f.id} | ${f.prompt ? 'Backend engineer' : 'Credential/data owner'} | ${effort} `
        + `| ${f.needsApproval ? 'Required' : 'Not required'} | ${f.verification} |`)
    }
    out.push('')
  }
  band('P0 — immediate', r.findings.filter((f) => f.severity === 'critical'
    || (f.severity === 'high' && f.category.includes('Authentication'))),
  'Containment or an authorization gap reachable from outside.')
  band('P1 — before the next production release',
    r.findings.filter((f) => f.severity === 'medium'
      || (f.severity === 'high' && !f.category.includes('Authentication'))),
    'Material control gaps.')
  band('P2 — scheduled hardening', r.findings.filter((f) => f.severity === 'low'),
    'Defence in depth, low urgency.')
  band('P3 — backlog', r.findings.filter((f) => f.severity === 'info'),
    'Observations to record rather than fix.')

  // ── G. Positive controls ──
  out.push('## Positive controls observed')
  out.push('')
  out.push('Evidenced in the reviewed files. This is not a statement about controls outside them.')
  out.push('')
  for (const p of r.positives) out.push(`- **${p.title}.** ${p.evidence}`)
  out.push('')

  // ── H. Testing and assurance ──
  out.push('## Testing and assurance plan')
  out.push('')
  out.push(bullet([
    '**Authorization negative tests.** For each public edge function, a test asserting that an '
      + 'unsigned or wrongly signed request writes nothing.',
    '**Secret scanning in CI.** This repository has no `.github/workflows`, so there is no gate '
      + 'today. A pre-commit and CI secret scan would have to be added with the pipeline.',
    '**Dependency and SBOM review.** Advisory status was not assessed here and needs a tool with '
      + 'an advisory database.',
    '**SAST and lint rules.** A rule banning `===` against a secret, and one requiring a '
      + 'signature check in any function declared `verify_jwt = false`.',
    '**DAST.** Only against an authorized non-production environment, and only with the owner\'s '
      + 'written go-ahead.',
    '**Monitoring.** Alert on rejected webhook signatures: a spike is the earliest signal that '
      + 'somebody is probing a public function.',
  ]))
  out.push('')

  // ── I. Limitations ──
  out.push('## Limitations and exclusions')
  out.push('')
  out.push(bullet(r.limitations))
  out.push('')

  // ── J. Evidence and provenance ──
  out.push('## Evidence and provenance')
  out.push('')
  out.push(bullet([
    `**Files inspected.** ${r.scanned} source files read by the shared loader`
      + (r.extraRead.length ? `, plus ${r.extraRead.join(', ')}` : '') + '.',
    `**Method.** Static read only. Detectors in \`daemon/src/integrations/poschi/security/\`, `
      + 're-derived on every run.',
    `**Analysis timestamp.** ${r.ranAt}`,
    `**Revision.** ${meta.revision ?? 'None. The folder carries no `.git`, so this report is '
      + '"as of these files" rather than as of a commit.'}`,
    '**No PII or secrets included.** Candidate credentials are reported by type, location and a '
      + 'truncated sha256 of the matched text. No value is reproduced anywhere in this document.',
  ]))
  out.push('')

  // ── Completion block ──
  out.push('## Assessment completion')
  out.push('')
  out.push(bullet([
    `**Findings by severity.** ${(['critical', 'high', 'medium', 'low', 'info'] as Severity[])
      .map(sev).join(' · ')}`,
    `**Top immediate action.** ${r.findings[0]?.remediation ?? 'None identified.'}`,
    `**Manual secret review required.** ${secretFinding ? 'Yes' : 'No'}`,
    '**Known evidence limitations.** Deployed configuration, live policy state and credential '
      + 'validity are outside a static read.',
    '**No POSCHI source or configuration was modified by this assessment.**',
  ]))
  out.push('')

  const body = out.join('\n')
  // The hash covers the report as rendered, so a copy can be checked against
  // the one that was reviewed. Appended last, over everything above it.
  const digest = createHash('sha256').update(body).digest('hex').slice(0, 16)
  return `${body}\n_Report content hash (sha256, first 16): ${digest}_\n`
}
