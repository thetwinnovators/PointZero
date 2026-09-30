/**
 * Where a phase's output goes.
 *
 * `.flow/build/` inside the workspace, alongside the application rather than in
 * a database, for one reason: these are the files a person reads when they want
 * to know why the build did what it did. A blueprint that only exists as a
 * BLOB is a blueprint nobody will ever open.
 *
 * Written through the workspace jail like everything else — a phase has no more
 * right to an arbitrary path than a tool does.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Workspace } from '../execution/workspace.js'

export const BUILD_DIR = '.flow/build'

export function writeArtifact(workspace: Workspace, relPath: string, contents: string): string {
  return writeWorkspaceFile(workspace, `${BUILD_DIR}/${relPath}`, contents)
}

/**
 * Write anywhere in the workspace — for the things that are part of the
 * application rather than the record of building it, like `tokens/tokens.css`.
 * Still through the jail; a phase gets no more reach than a tool does.
 */
export function writeWorkspaceFile(workspace: Workspace, relPath: string, contents: string): string {
  const abs = workspace.resolve(relPath)
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, contents, 'utf8')
  return relPath
}

/** Markdown list, or an explicit line saying there were none. */
export function bullets(items: string[], emptyNote = '_None recorded._'): string {
  return items.length ? items.map((i) => `- ${i}`).join('\n') : emptyNote
}
