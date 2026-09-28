import { realpathSync, existsSync } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'

export interface PathCheckResult {
  ok: boolean
  reason?: string
  resolvedPath?: string
}

const DENY_SEGMENTS = [
  /[\\/]\.ssh([\\/]|$)/i,
  /[\\/]\.aws([\\/]|$)/i,
  /[\\/]\.flowagent[\\/]daemon\.json$/i,
  /^\/etc([\\/]|$)/i,
  /^\/sys([\\/]|$)/i,
  /^\/proc([\\/]|$)/i,
]

// Resolve symlinks even when the path itself is not there yet.
//
// This used to give up on a path that does not exist and return it as written.
// That is the case a write takes — the file is created, so it is absent when it
// is checked — and it meant a symlinked directory inside an allowed root let a
// write land anywhere on the disk: `<root>/link/new.txt` never had `link`
// resolved, so it still started with `<root>` and was allowed.
//
// So walk up to the deepest ancestor that does exist, resolve that, and put the
// missing segments back. `<root>/link` is real, resolves to wherever it points,
// and the check then sees the path for what it is.
function realResolve(p: string): string {
  const abs = resolve(p)
  if (existsSync(abs)) return realpathSync(abs)

  const missing: string[] = []
  let dir = abs
  while (!existsSync(dir)) {
    const parent = dirname(dir)
    if (parent === dir) return abs // walked to the root and found nothing
    missing.unshift(basename(dir))
    dir = parent
  }
  return join(realpathSync(dir), ...missing)
}

function withTrailingSep(p: string): string {
  return p.endsWith(sep) ? p : p + sep
}

export function isPathAllowed(candidate: string, allowedRoots: string[]): PathCheckResult {
  let resolved: string
  try {
    resolved = realResolve(candidate)
  } catch (err: any) {
    return { ok: false, reason: `cannot resolve path: ${err?.message ?? err}` }
  }

  for (const pat of DENY_SEGMENTS) {
    if (pat.test(resolved)) {
      return { ok: false, reason: `path matches denylist (${pat.source})`, resolvedPath: resolved }
    }
  }

  const resolvedWithSep = withTrailingSep(resolved)
  for (const root of allowedRoots) {
    const rootWithSep = withTrailingSep(realResolve(root))
    if (resolvedWithSep.startsWith(rootWithSep)) {
      return { ok: true, resolvedPath: resolved }
    }
  }

  return { ok: false, reason: 'resolved path is not within allowed roots', resolvedPath: resolved }
}
