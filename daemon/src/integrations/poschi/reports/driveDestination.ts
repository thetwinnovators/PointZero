// daemon/src/integrations/poschi/reports/driveDestination.ts
//
// The one folder reports go to, and how it comes to exist.
//
// ── Why FlowAgent makes the folder rather than being given one ───────────────
//
// The grant is `drive.file`, which is per-file: it sees only files this app
// created or the user explicitly opened into it. That is the point — the upload
// path physically cannot read the rest of the Drive, whatever a future code
// path asks it to do. The cost is that a folder made by hand in the Drive UI is
// invisible here, and `files.create` with it as a parent returns "File not
// found" however correct the id is.
//
// So the app creates the tree itself. It then owns those folders, can find them
// again, and can write into them — while still being unable to see anything
// else. The alternative was widening to full `drive`, which buys the ability to
// use a hand-made folder at the price of read access to everything the user
// owns. That is a bad trade for a report uploader.
//
// ── Idempotent, and by search rather than by memory ──────────────────────────
//
// Every run looks for the folder before making one. A config file that has been
// edited, restored from a backup, or copied to another machine would otherwise
// produce a second "Weekly Reports" alongside the first, and reports would
// start landing in whichever one the config happened to name.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import type { PoschiDeliveryConfig, PoschiDriveDestination } from './types.js'

export const POSCHI_DELIVERY_CONFIG_PATH = join(homedir(), '.flowagent', 'poschi-delivery.json')

/** The tree, outermost first. Nested rather than one folder because reports of
 *  different cadences should not share a listing — an on-demand report beside
 *  fifty weeklies is how the weekly ones stop being read. */
export const DESTINATION_PATH: readonly string[] = [
  'FlowAgent',
  'Poschi Intelligence Reports',
  'Weekly Reports',
] as const

const FOLDER_MIME = 'application/vnd.google-apps.folder'

/** The minimum of the Drive API this needs, named so it can be driven by a
 *  test without a Google account. */
export interface DriveFolders {
  find(name: string, parentId: string | null): Promise<{ id: string } | null>
  create(name: string, parentId: string | null): Promise<{ id: string }>
}

export interface EnsuredFolder {
  folderId: string
  label: string
  /** Which segments this run had to create. Empty on every run after the first,
   *  and worth surfacing: a tree that keeps being re-created means something is
   *  deleting it, or the grant changed and the app can no longer see its own. */
  created: string[]
}

/**
 * Find or create the destination, one segment at a time.
 *
 * Sequential rather than parallel on purpose — each segment is the parent of
 * the next, so there is nothing to overlap, and a burst of creates against the
 * same name is how duplicates appear.
 */
export async function ensureDestinationFolder(
  drive: DriveFolders,
  path: readonly string[] = DESTINATION_PATH,
): Promise<EnsuredFolder> {
  let parentId: string | null = null
  const created: string[] = []

  for (const name of path) {
    const found = await drive.find(name, parentId)
    if (found) {
      parentId = found.id
      continue
    }
    const made = await drive.create(name, parentId)
    created.push(name)
    parentId = made.id
  }

  return {
    folderId: parentId!,
    label: path.join(' / '),
    created,
  }
}

/** The Drive API, narrowed to the two calls above.
 *
 *  `trashed=false` matters: a trashed folder is still findable and still
 *  accepts uploads, so without it reports would quietly continue landing in a
 *  folder the user believed they had deleted. */
export function driveFolders(drive: {
  files: {
    list(params: any): Promise<{ data: { files?: Array<{ id?: string | null }> } }>
    create(params: any): Promise<{ data: { id?: string | null } }>
  }
}): DriveFolders {
  const escape = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
  return {
    async find(name, parentId) {
      const q = [
        `mimeType='${FOLDER_MIME}'`,
        `name='${escape(name)}'`,
        'trashed=false',
        parentId ? `'${escape(parentId)}' in parents` : "'root' in parents",
      ].join(' and ')
      const res = await drive.files.list({ q, fields: 'files(id,name)', pageSize: 10 })
      const first = res.data.files?.[0]
      return first?.id ? { id: first.id } : null
    },
    async create(name, parentId) {
      const res = await drive.files.create({
        requestBody: {
          name,
          mimeType: FOLDER_MIME,
          parents: parentId ? [parentId] : undefined,
        },
        fields: 'id',
      })
      if (!res.data.id) throw new Error(`Drive did not return an id for folder "${name}"`)
      return { id: res.data.id }
    },
  }
}

// ── Config ───────────────────────────────────────────────────────────────────

/** The recipient allow-list, as the spec names it. One entry, and an address
 *  cannot be supplied anywhere else in the delivery path. */
export function defaultDeliveryConfig(
  googleAccount: string,
  destination: { folderId: string; label: string },
): PoschiDeliveryConfig {
  return {
    allowedRecipients: [{
      id: 'poschi-report-sender',
      label: 'Poschi Intelligence Report Sender',
      email: 'info@thetwinnovators.com',
      active: true,
      allowedChannels: ['email'],
    }],
    allowExternalRecipients: false,
    requireApprovalForSend: true,
    driveDestination: {
      googleAccount,
      folderId: destination.folderId,
      label: destination.label,
      // Read by the package builder purely so a config that widens them fails
      // loudly. No code path honours any of them being true.
      allowArbitraryFolders: false,
      allowPublicSharing: false,
      allowExternalSharing: false,
    } satisfies PoschiDriveDestination,
  }
}

export function loadDeliveryConfig(path: string = POSCHI_DELIVERY_CONFIG_PATH): PoschiDeliveryConfig | null {
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as PoschiDeliveryConfig
  } catch {
    // Null is "not set up", which is a normal state. A half-parsed config would
    // be worse than none: it would look configured and behave unpredictably.
    return null
  }
}

export function saveDeliveryConfig(
  config: PoschiDeliveryConfig,
  path: string = POSCHI_DELIVERY_CONFIG_PATH,
): void {
  writeFileSync(path, JSON.stringify(config, null, 2), 'utf8')
}
