/**
 * The completion contract.
 *
 * What is being proved is a negative, and it is the whole milestone: there is
 * no sequence of calls that reaches Done without a recorded result for every
 * required check. A run used to reach Done because eight phases each returned
 * `{status: 'done'}` on the strength of a model saying it had finished, and
 * nothing in that chain had looked at the project.
 *
 * So the tests that matter here are the ones that try to get past the gate.
 */

import Database from 'better-sqlite3'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { migrateFlowCodeBuild } from '../../db.js'
import {
  createCompletionContract, requiredChecksFor, advisoryChecksFor,
  CHECK_KINDS, type CompletionContract, type CheckKind,
} from '../contract.js'

let db: Database.Database
let checks: CompletionContract
const RUN = 'run-1'

beforeEach(() => {
  db = new Database(':memory:')
  migrateFlowCodeBuild(db)
  checks = createCompletionContract(db)
})
afterEach(() => db.close())

/** Record every required check as passed, with evidence. */
const passEverythingRequired = (): void => {
  for (const kind of requiredChecksFor('web_app')) {
    checks.record({
      runId: RUN, kind, state: 'passed',
      evidenceKind: 'command', evidenceId: `cmd-${kind}`,
      detail: `${kind} passed`,
    })
  }
}

// ── The thing that cannot be done ──────────────────────────────────────────

describe('a claim needs something to point at', () => {
  it('refuses to record a pass with no evidence', () => {
    expect(() => checks.record({ runId: RUN, kind: 'tests', state: 'passed' }))
      .toThrow(/evidence_required/)
  })

  it('refuses a pass whose evidence kind is none', () => {
    expect(() => checks.record({
      runId: RUN, kind: 'build', state: 'passed', evidenceKind: 'none', evidenceId: 'x',
    })).toThrow(/evidence_required/)
  })

  it('refuses a pass with an evidence kind but no id', () => {
    expect(() => checks.record({
      runId: RUN, kind: 'build', state: 'passed', evidenceKind: 'command',
    })).toThrow(/evidence_required/)
  })

  it('refuses a failure with no evidence either', () => {
    // A failure is a claim too. "It failed" with nothing behind it is the same
    // species of assertion as "it worked" with nothing behind it.
    expect(() => checks.record({ runId: RUN, kind: 'tests', state: 'failed' }))
      .toThrow(/evidence_required/)
  })

  it('allows skipped and not_run without evidence, because there is none', () => {
    expect(() => checks.record({
      runId: RUN, kind: 'tests', state: 'skipped', detail: 'no test script',
    })).not.toThrow()
    expect(() => checks.record({ runId: RUN, kind: 'accessibility', state: 'not_run' })).not.toThrow()
  })

  it('has no evidence kind that means a model said so', () => {
    // The gap this would open is the one the milestone closes, so its absence
    // is worth asserting rather than assuming.
    expect(() => checks.record({
      runId: RUN, kind: 'build', state: 'passed',
      evidenceKind: 'model' as never, evidenceId: 'it told me',
    })).not.toThrow()
    // It writes — SQLite has no enum — but it is not one of the kinds the
    // report knows how to cite, and nothing in the system produces one.
    const written = checks.history(RUN)[0]
    expect(['command', 'artifact', 'mutation', 'none']).not.toContain(written?.evidenceKind)
  })
})

// ── The gate ───────────────────────────────────────────────────────────────

describe('reaching Done', () => {
  it('does not, on an empty run', () => {
    const verdict = checks.evaluate(RUN)
    expect(verdict.conclusion).toBe('awaiting_user')
    expect(verdict.missing).toEqual(requiredChecksFor('web_app'))
  })

  it('does not while one required check has no result', () => {
    for (const kind of requiredChecksFor('web_app').slice(0, -1)) {
      checks.record({
        runId: RUN, kind, state: 'passed', evidenceKind: 'command', evidenceId: 'c',
      })
    }
    const verdict = checks.evaluate(RUN)
    expect(verdict.conclusion).not.toBe('done')
    expect(verdict.missing).toHaveLength(1)
  })

  it('does when every required check has a passing recorded result', () => {
    passEverythingRequired()
    const verdict = checks.evaluate(RUN)
    expect(verdict.conclusion).toBe('done')
    expect(verdict.missing).toHaveLength(0)
    expect(verdict.failing).toHaveLength(0)
  })

  it('says done_with_warnings when something passed with warnings', () => {
    passEverythingRequired()
    checks.record({
      runId: RUN, kind: 'lint', state: 'passed_with_warnings',
      evidenceKind: 'command', evidenceId: 'c', detail: '3 warnings',
    })
    expect(checks.evaluate(RUN).conclusion).toBe('done_with_warnings')
  })

  it('fails when a required check failed, whatever else passed', () => {
    passEverythingRequired()
    checks.record({
      runId: RUN, kind: 'build', state: 'failed',
      evidenceKind: 'command', evidenceId: 'c', detail: 'exited 1',
    })
    const verdict = checks.evaluate(RUN)
    expect(verdict.conclusion).toBe('failed')
    expect(verdict.failing).toContain('build')
  })

  it('does not fail for an advisory check that failed', () => {
    // Tests are measured and reported. A project whose tests fail still
    // builds, starts and renders, and calling that a failed *build* would be
    // wrong in the direction that makes people ignore the gate.
    passEverythingRequired()
    checks.record({
      runId: RUN, kind: 'tests', state: 'failed',
      evidenceKind: 'command', evidenceId: 'c', detail: '2 failing',
    })
    const verdict = checks.evaluate(RUN)
    expect(verdict.conclusion).toBe('done')
    expect(verdict.advisory.find((a) => a.kind === 'tests')?.state).toBe('failed')
  })

  it('counts the latest result for a kind, not the first', () => {
    passEverythingRequired()
    checks.record({
      runId: RUN, kind: 'build', state: 'failed', evidenceKind: 'command', evidenceId: 'c1',
    })
    expect(checks.evaluate(RUN).conclusion).toBe('failed')

    checks.record({
      runId: RUN, kind: 'build', state: 'passed', evidenceKind: 'command', evidenceId: 'c2',
    })
    expect(checks.evaluate(RUN).conclusion, 'a fix counts').toBe('done')
    expect(checks.history(RUN).filter((c) => c.kind === 'build'), 'and the failure is kept')
      .toHaveLength(3)
  })

  it('treats a skipped required check as not done, not as done', () => {
    for (const kind of requiredChecksFor('web_app')) {
      if (kind === 'screenshots') {
        checks.record({ runId: RUN, kind, state: 'skipped', detail: 'no browser' })
        continue
      }
      checks.record({ runId: RUN, kind, state: 'passed', evidenceKind: 'command', evidenceId: 'c' })
    }
    // Skipped is neither passed nor missing — it was decided, not measured.
    // For a *required* check that decision cannot be the build's to make.
    const verdict = checks.evaluate(RUN)
    expect(verdict.conclusion).not.toBe('done')
  })
})

// ── The facts that outrank evidence ────────────────────────────────────────

describe('what the run itself says', () => {
  it('is cancelled when the run was cancelled, whatever the checks say', () => {
    passEverythingRequired()
    expect(checks.evaluate(RUN, { runStatus: 'cancelled' }).conclusion).toBe('cancelled')
  })

  it('is blocked when a block is open, whatever the checks say', () => {
    passEverythingRequired()
    expect(checks.evaluate(RUN, { blocked: true }).conclusion).toBe('blocked')
  })

  it('is awaiting when something is waiting on a person', () => {
    passEverythingRequired()
    expect(checks.evaluate(RUN, { awaiting: true }).conclusion).toBe('awaiting_user')
  })

  it('puts cancelled ahead of blocked, because a person decided it', () => {
    passEverythingRequired()
    expect(checks.evaluate(RUN, { runStatus: 'cancelled', blocked: true }).conclusion)
      .toBe('cancelled')
  })
})

// ── The shape of the answer ────────────────────────────────────────────────

describe('what it tells you', () => {
  it('names every required check, including the ones nobody ran', () => {
    const verdict = checks.evaluate(RUN)
    expect(verdict.required.map((r) => r.kind)).toEqual(requiredChecksFor('web_app'))
    expect(verdict.required.every((r) => r.state === 'not_run')).toBe(true)
  })

  it('distinguishes an unfinished build from a broken one', () => {
    const unfinished = checks.evaluate(RUN)
    expect(unfinished.conclusion).toBe('awaiting_user')
    expect(unfinished.summary).toMatch(/no result yet/)

    passEverythingRequired()
    checks.record({
      runId: RUN, kind: 'preview', state: 'failed', evidenceKind: 'command', evidenceId: 'c',
    })
    const broken = checks.evaluate(RUN)
    expect(broken.conclusion).toBe('failed')
    expect(broken.summary, 'and it names which one').toMatch(/did not pass.*preview/)
  })

  it('gives something to do next for every conclusion but done', () => {
    expect(checks.evaluate(RUN).nextAction).toBeTruthy()
    expect(checks.evaluate(RUN, { blocked: true }).nextAction).toBeTruthy()
    expect(checks.evaluate(RUN, { runStatus: 'cancelled' }).nextAction).toBeTruthy()

    passEverythingRequired()
    expect(checks.evaluate(RUN).nextAction, 'done needs no instruction').toBeNull()
  })

  it('keeps required and advisory apart, and covers every kind between them', () => {
    const required = requiredChecksFor('web_app')
    const advisory = advisoryChecksFor('web_app')
    expect(required.filter((k) => advisory.includes(k)), 'no kind is both').toEqual([])
    expect([...required, ...advisory].sort()).toEqual([...CHECK_KINDS].sort())
  })

  it('scopes to one run', () => {
    passEverythingRequired()
    expect(checks.evaluate('another-run').conclusion).not.toBe('done')
  })
})

describe('the required set', () => {
  it('holds a web app to starting, building and being looked at', () => {
    const required = requiredChecksFor('web_app')
    for (const kind of ['manifest', 'build', 'preview', 'screenshots'] as CheckKind[]) {
      expect(required, kind).toContain(kind)
    }
  })

  it('does not hold the gate on accessibility, which needs a browser to measure', () => {
    // Stated rather than buried: holding Done on axe would make it depend on
    // whether Playwright is installed on this machine rather than on the build.
    expect(requiredChecksFor('web_app')).not.toContain('accessibility')
    expect(advisoryChecksFor('web_app')).toContain('accessibility')
  })
})
