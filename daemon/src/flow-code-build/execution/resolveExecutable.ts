/**
 * Turning a command name into something `spawn` can run without a shell.
 *
 * On Windows `npm` is `npm.cmd`, a batch wrapper. Node 20 stopped executing
 * `.cmd` files without a shell (CVE-2024-27980: cmd.exe re-parses the joined
 * arguments, so an argument containing `&` becomes a second command). Both ways
 * out of that are bad: passing `shell: true` reintroduces exactly the injection
 * the argv array exists to prevent, and refusing to run npm at all leaves the
 * feature unable to build anything on the platform FlowAgent runs on.
 *
 * So neither. The `.cmd` shims npm installs are wrappers around a JavaScript
 * file sitting a known distance away; this resolves the wrapper to that file
 * and runs it with the Node binary already executing this process. The argument
 * array is passed through untouched and nothing ever re-parses it.
 *
 * A command that is a real `.exe` needs none of this and is used as-is. A
 * wrapper with no JavaScript behind it is refused with its name, rather than
 * quietly falling back to a shell.
 */

import { existsSync } from 'node:fs'
import { join, delimiter } from 'node:path'

export interface ResolvedExecutable {
  /** What to hand `spawn` as the file. */
  file: string
  /** Arguments to put before the caller's own. */
  prefixArgs: string[]
}

/**
 * Where each Node-based CLI keeps its real entry point, relative to the
 * directory holding its `.cmd` shim. These are the layouts npm, yarn and pnpm
 * have installed for years; an unknown shim is refused rather than guessed at.
 */
const JS_ENTRIES: Record<string, string[]> = {
  npm:  [join('node_modules', 'npm', 'bin', 'npm-cli.js')],
  npx:  [join('node_modules', 'npm', 'bin', 'npx-cli.js')],
  yarn: [join('node_modules', 'yarn', 'bin', 'yarn.js')],
  pnpm: [join('node_modules', 'pnpm', 'bin', 'pnpm.cjs'), join('node_modules', 'pnpm', 'bin', 'pnpm.js')],
}

const WINDOWS_EXTS = ['.exe', '.com', '.cmd', '.bat']

function searchPath(): string[] {
  return (process.env.PATH ?? '').split(delimiter).filter(Boolean)
}

/** First hit for `name` + each extension, walking PATH in order. */
function findOnPath(name: string): { path: string; dir: string; ext: string } | null {
  for (const dir of searchPath()) {
    for (const ext of WINDOWS_EXTS) {
      const candidate = join(dir, name + ext)
      if (existsSync(candidate)) return { path: candidate, dir, ext }
    }
  }
  return null
}

/**
 * Is there a program by this name at all?
 *
 * Deliberately separate from `findOnPath`, which searches Windows' executable
 * extensions and would answer "no" to every command on Linux — where an
 * executable is a bare name and CI runs in a node:24 container. The toolkit
 * uses this to settle "there is no such program" before stopping to ask a
 * person whether to run it.
 */
export function programExists(name: string): boolean {
  if (process.platform === 'win32') return findOnPath(name) !== null
  for (const dir of searchPath()) {
    if (existsSync(join(dir, name))) return true
  }
  return false
}

export class UnrunnableCommand extends Error {
  constructor(command: string, detail: string) {
    super(`unrunnable_command: ${command} — ${detail}`)
    this.name = 'UnrunnableCommand'
  }
}

/**
 * @throws UnrunnableCommand when the command cannot be run without a shell.
 */
export function resolveExecutable(command: string): ResolvedExecutable {
  if (process.platform !== 'win32') return { file: command, prefixArgs: [] }

  const found = findOnPath(command)
  if (!found) {
    // Let spawn produce its own ENOENT rather than second-guessing PATH; the
    // message it gives names the command, which is what the agent needs.
    return { file: command, prefixArgs: [] }
  }

  if (found.ext === '.exe' || found.ext === '.com') {
    return { file: found.path, prefixArgs: [] }
  }

  // A .cmd or .bat shim. Only runnable if we can find the script behind it.
  const entries = JS_ENTRIES[command.toLowerCase()]
  if (entries) {
    for (const rel of entries) {
      const js = join(found.dir, rel)
      if (existsSync(js)) return { file: process.execPath, prefixArgs: [js] }
    }
  }

  throw new UnrunnableCommand(
    command,
    `${found.path} is a batch wrapper and no JavaScript entry point was found beside it. `
    + 'Running it would require a shell, which would re-parse the arguments.',
  )
}

export const __testing = { JS_ENTRIES, findOnPath }
