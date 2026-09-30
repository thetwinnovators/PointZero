# 0003 — Windows `.cmd` shims resolve to their JavaScript entry point

**Status:** accepted (M1)

## Context

On Windows `npm` is `npm.cmd`, a batch wrapper. Node 20 stopped executing `.cmd`
files without a shell (CVE-2024-27980: `cmd.exe` re-parses the joined argument
string, so an argument containing `&` becomes a second command). The M1
acceptance run failed on this immediately:

```
FAIL  threw: command_failed: spawn npm ENOENT
```

Two obvious ways out, both bad. `shell: true` reintroduces precisely the
injection the argv array exists to prevent — and a model supplies those
arguments. Refusing to run npm leaves the feature unable to build anything on
the platform FlowAgent actually runs on.

## Decision

`execution/resolveExecutable.ts` maps a shim to the script behind it and runs
that with the Node binary already executing this process:

```
npm install vite  →  spawn(process.execPath, [".../npm-cli.js", "install", "vite"])
```

The argument array is passed through untouched; nothing re-parses it. A real
`.exe` (git, node) is used as-is. A shim with no JavaScript behind it is refused
by name with `UnrunnableCommand`, rather than falling back to a shell.

Entry-point locations are a small table (npm, npx, yarn, pnpm) rather than a
guess, because a wrong guess here fails in a way that invites the wrong fix.

## Consequences

- One more thing to maintain if a package manager relocates its entry point. The
  failure is loud and names the command, so it will not be mysterious.
- Non-Windows platforms are untouched: the resolver returns the command as given.
