// Finding or making the one folder reports go to.
//
// The behaviour worth protecting is idempotence. A config file that has been
// edited, restored from a backup or copied to another machine must not produce
// a second "Weekly Reports" beside the first — reports would then land in
// whichever one the config happened to name, and nobody would notice until
// somebody went looking for last month's.

import { describe, it, expect } from 'vitest'
import {
  ensureDestinationFolder, driveFolders, defaultDeliveryConfig,
  DESTINATION_PATH, type DriveFolders,
} from '../driveDestination.js'

/** An in-memory Drive that behaves like `drive.file`: it can only see folders
 *  this app created, which is the whole constraint being designed around. */
function fakeDrive(seed: Array<{ name: string; id: string; parentId: string | null }> = []) {
  const folders = [...seed]
  let next = 1
  const calls = { find: 0, create: 0 }
  const api: DriveFolders = {
    async find(name, parentId) {
      calls.find++
      const hit = folders.find((f) => f.name === name && f.parentId === parentId)
      return hit ? { id: hit.id } : null
    },
    async create(name, parentId) {
      calls.create++
      const id = `folder_${next++}`
      folders.push({ name, id, parentId })
      return { id }
    },
  }
  return { api, folders, calls }
}

describe('the first run', () => {
  it('creates the whole tree and returns the innermost folder', async () => {
    const { api, folders, calls } = fakeDrive()
    const out = await ensureDestinationFolder(api)
    expect(calls.create).toBe(3)
    expect(out.created).toEqual(['FlowAgent', 'Poschi Intelligence Reports', 'Weekly Reports'])
    expect(out.label).toBe('FlowAgent / Poschi Intelligence Reports / Weekly Reports')
    // The id returned is the leaf, not the root — uploads go in the leaf.
    const leaf = folders.find((f) => f.name === 'Weekly Reports')!
    expect(out.folderId).toBe(leaf.id)
  })

  it('nests each folder inside the one before it', async () => {
    const { api, folders } = fakeDrive()
    await ensureDestinationFolder(api)
    const root = folders.find((f) => f.name === 'FlowAgent')!
    const mid = folders.find((f) => f.name === 'Poschi Intelligence Reports')!
    const leaf = folders.find((f) => f.name === 'Weekly Reports')!
    expect(root.parentId).toBeNull()
    expect(mid.parentId).toBe(root.id)
    expect(leaf.parentId).toBe(mid.id)
  })
})

describe('every run after the first', () => {
  it('finds the existing tree and creates nothing', async () => {
    const { api, calls } = fakeDrive()
    const first = await ensureDestinationFolder(api)
    const before = calls.create

    const second = await ensureDestinationFolder(api)
    expect(calls.create).toBe(before)
    expect(second.created).toEqual([])
    expect(second.folderId).toBe(first.folderId)
  })

  it('does not duplicate when only part of the tree exists', async () => {
    // The state after an interrupted first run, or after someone deleted the
    // leaf but not its parents.
    const { api, calls } = fakeDrive([
      { name: 'FlowAgent', id: 'f1', parentId: null },
      { name: 'Poschi Intelligence Reports', id: 'f2', parentId: 'f1' },
    ])
    const out = await ensureDestinationFolder(api)
    expect(calls.create).toBe(1)
    expect(out.created).toEqual(['Weekly Reports'])
  })

  // Matching on name alone would find a folder called "Weekly Reports"
  // belonging to something else entirely.
  it('matches on parent as well as name', async () => {
    const { api, calls } = fakeDrive([
      { name: 'Weekly Reports', id: 'someone_elses', parentId: 'unrelated_folder' },
    ])
    const out = await ensureDestinationFolder(api)
    expect(out.folderId).not.toBe('someone_elses')
    expect(calls.create).toBe(3)
  })
})

describe('the Drive query', () => {
  const capture = () => {
    const listCalls: any[] = []
    const createCalls: any[] = []
    const api = driveFolders({
      files: {
        async list(p: any) { listCalls.push(p); return { data: { files: [] } } },
        async create(p: any) { createCalls.push(p); return { data: { id: 'made' } } },
      },
    } as any)
    return { api, listCalls, createCalls }
  }

  // A trashed folder is still findable and still accepts uploads, so reports
  // would quietly keep landing in one the user believed they had deleted.
  it('excludes trashed folders', async () => {
    const { api, listCalls } = capture()
    await api.find('Weekly Reports', 'parent_1')
    expect(listCalls[0].q).toContain('trashed=false')
  })

  it('scopes the search to the parent, or to root for the first segment', async () => {
    const { api, listCalls } = capture()
    await api.find('Weekly Reports', 'parent_1')
    expect(listCalls[0].q).toContain("'parent_1' in parents")
    await api.find('FlowAgent', null)
    expect(listCalls[1].q).toContain("'root' in parents")
  })

  it('asks only for folders', async () => {
    const { api, listCalls } = capture()
    await api.find('x', null)
    expect(listCalls[0].q).toContain("mimeType='application/vnd.google-apps.folder'")
  })

  // A folder name is data. An apostrophe in it would otherwise close the quoted
  // string and change the query.
  it('escapes a quote in a folder name rather than letting it break the query', async () => {
    const { api, listCalls } = capture()
    await api.find("Jeno's Reports", null)
    expect(listCalls[0].q).toContain("\\'")
    expect(listCalls[0].q).not.toContain("name='Jeno's")
  })

  it('creates nothing without a parent when one was given', async () => {
    const { api, createCalls } = capture()
    await api.create('Weekly Reports', 'parent_1')
    expect(createCalls[0].requestBody.parents).toEqual(['parent_1'])
    await api.create('FlowAgent', null)
    expect(createCalls[1].requestBody.parents).toBeUndefined()
  })
})

describe('the delivery config it produces', () => {
  const config = () => defaultDeliveryConfig('twindirectorsuk@gmail.com', {
    folderId: 'folder_3', label: DESTINATION_PATH.join(' / '),
  })

  it('allows exactly one recipient, by id', () => {
    const c = config()
    expect(c.allowedRecipients).toHaveLength(1)
    expect(c.allowedRecipients[0]!.id).toBe('poschi-report-sender')
    expect(c.allowedRecipients[0]!.email).toBe('info@thetwinnovators.com')
    expect(c.allowedRecipients[0]!.allowedChannels).toEqual(['email'])
  })

  it('leaves every widening flag off', () => {
    const c = config()
    expect(c.allowExternalRecipients).toBe(false)
    expect(c.requireApprovalForSend).toBe(true)
    expect(c.driveDestination!.allowArbitraryFolders).toBe(false)
    expect(c.driveDestination!.allowPublicSharing).toBe(false)
    expect(c.driveDestination!.allowExternalSharing).toBe(false)
  })

  it('records the account, so a grant for the wrong one is visible', () => {
    expect(config().driveDestination!.googleAccount).toBe('twindirectorsuk@gmail.com')
  })

  // An id is unreadable; consent to a string of characters nobody can interpret
  // is not informed consent.
  it('records a readable label beside the id', () => {
    expect(config().driveDestination!.label).toContain('Weekly Reports')
  })
})
