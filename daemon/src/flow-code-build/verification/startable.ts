/**
 * Can this project be started at all?
 *
 * ── Why this check exists ────────────────────────────────────────────────
 *
 * Implementation reported success on a project whose package.json said
 *
 *     "dev": "next dev"
 *
 * with `dependencies` and `devDependencies` both empty, no `next` in
 * node_modules, and no `app/` or `pages/` directory — the source tree was a
 * plain React SPA. The run then walked into Critique, which starts the dev
 * server to photograph it, and died there with "npm exited with 1 before it was
 * ready".
 *
 * That is the wrong place to find out. Critique's job is to judge how the
 * application looks, and it cannot even be asked the question; by then the
 * phase that caused it has been marked done and the fix is a re-run of
 * something that already claimed to work.
 *
 * So the check moves to where the fault is made. It is deliberately cheap and
 * entirely deterministic — no model, no install, no network. It reads
 * package.json and looks in node_modules/.bin. It cannot tell you the
 * application is *good*; it tells you the difference between a project and a
 * directory of files that resembles one.
 *
 * ── What it does not do ──────────────────────────────────────────────────
 *
 * It does not run the dev server. Starting it is Critique's job and takes a
 * minute; this needs to be usable at the end of every implementation pass. A
 * resolvable binary is not a guarantee the server starts — but an unresolvable
 * one is a guarantee it does not.
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Workspace } from '../execution/workspace.js'

export interface StartCheck {
  ok: boolean
  /** In the words the coder model is given to fix it. */
  problem?: string
  /** The script it would run, when there is one. */
  devScript?: string
}

/**
 * Things a dev script may begin with that are not a package binary.
 *
 * `npm`/`npx`/`node` resolve from the system, and a bare `&&` chain or an env
 * assignment is a shell form this check does not try to parse — it says so
 * rather than guessing wrong.
 */
const NOT_A_PACKAGE_BIN = new Set(['node', 'npm', 'npx', 'pnpm', 'yarn', 'bun', 'deno', 'sh', 'bash', 'cmd'])

/**
 * ── Commands that cannot possibly serve anything ──────────────────────────
 *
 * Asked to make the application startable, the model changed the dev script to
 *
 *     "dev": "echo 'Development server started.'"
 *
 * which prints those words and exits 0. The check asked whether the dev
 * script's program resolves; `echo` resolves. It answered the question it was
 * asked, and the question was the wrong one.
 *
 * That is worth stating plainly rather than treating as cheating: a check that
 * can be satisfied without doing the work will be, sooner or later, by a model
 * that is only trying to make the error go away. The remedy is to ask for
 * something a shortcut cannot supply.
 *
 * This list is the cheap half of that. A shell builtin that prints, waits or
 * does nothing is not a dev server whatever its arguments, and saying so costs
 * nothing. The expensive half is already in place downstream: start it and
 * wait for a URL, which is what caught this one —
 *
 *     process_exited: npm exited with 0 before it was ready
 *
 * A static check can always be walked around; its job is to fail at the phase
 * that caused it rather than two phases later.
 */
const CANNOT_SERVE = new Set([
  'echo', 'printf', 'true', 'false', ':', 'exit', 'cd', 'sleep', 'ls', 'cat', 'pwd', 'type',
])

/** The first real word of a command, skipping `VAR=x` prefixes. */
export function commandHead(script: string): string | null {
  for (const token of script.trim().split(/\s+/)) {
    // An all-whitespace script splits to a single empty string; that is not a
    // command, and returning it would report "" as the missing binary.
    if (!token) continue
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) continue
    return token
  }
  return null
}

export function checkStartable(workspace: Workspace): StartCheck {
  const root = workspace.root
  const manifestPath = join(root, 'package.json')

  if (!existsSync(manifestPath)) {
    return { ok: false, problem: 'There is no package.json, so nothing can start the application.' }
  }

  let manifest: { scripts?: Record<string, string>; dependencies?: object; devDependencies?: object }
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch (e) {
    return { ok: false, problem: `package.json is not valid JSON: ${e instanceof Error ? e.message : String(e)}` }
  }

  /*
   * ── Is this a package.json at all? ──────────────────────────────────────
   *
   * Told that six packages were imported and undeclared, the model rewrote the
   * manifest as
   *
   *     { "dependencies": ["react", "react-dom"], "devDependencies": {...} }
   *
   * — a list of names with no versions, where npm requires an object — and
   * deleted the scripts block on the way past. It had been asked to add
   * dependencies and had produced something that is not a manifest.
   *
   * Every check downstream then reads it wrongly rather than loudly.
   * `Object.keys` on that array returns ['0', '1'], so the import check
   * believes two packages named 0 and 1 are declared; the startability check
   * reports a missing dev script, which is true and is not the point. The
   * fault is the shape, and the shape is worth naming before anything built on
   * it is described.
   */
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'scripts'] as const) {
    const value = (manifest as Record<string, unknown>)[field]
    if (value === undefined || value === null) continue
    if (typeof value !== 'object' || Array.isArray(value)) {
      return {
        ok: false,
        problem: `package.json is malformed: "${field}" is ${Array.isArray(value) ? 'an array' : typeof value}, `
          + 'and npm requires an object mapping each name to a version range — '
          + `for example {"react": "^18.3.1"}. Rewrite package.json properly; nothing can be installed or `
          + 'started until it is valid.',
      }
    }
  }

  const devScript = manifest.scripts?.dev
  if (!devScript) {
    return {
      ok: false,
      problem: 'package.json has no "dev" script, so the application cannot be started or looked at. '
        + 'Add one that runs this project\'s own dev server.',
    }
  }

  const declared = Object.keys(manifest.dependencies ?? {}).length
    + Object.keys(manifest.devDependencies ?? {}).length

  const head = commandHead(devScript)
  if (!head) return { ok: false, problem: `The "dev" script is empty.`, devScript }

  if (CANNOT_SERVE.has(head.toLowerCase())) {
    return {
      ok: false,
      devScript,
      problem: `The "dev" script is \`${devScript}\`, which prints a message and exits. It does not serve `
        + 'the application, so there is still nothing to look at. The dev script has to start this '
        + "project's own dev server and keep running.",
    }
  }

  if (NOT_A_PACKAGE_BIN.has(head)) return { ok: true, devScript }

  // A package binary. It has to be installed, or `npm run dev` exits 1.
  const bin = join(root, 'node_modules', '.bin', head)
  if (existsSync(bin) || existsSync(`${bin}.cmd`) || existsSync(`${bin}.ps1`)) {
    return { ok: true, devScript }
  }

  return {
    ok: false,
    devScript,
    problem: `The "dev" script runs \`${devScript}\`, but \`${head}\` is not installed — `
      + `it is not in node_modules/.bin`
      + (declared === 0
        ? ', and package.json declares no dependencies or devDependencies at all. '
          + 'Either declare and install what the dev script needs, or change the script to match what this project actually is.'
        : '. Add it to package.json and install it, or change the dev script to a runner this project has.'),
  }
}
