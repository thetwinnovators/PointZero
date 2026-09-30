/**
 * Does the project import things it never declared?
 *
 * ── Why this exists ──────────────────────────────────────────────────────
 *
 * Implementation finished a coherent React application — twenty files, right
 * domain, no framework contamination — and Critique could not start it:
 *
 *     MODULE_NOT_FOUND at vite.config.ts:24
 *
 * vite.config.ts imported `@vitejs/plugin-react-swc`, and package.json declared
 * exactly one dependency: `vite`. No react, no react-dom, no plugin. The same
 * shape, worse, had produced `"dev": "next dev"` with both dependency lists
 * empty on an earlier run.
 *
 * The startability check passes both, and says so in its own file: a resolvable
 * binary is not a guarantee the server starts. `vite` did resolve. What the
 * source *imports* is a different question from what the dev script *runs*, and
 * nothing was asking it.
 *
 * It is a question deterministic code can answer completely. No model is needed
 * to read an import statement.
 *
 * ── Two different faults, deliberately not merged ────────────────────────
 *
 * **Missing** — imported, not declared, and not in node_modules. The
 * application cannot start. This blocks.
 *
 * **Undeclared** — imported and present in node_modules, but absent from
 * package.json. It works on this machine right now and breaks for anyone who
 * installs from the manifest, which is a real fault and not one to stop a build
 * over. This warns.
 *
 * Collapsing them would mean either blocking on something that runs, or
 * shrugging at something that cannot.
 *
 * ── The parsing is lexical, and says so ──────────────────────────────────
 *
 * Regexes over comment-stripped source, not a parser. That is enough for the
 * import forms a scaffold writes and will miss exotic ones — a specifier built
 * at runtime, say. Erring toward silence is deliberate: a check that invents
 * missing dependencies would be turned off within a week, and then the real
 * ones stop being caught too.
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join, extname } from 'node:path'
import { builtinModules } from 'node:module'
import type { Workspace } from '../execution/workspace.js'

export interface ImportProblem {
  /** The package, as package.json would name it. */
  pkg: string
  /** Where it was imported, workspace-relative, first occurrence. */
  file: string
}

export interface ImportCheck {
  ok: boolean
  /** Imported, undeclared, and not installed: the application cannot run. */
  missing: ImportProblem[]
  /** Imported and installed, but not in package.json: breaks a fresh install. */
  undeclared: ImportProblem[]
  /** In the words the coder model is given to fix it. */
  problem?: string
  /** How many files were read, so "found nothing" can be told from "looked at nothing". */
  scanned: number
}

const SOURCE_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'])
const SKIP_DIRS = new Set(['node_modules', '.git', '.flow', 'dist', 'build', 'coverage', '.vite'])

/** `fs`, `node:fs`, `path/posix` — none of which belong in package.json. */
const BUILTINS = new Set([
  ...builtinModules,
  ...builtinModules.map((m) => `node:${m}`),
])

function sourceFiles(root: string, dir = root, out: string[] = []): string[] {
  let entries: string[]
  try { entries = readdirSync(dir) } catch { return out }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry)) continue
    const full = join(dir, entry)
    let stat
    try { stat = statSync(full) } catch { continue }
    if (stat.isDirectory()) sourceFiles(root, full, out)
    else if (SOURCE_EXTS.has(extname(entry))) out.push(full)
  }
  return out
}

/** Comments out, so a specifier inside one is not mistaken for an import. */
function withoutComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
}

const SPECIFIER_PATTERNS = [
  /\bimport\s+[\s\S]*?\bfrom\s*['"]([^'"]+)['"]/g,  // import x from 'p'
  /\bimport\s*['"]([^'"]+)['"]/g,                    // import 'p'
  /\bexport\s+[\s\S]*?\bfrom\s*['"]([^'"]+)['"]/g,   // export { x } from 'p'
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,         // require('p')
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,          // import('p')
]

/**
 * The package a specifier belongs to.
 *
 * `react-dom/client` is react-dom. `@vitejs/plugin-react/x` is
 * @vitejs/plugin-react. Anything relative or absolute is a file in this
 * project and not a dependency at all.
 */
export function packageOf(specifier: string): string | null {
  if (!specifier) return null
  // A file in this project, by one route or another.
  if (specifier.startsWith('.') || specifier.startsWith('/')) return null
  /*
   * Path aliases, which are not packages.
   *
   * `~/x` and `@/x` are conventions a bundler resolves to a directory, and
   * `#x` is Node's own subpath imports. The first version of this reported `~`
   * as a missing dependency — one false positive out of seven findings, which
   * is exactly how a check like this gets switched off, and then the six real
   * ones stop being caught too.
   */
  if (specifier.startsWith('~') || specifier.startsWith('#') || specifier.startsWith('@/')) return null
  // A virtual module, or a URL scheme; vite and friends use both.
  if (specifier.startsWith('\u0000')) return null
  if (specifier.includes(':') && !specifier.startsWith('node:')) return null
  if (BUILTINS.has(specifier)) return null

  const parts = specifier.split('/')
  if (specifier.startsWith('@')) {
    const scope = parts[0]
    const name = parts[1]
    // A scope with nothing in it is an alias, not a package.
    if (!scope || scope === '@' || !name) return null
    const pkg = `${scope}/${name}`
    return BUILTINS.has(pkg) ? null : pkg
  }
  const pkg = parts[0]
  if (!pkg) return null
  return BUILTINS.has(pkg) ? null : pkg
}

export function checkImports(workspace: Workspace): ImportCheck {
  const root = workspace.root
  const manifestPath = join(root, 'package.json')

  let declared = new Set<string>()
  if (existsSync(manifestPath)) {
    try {
      const m = JSON.parse(readFileSync(manifestPath, 'utf8'))
      declared = new Set([
        ...Object.keys(m.dependencies ?? {}),
        ...Object.keys(m.devDependencies ?? {}),
        ...Object.keys(m.peerDependencies ?? {}),
        ...Object.keys(m.optionalDependencies ?? {}),
      ])
    } catch { /* an unreadable manifest is checkStartable's to report */ }
  }

  const files = sourceFiles(root)
  const firstSeen = new Map<string, string>()

  for (const file of files) {
    let text: string
    try { text = withoutComments(readFileSync(file, 'utf8')) } catch { continue }
    for (const pattern of SPECIFIER_PATTERNS) {
      pattern.lastIndex = 0
      let match: RegExpExecArray | null
      while ((match = pattern.exec(text)) !== null) {
        const specifier = match[1]
        const pkg = specifier ? packageOf(specifier) : null
        if (pkg && !firstSeen.has(pkg)) {
          firstSeen.set(pkg, file.slice(root.length + 1).replace(/\\/g, '/'))
        }
      }
    }
  }

  const missing: ImportProblem[] = []
  const undeclared: ImportProblem[] = []
  for (const [pkg, file] of firstSeen) {
    if (declared.has(pkg)) continue
    const installed = existsSync(join(root, 'node_modules', pkg))
    ;(installed ? undeclared : missing).push({ pkg, file })
  }

  const check: ImportCheck = { ok: missing.length === 0, missing, undeclared, scanned: files.length }
  if (missing.length > 0) {
    const list = missing.map((m) => `${m.pkg} (imported by ${m.file})`).join(', ')
    check.problem = `The project imports ${missing.length} package(s) that are neither declared in `
      + `package.json nor installed, so it cannot start: ${list}. `
      + 'Add them to package.json and install them, or stop importing them.'
  }
  return check
}
