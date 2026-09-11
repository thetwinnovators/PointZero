// daemon/src/core/contracts/ids.ts
//
// Identity for every OS record.
//
// Prefixed ids are not decoration. A bare uuid in an audit row, an approval
// request or a graph edge tells you nothing about what it points at, and the
// records here cross-reference each other constantly — a task cites a goal, an
// approval cites a task, an outcome cites a decision. When one of those
// references is wrong, the prefix is what makes it obvious rather than a
// silent lookup miss.

import { randomUUID } from 'node:crypto'

export const ID_PREFIX = {
  goal: 'goal',
  plan: 'plan',
  step: 'step',
  task: 'task',
  run: 'run',
  event: 'evt',
  approval: 'apr',
  audit: 'aud',
  evidence: 'evd',
  decision: 'dec',
  outcome: 'out',
  lesson: 'les',
  experiment: 'exp',
  review: 'rev',
  signal: 'sig',
} as const

export type RecordKind = keyof typeof ID_PREFIX

export function newId(kind: RecordKind): string {
  return `${ID_PREFIX[kind]}_${randomUUID().replace(/-/g, '').slice(0, 20)}`
}

/** Whether an id is of the kind a field claims to hold. Used at repository
 *  boundaries so a mis-wired reference fails where it is written rather than
 *  where it is eventually read. */
export function isId(kind: RecordKind, value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(`${ID_PREFIX[kind]}_`)
}

/** The kind an id belongs to, or null when it matches no known prefix. */
export function kindOf(id: string): RecordKind | null {
  const prefix = String(id ?? '').split('_')[0]
  for (const [kind, p] of Object.entries(ID_PREFIX)) {
    if (p === prefix) return kind as RecordKind
  }
  return null
}

export const nowIso = (): string => new Date().toISOString()
