// daemon/src/integrations/poschi/errors/errorPrompts.ts
//
// A Claude Code prompt per error group.
//
// ── A defect is not a finding, and this is the difference ────────────────────
//
// The handoffs for the weekly report open with a refusal for anything that is
// only an association, because acting on "these moved together" builds the
// wrong thing confidently. An error is not that. Nobody has to establish that a
// TypeError is undesirable, and "is this real?" has a stack trace attached to
// it. So these prompts are allowed to say "fix this" where the metrics ones are
// not.
//
// What they are NOT allowed to do is say WHICH fix, when the evidence does not
// name one. "Cannot read properties of undefined" has twenty causes and the
// digest distinguishes none of them, so the prompt for it asks for a diagnosis
// and forbids a speculative patch. A prompt that guessed would produce a
// confident change to the wrong file, which is worse than no prompt: the error
// stays, and now something else has moved too.
//
// ── The unreadable ones get a different prompt entirely ──────────────────────
//
// A group whose stack is `index-fD-4lImC.js:29:40578` cannot be handed to
// anybody. The prompt it gets is about sourcemaps, because that is the only
// work that exists for it — and it says so rather than dressing a dead end up
// as a task.

import { INSPECTION_INSTRUCTION, HANDOFF_CONSTRAINTS } from '../reports/handoff.js'
import type { ErrorGroup } from './triage.js'

export type ErrorPromptKind =
  /** The stack names nothing. The work is making the next digest readable. */
  | 'needs_symbolication'
  /** The evidence names the defect. Go and fix it. */
  | 'repair'
  /** The class is known, the cause is not. Diagnose before changing anything. */
  | 'diagnose'
  /** The evidence for this lives somewhere this digest cannot see. */
  | 'evidence_elsewhere'

export interface ErrorPrompt {
  fingerprint: string
  kind: ErrorPromptKind
  title: string
  /** One line on what this prompt is for, shown beside it. */
  readiness: string
  prompt: string
}

export const ERROR_PROMPT_LABEL: Record<ErrorPromptKind, string> = {
  needs_symbolication: 'Not readable yet',
  repair: 'Ready to repair',
  diagnose: 'Diagnose first',
  evidence_elsewhere: 'Evidence is not in this digest',
}

const rule = (s: string) => `${s}\n${'-'.repeat(Math.min(s.length, 72))}`

function facts(g: ErrorGroup): string[] {
  const out = [
    `Error      ${g.name}`,
    `Message    ${g.message}`,
    `Route      ${g.route}`,
    `Reached    ${g.role}${g.surface !== 'unknown' ? ` (${g.surface})` : ''}`,
  ]
  out.push(g.count === null
    ? 'Occurrences  not counted by the sender — which is not the same as none'
    : `Occurrences  ${g.count.toLocaleString('en-US')}`)
  out.push(g.affectedSessions === null
    ? 'Sessions     not counted'
    : `Sessions     ${g.affectedSessions.toLocaleString('en-US')} distinct`)
  out.push(g.failureRate === null
    ? 'Failure rate  cannot be computed: the digest carried no request count for this route, so there is '
      + 'no denominator. Treat the count above as a floor, not as a share.'
    : `Failure rate  ${(g.failureRate * 100).toFixed(2)}% of ${g.requests!.toLocaleString('en-US')} `
      + 'requests to this route in the window')
  if (g.firstSeen) out.push(`First seen ${g.firstSeen}`)
  if (g.lastSeen) out.push(`Last seen  ${g.lastSeen}`)
  return out
}

function frames(g: ErrorGroup): string[] {
  if (g.frames.length === 0) {
    return ['  (no frames survived minification, or none were sent)']
  }
  return g.frames.map((f) => `  ${f.symbol ? `${f.symbol} — ` : ''}${f.file}${f.line ? `:${f.line}` : ''}`)
}

const SCOPE_RULES = [
  'SCOPE',
  '',
  '  Fix this defect and nothing else. A pull request that also tidies the file',
  '  around it cannot be reviewed against the error it claims to fix.',
  '',
  HANDOFF_CONSTRAINTS,
]

export function buildErrorPrompt(g: ErrorGroup): ErrorPrompt {
  const head = [
    rule(`Poschi error: ${g.name} on ${g.route}`),
    '',
    'WHAT THE DIGEST RECORDS',
    '',
    ...facts(g).map((l) => `  ${l}`),
    '',
    'STACK',
    '',
    ...frames(g),
    '',
    'WHAT THIS EVIDENCE SUPPORTS SAYING',
    '',
    `  ${g.reading}`,
    '',
  ]

  // ── A scheduled job comes first, because its empty stack is not a defect ──
  //
  // This branch sits above the "no readable stack" one deliberately. A cron job
  // has no browser and no bundle, so it never has frames — and the check below
  // would therefore hand every failing job the sourcemaps prompt, which is
  // advice about a JavaScript build for something that has none. Being sent to
  // configure sourcemaps for a nightly job is worse than no prompt: it is
  // confident, specific and impossible.
  if (g.kind === 'scheduled_job_failure') {
    return {
      fingerprint: g.fingerprint,
      kind: 'evidence_elsewhere',
      title: `Find out why ${g.route} is failing`,
      readiness: 'A scheduled job is failing silently. The exception behind it is not in this digest.',
      prompt: [
        ...head,
        'WHAT THIS DIGEST CAN AND CANNOT SEE',
        '',
        '  It can see that the invocation returned an error. It cannot see the exception,',
        '  because a scheduled job has no browser to report from — which is why the stack',
        '  above is empty. The cause is in the runtime logs for that job and nowhere else.',
        '',
        '  Treat the empty stack as a fact about where the evidence lives, not as a sign',
        '  that the failure is shallow.',
        '',
        INSPECTION_INSTRUCTION,
        '',
        'WHAT TO DO',
        '',
        '  1. Pull the runtime logs for this job across the failing window and find the',
        '     actual exception. Start there, not in the code.',
        '  2. Establish whether it fails every run or intermittently. Those are different',
        '     defects and the second one is usually a timeout or a dependency.',
        '  3. Work out what did not happen while it was failing. A job named',
        `     "${g.route.replace(/^cron:/i, '')}" exists to do something; whatever that is, it has`,
        '     not been happening, and there may be a backlog to work through as well as a',
        '     bug to fix.',
        '',
        'AND SEPARATELY',
        '',
        '  Whatever the cause turns out to be, a scheduled job that fails silently is its',
        '  own defect. It should raise something a person sees. Right now the only reason',
        '  anybody knows is that it reached this report.',
        '',
        ...SCOPE_RULES,
      ].join('\n'),
    }
  }


  // ── The stack names nothing ──
  //
  // No amount of care downstream turns a minified frame into a file. The only
  // work that exists here is making the next digest readable, and pretending
  // otherwise would send somebody to search a bundle by hand.
  if (!g.actionable) {
    return {
      fingerprint: g.fingerprint,
      kind: 'needs_symbolication',
      title: `Make ${g.name} on ${g.route} readable`,
      readiness: 'The stack is minified. This cannot be handed to anyone until it names a file.',
      prompt: [
        ...head,
        'WHY THIS IS NOT A FIX REQUEST',
        '',
        `  ${g.blockedBy}`,
        '',
        '  Do not go looking for this defect in the source. A frame like',
        `  "${g.frames[0]?.file ?? 'index-<hash>.js'}" identifies a byte offset in a bundle that no`,
        '  longer exists after the next deploy, and searching for the symptom by hand',
        '  produces a plausible candidate rather than the actual line.',
        '',
        'WHAT TO DO INSTEAD',
        '',
        '  1. Make the build emit sourcemaps for the production bundle.',
        '  2. Upload them wherever the error reporter can reach them, or symbolicate',
        '     server-side before the digest is written — either is fine, and which one',
        '     depends on whether the maps may be public.',
        '  3. Confirm the next digest carries `symbolicated: true` and frames with real',
        '     file and symbol names.',
        '',
        '  This is the single highest-value change for this whole report. Every group',
        '  below it that is also minified becomes actionable the moment it lands, and',
        '  none of them can be worked on before.',
        '',
        ...SCOPE_RULES,
      ].join('\n'),
    }
  }

  // ── The upstream stated the defect ──
  if (g.kind === 'schema_drift') {
    return {
      fingerprint: g.fingerprint,
      kind: 'repair',
      title: `Reconcile the schema behind ${g.route}`,
      readiness: 'The database named the missing column. The defect is identified, not inferred.',
      prompt: [
        ...head,
        'WHY THIS ONE IS SAFE TO ACT ON DIRECTLY',
        '',
        '  The database named the defect. This is not an inference from a correlation —',
        '  the query was rejected and the rejection says which column it wanted and',
        '  could not find.',
        '',
        INSPECTION_INSTRUCTION,
        '',
        'WHAT TO ESTABLISH FIRST',
        '',
        '  1. Find every place the code reads or writes that column. There is usually',
        '     more than one, and a migration written for the first is a second outage.',
        '  2. Decide which half is correct — does the column belong in the view, or',
        '     should the code have stopped asking for it? A migration that adds a column',
        '     to satisfy a query nobody meant to write is the wrong repair.',
        '  3. Check whether anything reads the same view expecting the OLD shape. A view',
        '     is a contract with everything pointed at it.',
        '',
        'THEN',
        '',
        '  - Make the change to whichever half is wrong.',
        '  - Add the case to the test suite so the two halves cannot ship apart again.',
        '  - Say in the PR which half you changed and why the other one was right.',
        '',
        ...SCOPE_RULES,
      ].join('\n'),
    }
  }

  // ── The class is known, the cause is not ──
  return {
    fingerprint: g.fingerprint,
    kind: 'diagnose',
    title: `Diagnose ${g.name} on ${g.route}`,
    readiness: 'The frames name a file. The cause is not in the data — find it before changing anything.',
    prompt: [
      ...head,
      'WHAT THIS PROMPT IS AND IS NOT',
      '',
      '  It is a request to find the cause. It is NOT a request to fix the symptom.',
      '',
      '  The message names what went wrong at the moment it went wrong, which is almost',
      '  never where the defect is. Adding a guard at the frame below would stop the',
      '  error being reported and leave whatever produced the bad value in place — the',
      '  page would then fail in a quieter way, and the next digest would say the error',
      '  was fixed.',
      '',
      INSPECTION_INSTRUCTION,
      '',
      'WHAT TO ESTABLISH',
      '',
      '  1. Start at the named frames above and work BACKWARDS to where the value is',
      '     produced. Do not stop at the first place you could add a check.',
      '  2. Work out what the value should have been and what supplies it.',
      '  3. Work out why it was missing for these users and not for everyone — the route',
      `     and the role are on this page (${g.route}, ${g.role}), and the difference is`,
      '     usually in one of those two.',
      '',
      'THEN, AND ONLY THEN',
      '',
      '  - Fix it where the value is produced.',
      '  - Add a regression test that fails against the current code.',
      '  - If, after the above, the honest answer is that a guard at the call site IS the',
      '    right fix, say so in the PR and say what makes the absent value legitimate.',
      '    That is a fine conclusion; it is only a bad starting assumption.',
      '',
      ...SCOPE_RULES,
    ].join('\n'),
  }
}

export function buildErrorPrompts(groups: ErrorGroup[]): ErrorPrompt[] {
  return groups.map(buildErrorPrompt)
}

/** Every string these prompts will print, for the PII scan. */
export function errorPromptStrings(prompts: ErrorPrompt[]): Array<[string, string]> {
  return prompts.flatMap((p, i) => [
    [`errorPrompt[${i}].title`, p.title] as [string, string],
    [`errorPrompt[${i}].readiness`, p.readiness] as [string, string],
    [`errorPrompt[${i}].prompt`, p.prompt] as [string, string],
  ])
}
