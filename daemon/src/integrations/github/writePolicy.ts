// daemon/src/integrations/github/writePolicy.ts
//
// Where FlowAgent is allowed to push, if it is ever allowed to push at all.
//
// ── Why this exists before anything can use it ───────────────────────────────
//
// Nothing in FlowAgent writes to a repository today. The rule is written now,
// while that is still true, because the moment a write path exists the question
// "should this be allowed to touch main" gets asked under deadline by whoever
// is building it — and a rule that lives in a comment gets read after the
// commit that broke it.
//
// So it is a function with tests. Anything that later pushes, opens a pull
// request, or moves a ref has to call it and act on the answer. A write path
// that does not call this is the bug, whatever it does afterwards.
//
// ── The rule ─────────────────────────────────────────────────────────────────
//
// FlowAgent never pushes to the default branch, and never to a branch it did
// not create. It works inside its own branch and a human merges it, which is
// the step where somebody who can be asked "is this right" actually is.
//
// That is not a courtesy. The agent that opened the last pull request against
// this product reported a fix whose tests were failing, and POSCHI marked it
// unverified rather than accepting it. The review step is what caught it.

/**
 * Branches nothing here may push to, under any configuration.
 *
 * Matched case-insensitively, and `refs/heads/` is stripped first, because a
 * guard somebody can walk around by spelling the branch differently is not a
 * guard.
 */
export const PROTECTED_BRANCHES = ['main', 'master', 'develop', 'production', 'release'] as const

/** Every branch FlowAgent creates starts with this. A branch it did not create
 *  is somebody else's work in progress, and pushing to it is the same mistake
 *  as pushing to main, just quieter. */
export const AGENT_BRANCH_PREFIX = 'flowagent/'

export type PushDecision =
  | { allowed: true; branch: string }
  | { allowed: false; code: 'protected' | 'not_ours' | 'malformed'; reason: string }

/** `refs/heads/main` and `main` are the same branch. */
function normalise(ref: string): string {
  return String(ref ?? '').trim().replace(/^refs\/heads\//, '')
}

/**
 * Whether FlowAgent may push to this ref.
 *
 * Refusing is the default: anything this cannot positively identify as a
 * FlowAgent branch is refused, including the empty string and anything that
 * resolves to a protected name.
 */
export function checkPushTarget(ref: string): PushDecision {
  const branch = normalise(ref)

  if (!branch || /\s/.test(branch)) {
    return {
      allowed: false,
      code: 'malformed',
      reason: 'No branch was named, so there is nothing to check. Refusing rather than guessing.',
    }
  }

  if (PROTECTED_BRANCHES.some((p) => p.toLowerCase() === branch.toLowerCase())) {
    return {
      allowed: false,
      code: 'protected',
      reason: `FlowAgent never pushes to ${branch}. Work on a ${AGENT_BRANCH_PREFIX}… branch and let `
        + 'a person merge it — that review is the step that catches a fix whose tests are failing.',
    }
  }

  if (!branch.startsWith(AGENT_BRANCH_PREFIX)) {
    return {
      allowed: false,
      code: 'not_ours',
      reason: `${branch} is not a branch FlowAgent created. Somebody else may be working on it, and `
        + `pushing to it is the same mistake as pushing to main. Use ${AGENT_BRANCH_PREFIX}….`,
    }
  }

  return { allowed: true, branch }
}

/**
 * A branch name for a piece of work.
 *
 * Slugged rather than passed through: a branch name carrying a raw error
 * message would put a customer's data in a ref name, where it is public to
 * everyone who can list branches and survives long after the record is deleted.
 */
export function agentBranchFor(subject: string, at: Date = new Date()): string {
  const slug = String(subject ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'work'
  return `${AGENT_BRANCH_PREFIX}${at.toISOString().slice(0, 10)}-${slug}`
}
