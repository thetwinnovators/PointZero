/**
 * Which commands run on their own, which stop and ask, and which never run.
 *
 * Spec §6 gives three tiers. The shape that matters is the default: anything
 * not recognised lands in `ask`, never in `auto`. A model that invents a
 * command gets a dialog, not execution.
 *
 * `never` is not "ask with extra steps" — there is no approval path to it.
 * Those entries are the ones where a yes would be meaningless because the user
 * cannot see what they are agreeing to: re-entering a shell throws away the
 * argv safety the whole layer rests on, and `--no-verify` is a request to make
 * a check stop reporting rather than to make it pass.
 */

import { isCommandAllowed } from '../../sandbox/commandPolicy.js'

export type Tier = 'auto' | 'ask' | 'never'

export interface Classification {
  tier: Tier
  /** Shown to the user on an approval card, and stored with the decision. */
  reason: string
  /**
   * Stable identity for "Allow for project" grants — `npm:install`, not `npm`.
   * Granting one npm subcommand must not grant the rest of npm.
   */
  key: string
}

/**
 * Re-entering a shell or an interpreter hands back every guarantee this layer
 * provides: argv arrays, no metacharacters, a known command name. Approving it
 * would be approving whatever string follows.
 */
const SHELL_REENTRY = ['sh', 'bash', 'zsh', 'fish', 'cmd', 'powershell', 'pwsh', 'wsl']

/** Privilege escalation and machine-level state. Not the build's business. */
const SYSTEM = [
  'sudo', 'su', 'doas', 'runas',
  'shutdown', 'reboot', 'halt', 'systemctl', 'launchctl', 'service',
  'reg', 'regedit', 'netsh', 'sc', 'wmic', 'diskpart',
  'ssh', 'scp', 'sftp', 'rsync',
]

/** git subcommands that are safe to run unattended inside the workspace. */
const GIT_AUTO = new Set(['status', 'diff', 'add', 'commit', 'log', 'show', 'rev-parse', 'branch'])

/** git subcommands that publish, rewrite history, or reach outside the repo. */
const GIT_NEVER = new Set(['push', 'remote', 'clone', 'submodule'])

/** npm subcommands that change the dependency tree. Always ask (spec §6). */
const NPM_INSTALLS = new Set(['install', 'i', 'add', 'ci', 'update', 'upgrade', 'uninstall', 'remove', 'rm', 'link'])

/** npm subcommands that only read. */
const NPM_AUTO_READS = new Set(['run', 'test', 'start', 'ls', 'list', 'audit', 'why', 'view', 'outdated'])

export interface ClassifyOptions {
  /** Script names from the workspace's own package.json. */
  scripts: string[]
}

const never = (key: string, reason: string): Classification => ({ tier: 'never', key, reason })
const ask = (key: string, reason: string): Classification => ({ tier: 'ask', key, reason })
const auto = (key: string, reason: string): Classification => ({ tier: 'auto', key, reason })

/**
 * Reuse the shared hygiene rules — no path separators, no shell
 * metacharacters — without duplicating their regexes here. Passing the command
 * as its own allowlist isolates those two checks from the membership check,
 * which this module does itself.
 */
function isHygienic(command: string): boolean {
  return isCommandAllowed(command, [command]).ok
}

export function classifyCommand(command: string, args: string[], opts: ClassifyOptions): Classification {
  if (typeof command !== 'string' || command.trim() === '') {
    return never('invalid', 'command must be a non-empty string')
  }
  if (!isHygienic(command)) {
    return never(
      'invalid',
      'command name contains a path separator or shell metacharacter; pass arguments in the args array',
    )
  }

  const name = command.toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/i, '')
  const sub = (args[0] ?? '').toLowerCase()

  if (SHELL_REENTRY.includes(name)) {
    return never(`${name}`, 'running a shell would discard the argv isolation every other command relies on')
  }
  if (SYSTEM.includes(name)) {
    return never(`${name}`, 'modifies the machine or reaches another host; outside any build workspace')
  }

  if (name === 'git') {
    if (GIT_NEVER.has(sub)) {
      return never(`git:${sub}`, `git ${sub} publishes or rewrites beyond the workspace`)
    }
    if (args.includes('--no-verify') || (sub === 'commit' && args.includes('-n'))) {
      return never('git:no-verify', 'skipping hooks makes a check stop reporting rather than pass')
    }
    if (GIT_AUTO.has(sub)) return auto(`git:${sub}`, `git ${sub} is read-only or workspace-local`)
    return ask(`git:${sub || 'other'}`, `git ${sub || '(no subcommand)'} is not on the unattended list`)
  }

  if (name === 'npm' || name === 'pnpm' || name === 'yarn') {
    if (NPM_INSTALLS.has(sub)) {
      return ask(`${name}:${sub}`, 'changes the dependency tree')
    }
    if (sub === 'run' || sub === 'run-script') {
      const script = args[1] ?? ''
      return opts.scripts.includes(script)
        ? auto(`${name}:run:${script}`, `'${script}' is a script in this workspace's package.json`)
        : ask(`${name}:run:${script}`, `'${script}' is not a script in this workspace's package.json`)
    }
    // `npm test` / `npm start` are the script, spelled without `run`.
    if ((sub === 'test' || sub === 'start') && opts.scripts.includes(sub)) {
      return auto(`${name}:run:${sub}`, `'${sub}' is a script in this workspace's package.json`)
    }
    if (NPM_AUTO_READS.has(sub)) return auto(`${name}:${sub}`, `${name} ${sub} only reads`)
    return ask(`${name}:${sub || 'other'}`, `${name} ${sub || '(no subcommand)'} is not on the unattended list`)
  }

  // `npx <thing>` fetches and runs arbitrary code. Always ask, named by target.
  if (name === 'npx' || name === 'pnpx' || name === 'bunx') {
    return ask(`${name}:${sub || 'other'}`, `${name} downloads and executes '${sub || 'a package'}'`)
  }

  return ask(name, 'not a recognised build command')
}

export const __testing = { SHELL_REENTRY, SYSTEM, GIT_AUTO, GIT_NEVER, NPM_INSTALLS }
