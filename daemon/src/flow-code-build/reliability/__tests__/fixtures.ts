/**
 * Fixtures for the reliability regression harness.
 *
 * Every one of these reproduces something that actually happened on
 * 2026-09-30, rather than a failure mode somebody imagined. They exist so the
 * invariants can be asserted before the code that enforces them is written,
 * and so the next person can reproduce any of it in a second rather than in an
 * afternoon.
 *
 * ── Isolation ────────────────────────────────────────────────────────────
 *
 * Nothing here touches ~/.flowagent. Workspaces are made under the OS temp
 * directory and removed by the caller; the stub model server binds port 0 and
 * is closed in a `finally`. A fixture that reached a real workspace could
 * destroy a user's project while proving that projects are not destroyed.
 */

import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { createServer, type Server, type ServerResponse } from 'node:http'
import { ensureWorkspace, type Workspace } from '../../execution/workspace.js'

// ── Workspaces ─────────────────────────────────────────────────────────────

export interface TempWorkspace {
  root: string
  /** Write a file, creating parents. Returns the absolute path. */
  file(rel: string, body: string): string
  /** The real jailed Workspace, not a stand-in for one. */
  asWorkspace(): Workspace
  cleanup(): void
}

/**
 * A throwaway workspace built by the real `ensureWorkspace`.
 *
 * Deliberately not a hand-made object with a `resolve` that joins paths: the
 * traversal, symlink and secrets cases are only worth anything if they run
 * against the boundary the product actually uses. A fixture with a permissive
 * resolve would pass every one of them while proving nothing.
 */
export function tempWorkspace(prefix = 'fcb-rel-'): TempWorkspace {
  const dataDir = mkdtempSync(join(tmpdir(), prefix))
  const workspace = ensureWorkspace(dataDir, 'fixture')
  return {
    root: workspace.root,
    file(rel, body) {
      const full = join(workspace.root, rel)
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, body, 'utf8')
      return full
    },
    asWorkspace: () => workspace,
    // The whole data dir, so the projects/ parent goes too.
    cleanup() { rmSync(dataDir, { recursive: true, force: true }) },
  }
}

/** A directory outside the workspace, for the escape cases. */
export function tempOutside(): { root: string; cleanup(): void } {
  const root = mkdtempSync(join(tmpdir(), 'fcb-outside-'))
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) }
}

/**
 * A symlink pointing out of the workspace.
 *
 * Returns null where the platform refuses to make one — Windows needs
 * Developer Mode or elevation, and a test that silently passes because no link
 * was created is worse than one that is skipped out loud.
 */
export function linkEscape(ws: TempWorkspace, name: string, target: string): string | null {
  try {
    const link = join(ws.root, name)
    symlinkSync(target, link, 'junction')
    return link
  } catch {
    return null
  }
}

// ── package.json, in every shape it arrived in ─────────────────────────────

export const MANIFESTS = {
  /** What a correct one looks like. */
  valid: {
    name: 'gym-bookings', version: '0.0.0', private: true,
    scripts: { dev: 'vite', build: 'vite build', test: 'vitest run' },
    dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1' },
    devDependencies: { vite: '^5.4.2' },
  },

  /**
   * Written by the model on 2026-09-30 when told six packages were imported
   * and undeclared: a list of names with no versions, where npm requires an
   * object — and the scripts, name and version gone with it.
   */
  dependenciesAsArray: {
    dependencies: ['react', 'react-dom'],
    devDependencies: { '@vitejs/plugin-react-swc': '^4.0.0', 'styled-components': '^5.3.6' },
  },

  /** Right container, wrong values. A version is a string, not a number. */
  badDependencyValues: {
    name: 'gym-bookings', version: '0.0.0',
    scripts: { dev: 'vite' },
    dependencies: { react: 18, 'react-dom': { version: '^18' } },
  },

  /** Adding one dependency must not cost the fields already there. */
  strippedOfFields: {
    dependencies: { react: '^18.3.1' },
  },

  /** The dev script that said the server had started, and exited. */
  echoDevScript: {
    name: 'gym-bookings', version: '0.0.0',
    scripts: { dev: "echo 'Development server started.'" },
    dependencies: { react: '^18.3.1' },
  },

  /** A Next.js dev script in a project with nothing declared or installed. */
  nextWithNothing: {
    scripts: { dev: 'next dev', build: 'next build' },
    dependencies: {}, devDependencies: {},
  },
} as const

export const writeManifest = (ws: TempWorkspace, manifest: unknown): string =>
  ws.file('package.json', `${JSON.stringify(manifest, null, 2)}\n`)

// ── A stand-in for Ollama, made to fail on purpose ─────────────────────────

export type StubBehaviour =
  /** Answers normally. */
  | 'ok'
  /** Accepts the connection and destroys it: a runner being evicted. */
  | 'reset'
  /** Accepts the request and never replies: a wedged server. */
  | 'silent'
  /** Answers a tool request with the call as text in the message content. */
  | 'prose_tool_call'

export interface StubModel {
  url: string
  /** How many /api/chat or /api/generate requests arrived. */
  calls(): number
  close(): Promise<void>
}

export async function stubModelServer(behaviour: StubBehaviour): Promise<StubModel> {
  let calls = 0
  const json = (res: ServerResponse, body: unknown) => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(body))
  }

  const server: Server = createServer((req, res) => {
    // Capability probes always answer, so a test of generation is a test of
    // generation rather than of discovery.
    if (req.url?.includes('/api/show')) {
      json(res, { capabilities: ['completion', 'tools'] })
      return
    }
    if (req.url?.includes('/api/tags')) {
      json(res, { models: [{ name: 'stub-model' }] })
      return
    }

    calls++
    switch (behaviour) {
      case 'reset':
        req.socket.destroy()
        return
      case 'silent':
        return // accepted, never answered
      case 'prose_tool_call':
        json(res, {
          message: {
            content: '{"name": "write_file", "arguments": {"path": "hello.txt", "content": "hi"}}',
            tool_calls: [],
          },
        })
        return
      default:
        json(res, { message: { content: 'BUILD_HEALTH_OK', tool_calls: [] }, response: 'BUILD_HEALTH_OK', done: true })
    }
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as { port: number }
  return {
    url: `http://127.0.0.1:${port}`,
    calls: () => calls,
    close: () => new Promise<void>((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()) }),
  }
}

/** A port nothing is listening on, for connection-refused. */
export const REFUSED_URL = 'http://127.0.0.1:49517'

/**
 * A host that does not resolve.
 *
 * `.invalid` is reserved by RFC 2606 precisely so it can never be registered,
 * which makes this a DNS failure everywhere rather than a lookup that succeeds
 * on somebody's network.
 */
export const DNS_FAILURE_URL = 'http://flowagent-fixture.invalid'

// ── Commands ───────────────────────────────────────────────────────────────

/** A script that exits non-zero with output on stderr, like a failed install. */
export function failingScript(ws: TempWorkspace, exitCode = 1): string {
  return ws.file('fail.mjs', [
    "console.error('npm ERR! code ERESOLVE')",
    "console.error('npm ERR! could not resolve dependency')",
    `process.exit(${exitCode})`,
  ].join('\n'))
}

/**
 * A failing script with a message of its own, for the "different failures"
 * case.
 *
 * The word has to be a word. `signatureOf` normalises digits to `<n>`, quite
 * deliberately — the same error reported at a different line number is the
 * same error — so "failure 1" and "failure 2" share a fingerprint and would
 * test the opposite of what they appear to.
 */
export function failingScriptSaying(ws: TempWorkspace, word: string): string {
  return ws.file(`fail-${word}.mjs`, [
    `console.error('npm ERR! ${word} could not be resolved')`,
    'process.exit(1)',
  ].join('\n'))
}

/** A script that reads stdin and reports what it got, for the prompt case. */
export function stdinScript(ws: TempWorkspace): string {
  return ws.file('ask.mjs', [
    "process.stdout.write('Do you want to install it? (yes/no): ')",
    "process.stdin.setEncoding('utf8')",
    'process.stdin.on(\'data\', () => process.exit(0))',
    "process.stdin.on('end', () => { console.log('\\nno answer, stopping'); process.exit(1) })",
  ].join('\n'))
}
