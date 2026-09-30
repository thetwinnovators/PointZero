/**
 * The jail every Build tool call goes through.
 *
 * A build run hands a model the filesystem. The only thing standing between
 * that and the rest of the machine is this module, so it is deliberately the
 * narrowest surface in the feature: one way to turn a model-supplied string
 * into an absolute path, and it throws rather than returning anything the
 * caller has to remember to check.
 *
 * It layers on `sandbox/pathPolicy`, which already does realpath resolution and
 * symlink-escape rejection, rather than reimplementing it. Two things are added
 * here and deliberately not pushed down into that shared policy, because every
 * other adapter in the daemon depends on its current behaviour:
 *
 *  · a secrets denylist that bites *inside* the workspace too (spec §6). A
 *    `.env` the build itself wrote is still a `.env`.
 *  · slug validation, so a project name can never contribute a path segment.
 */

import { mkdirSync, existsSync, realpathSync } from 'node:fs'
import { isAbsolute, join, resolve, sep } from 'node:path'
import { isPathAllowed } from '../../sandbox/pathPolicy.js'

/** Thrown for anything the jail refuses. Callers surface the message as-is. */
export class SandboxViolation extends Error {
  constructor(message: string) {
    super(`sandbox_violation: ${message}`)
    this.name = 'SandboxViolation'
  }
}

/**
 * Files no build may read or write, even within its own workspace.
 *
 * Matched against each path segment, so `config/.env.local` is caught as surely
 * as a root-level one. This is not about tidiness: tool results are fed back
 * into a model's context and persisted in the run log, so a single successful
 * read is a disclosure that cannot be taken back.
 */
const SECRET_PATTERNS: RegExp[] = [
  /^\.env(\..+)?$/i,
  /^\.npmrc$/i,
  /^\.netrc$/i,
  /^\.pgpass$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /\.(pem|key|p12|pfx|keystore|jks)$/i,
  /^(secrets?|credentials?)(\..+)?$/i,
  /^\.aws$/i,
  /^\.ssh$/i,
]

/**
 * A slug names a directory, so it is validated rather than sanitised.
 * Sanitising invites two different names collapsing onto one workspace.
 */
const SLUG = /^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$/

export function isValidSlug(slug: string): boolean {
  return typeof slug === 'string' && SLUG.test(slug) && !slug.includes('--')
}

/** Where all build workspaces live, under the daemon's own data directory. */
export function projectsRoot(dataDir: string): string {
  return join(dataDir, 'flow-code-build', 'projects')
}

export interface Workspace {
  slug: string
  /** Absolute, realpath-resolved. Every resolve() result is under this. */
  root: string
  /**
   * Turn a tool-supplied path into an absolute one inside the workspace.
   * Relative paths are taken from the workspace root. Throws on any escape,
   * on an absolute path pointing elsewhere, and on the secrets denylist.
   */
  resolve(candidate: string): string
  /** Non-throwing form, for callers that need to branch rather than fail. */
  check(candidate: string): { ok: true; path: string } | { ok: false; reason: string }
}

function deniedSegment(abs: string, root: string): string | null {
  // Only segments *below* the root are the build's own; the root's own
  // ancestors are not its business and are already covered by the jail.
  const rel = abs.slice(root.length)
  for (const segment of rel.split(sep)) {
    if (!segment) continue
    if (SECRET_PATTERNS.some((p) => p.test(segment))) return segment
  }
  return null
}

function makeWorkspace(slug: string, root: string): Workspace {
  const check = (candidate: string): { ok: true; path: string } | { ok: false; reason: string } => {
    if (typeof candidate !== 'string' || candidate.trim() === '') {
      return { ok: false, reason: 'path must be a non-empty string' }
    }
    // A bare absolute path is allowed only if it is already inside the
    // workspace; anything else is a mistake worth naming rather than silently
    // reinterpreting as relative.
    const abs = isAbsolute(candidate) ? resolve(candidate) : resolve(root, candidate)

    const verdict = isPathAllowed(abs, [root])
    if (!verdict.ok) return { ok: false, reason: verdict.reason ?? 'outside the workspace' }

    const resolved = verdict.resolvedPath ?? abs
    const secret = deniedSegment(resolved, root)
    if (secret) return { ok: false, reason: `'${secret}' is on the secrets denylist` }

    return { ok: true, path: resolved }
  }

  return {
    slug,
    root,
    check,
    resolve(candidate: string): string {
      const r = check(candidate)
      if (!r.ok) throw new SandboxViolation(`${candidate}: ${r.reason}`)
      return r.path
    },
  }
}

/** Open an existing workspace. Throws if it is not there. */
export function openWorkspace(dataDir: string, slug: string): Workspace {
  if (!isValidSlug(slug)) throw new SandboxViolation(`'${slug}' is not a valid project slug`)
  const root = join(projectsRoot(dataDir), slug)
  if (!existsSync(root)) throw new SandboxViolation(`workspace '${slug}' does not exist`)
  return makeWorkspace(slug, realpathSync(root))
}

/** Create the workspace if needed, then open it. */
export function ensureWorkspace(dataDir: string, slug: string): Workspace {
  if (!isValidSlug(slug)) throw new SandboxViolation(`'${slug}' is not a valid project slug`)
  const root = join(projectsRoot(dataDir), slug)
  mkdirSync(root, { recursive: true })
  return makeWorkspace(slug, realpathSync(root))
}

/** Exported for the denylist tests; not part of the tool surface. */
export const __testing = { SECRET_PATTERNS, deniedSegment }
