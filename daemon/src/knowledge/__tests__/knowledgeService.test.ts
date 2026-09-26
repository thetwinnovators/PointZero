// daemon/src/knowledge/__tests__/knowledgeService.test.ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import {
  mkdtempSync, mkdirSync, rmSync, writeFileSync, readdirSync, existsSync, unlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { KnowledgeService, backupStamp } from '../knowledgeService.js'

// A realistic frontend document object (DocumentMeta + content) — mirrors what
// useStore.js addDocument() produces, including fields NOT promoted to columns
// (topics, wordCount, summary, processingStatus…). raw_json fidelity means all
// of these must survive a round-trip untouched.
function sampleDoc(id = 'doc_1', overrides: any = {}) {
  return {
    id,
    title: 'Attention Is All You Need — notes',
    sourceType: 'pasted',
    fileName: null,
    mimeType: null,
    url: null,
    createdAt: '2026-07-01T10:00:00.000Z',
    updatedAt: '2026-07-01T10:00:00.000Z',
    topics: ['topic_transformers', 'topic_llms'],
    tags: ['research', 'ml'],
    summary: null,
    excerpt: 'The dominant sequence transduction models…',
    wordCount: 4212,
    folderId: null,
    processingStatus: 'processed',
    processingError: null,
    lastProcessedAt: '2026-07-01T10:00:00.000Z',
    processingVersion: 1,
    content: {
      id,
      plainText: 'The dominant sequence transduction models are based on complex recurrent networks.',
      raw: null,
      normalizedMarkdown: '# Attention\n\nThe dominant sequence transduction models…',
    },
    ...overrides,
  }
}

function sampleFolder(id = 'folder_1', overrides: any = {}) {
  return { id, name: 'Research', createdAt: '2026-06-01T09:00:00.000Z', ...overrides }
}

describe('KnowledgeService (in-memory SQLite)', () => {
  let svc: KnowledgeService

  beforeEach(() => { svc = new KnowledgeService(':memory:') })
  afterEach(() => { svc.close() })

  it('document CRUD round-trips the full raw_json object, unknown fields included', () => {
    const doc = sampleDoc('doc_rt', { someFutureField: { nested: [1, 2, 3] } })
    svc.upsertDocument(doc)
    const back = svc.getDocument('doc_rt')!
    expect(back).toEqual(doc) // verbatim — every field, promoted or not
    expect(back.someFutureField).toEqual({ nested: [1, 2, 3] })
    expect(back.content?.normalizedMarkdown).toContain('# Attention')
  })

  it('light listing excludes the content body but keeps full meta', () => {
    svc.upsertDocument(sampleDoc('doc_light'))
    const [light] = svc.listDocuments({ light: true })
    expect(light!.id).toBe('doc_light')
    expect(light!.content).toBeUndefined()
    expect(light!.wordCount).toBe(4212)          // non-promoted meta survives
    expect(light!.topics).toEqual(['topic_transformers', 'topic_llms'])
    const [full] = svc.listDocuments()
    expect(full!.content?.plainText).toContain('sequence transduction')
  })

  // Cards count words from the body they were handed, and the light list has
  // no body — so a library of real articles displayed "0 words" on every card,
  // which reads exactly like the blank-document bug.
  it('gives a light row a word count when the document has none of its own', () => {
    svc.upsertDocument({
      id: 'doc_research', title: 'Research', sourceType: 'auto_research',
      content: { plainText: 'one two three four five' },
    } as any)
    const light = svc.listDocuments({ light: true }).find((d) => d.id === 'doc_research')!
    expect(light.content).toBeUndefined()
    expect(light.wordCount).toBe(5)
  })

  it('meta-only upsert preserves the existing content body (merge semantics)', () => {
    svc.upsertDocument(sampleDoc('doc_merge'))
    // Simulate a client whose localStorage copy quota-dropped the body:
    const metaOnly = sampleDoc('doc_merge', { title: 'Renamed' })
    delete (metaOnly as any).content
    svc.upsertDocument(metaOnly)
    const back = svc.getDocument('doc_merge')!
    expect(back.title).toBe('Renamed')
    expect(back.content?.plainText).toContain('sequence transduction') // body survived
  })

  it('upsert with new content replaces the body', () => {
    svc.upsertDocument(sampleDoc('doc_replace'))
    svc.upsertDocument(sampleDoc('doc_replace', {
      content: { id: 'doc_replace', plainText: 'new body', raw: null, normalizedMarkdown: null },
    }))
    expect(svc.getDocument('doc_replace')!.content?.plainText).toBe('new body')
  })

  it('deleteDocument removes the row and reports missing ids', () => {
    svc.upsertDocument(sampleDoc('doc_del'))
    expect(svc.deleteDocument('doc_del')).toBe(true)
    expect(svc.getDocument('doc_del')).toBeNull()
    expect(svc.deleteDocument('doc_del')).toBe(false)
  })

  it('folder CRUD round-trips, including patch fields like shared', () => {
    svc.upsertFolder(sampleFolder('f1', { shared: true, futureField: 'x' }))
    const back = svc.getFolder('f1')!
    expect(back.name).toBe('Research')
    expect(back.shared).toBe(true)
    expect(back.futureField).toBe('x')
    expect(svc.listFolders().length).toBe(1)
  })

  it('deleteFolder unlinks documents in both column and raw_json', () => {
    svc.upsertFolder(sampleFolder('f_del'))
    svc.upsertDocument(sampleDoc('doc_in_folder', { folderId: 'f_del' }))
    svc.upsertDocument(sampleDoc('doc_other', { folderId: 'f_keep' }))
    expect(svc.deleteFolder('f_del')).toBe(true)
    expect(svc.getDocument('doc_in_folder')!.folderId).toBeNull()  // via raw_json
    expect(svc.getDocument('doc_other')!.folderId).toBe('f_keep')  // untouched
    expect(svc.deleteFolder('f_del')).toBe(false)
  })

  it('bulkImport is idempotent — importing twice yields the same counts and no dupes', () => {
    const payload = {
      documents: [sampleDoc('d1'), sampleDoc('d2')],
      folders: [sampleFolder('f1'), sampleFolder('f2')],
    }
    const first = svc.bulkImport(payload)
    expect(first).toEqual({ documents: 2, folders: 2 })
    const second = svc.bulkImport(payload)
    expect(second).toEqual({ documents: 2, folders: 2 })
    expect(svc.getStatus().documents).toBe(2)
    expect(svc.getStatus().folders).toBe(2)
  })

  it('bulkImport skips entries without ids', () => {
    const counts = svc.bulkImport({
      documents: [sampleDoc('ok'), { title: 'no id' } as any],
      folders: [{ name: 'no id' } as any],
    })
    expect(counts).toEqual({ documents: 1, folders: 0 })
  })

  it('markMigratedOnce stamps migrated_at exactly once', () => {
    expect(svc.getStatus().migratedAt).toBeNull()
    svc.markMigratedOnce()
    const stamped = svc.getStatus().migratedAt
    expect(stamped).toBeTruthy()
    svc.markMigratedOnce()
    expect(svc.getStatus().migratedAt).toBe(stamped) // unchanged on second call
  })

  it('getStatus counts documents and folders', () => {
    expect(svc.getStatus()).toEqual({ documents: 0, folders: 0, migratedAt: null })
    svc.upsertDocument(sampleDoc('d'))
    svc.upsertFolder(sampleFolder('f'))
    const s = svc.getStatus()
    expect(s.documents).toBe(1)
    expect(s.folders).toBe(1)
  })

  // A research document with no body renders as "Content unavailable" — there
  // is nothing to read, cite or learn from. These appeared when a client
  // re-synced its metadata-only copy of a row that had been deleted, which
  // resurrected the document as an empty shell.
  it('refuses to store a research document with no body', () => {
    svc.upsertDocument({
      id: 'doc_blank', title: 'Some page', sourceType: 'auto_research',
      excerpt: 'a snippet', url: 'https://e.com/a',
    } as any)
    expect(svc.getDocument('doc_blank')).toBeNull()
  })

  it('stores a research document that has a body', () => {
    svc.upsertDocument({
      id: 'doc_real', title: 'Real research', sourceType: 'auto_research',
      url: 'https://e.com/a', content: { plainText: 'A full article body.' },
    } as any)
    expect(svc.getDocument('doc_real')?.content?.plainText).toBe('A full article body.')
  })

  // The user's own documents are theirs — an empty note they made is still a
  // note, and only machine-written research is held to the body requirement.
  it('still accepts a user document with no body', () => {
    svc.upsertDocument({ id: 'doc_mine', title: 'Empty note', sourceType: 'pasted' } as any)
    expect(svc.getDocument('doc_mine')).toBeTruthy()
  })

  // Metadata-only updates must not wipe a body that is already stored.
  it('keeps an existing body when a metadata-only update arrives', () => {
    svc.upsertDocument({
      id: 'doc_keep', title: 'Research', sourceType: 'auto_research',
      content: { plainText: 'The body.' },
    } as any)
    svc.upsertDocument({ id: 'doc_keep', title: 'Research renamed', sourceType: 'auto_research' } as any)
    const back = svc.getDocument('doc_keep')!
    expect(back.title).toBe('Research renamed')
    expect(back.content?.plainText).toBe('The body.')
  })

  it('schema init is idempotent across reopen (same :memory: db is per-instance, so exercise upsert twice)', () => {
    // Second service on its own :memory: db — CREATE IF NOT EXISTS paths run again cleanly.
    const svc2 = new KnowledgeService(':memory:')
    svc2.upsertDocument(sampleDoc('x'))
    expect(svc2.getDocument('x')).toBeTruthy()
    svc2.close()
  })
})

describe('KnowledgeService backups (temp dir)', () => {
  let dir: string
  let svc: KnowledgeService

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fm-knowledge-test-'))
    svc = new KnowledgeService(join(dir, 'knowledge.db'), { backupsDir: join(dir, 'backups') })
  })
  afterEach(() => {
    svc.close()
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* Windows file locks */ }
  })

  it('backupNow copies the db into backupsDir', () => {
    svc.upsertDocument({ id: 'doc_b', title: 'b' })
    const dest = svc.backupNow()
    expect(dest).toBeTruthy()
    expect(existsSync(dest!)).toBe(true)
    // The backup is a complete snapshot (WAL checkpointed before copy).
    const restored = new KnowledgeService(dest!)
    expect(restored.getDocument('doc_b')!.title).toBe('b')
    restored.close()
  })

  it('pruneBackups keeps the newest 7 and deletes the rest', () => {
    const backups = join(dir, 'backups')
    mkdirSync(backups, { recursive: true })
    // Seed 10 fake dated backups + one unrelated file that must be left alone.
    for (let i = 1; i <= 10; i++) {
      writeFileSync(join(backups, `knowledge-202607${String(i).padStart(2, '0')}-1200.db`), 'x')
    }
    writeFileSync(join(backups, 'unrelated.txt'), 'keep me')
    const pruned = svc.pruneBackups()
    expect(pruned).toBe(3)
    const left = readdirSync(backups).filter((f) => f.startsWith('knowledge-')).sort()
    expect(left.length).toBe(7)
    expect(left[0]).toBe('knowledge-20260704-1200.db') // oldest three gone
    expect(existsSync(join(backups, 'unrelated.txt'))).toBe(true)
  })

  it(':memory: service skips backups gracefully', () => {
    const mem = new KnowledgeService(':memory:', { backupsDir: join(dir, 'backups') })
    expect(mem.backupNow()).toBeNull()
    mem.close()
  })

  // ── A copy of a copy is not a backup ───────────────────────────────────────
  //
  // `startBackups` takes one immediately and then daily, and construction
  // happens on every daemon restart. Measured on a real machine after a busy
  // afternoon: seven files, 23.6 MB each, all byte-identical, which is the
  // whole seven-deep window spent on one state. Restarting is not a change.
  describe('an unchanged database', () => {
    const names = () => readdirSync(join(dir, 'backups'))
      .filter((f) => f.startsWith('knowledge-')).sort()

    it('is not copied a second time', () => {
      svc.upsertDocument({ id: 'doc_a', title: 'a' })
      const first = svc.backupNow()
      const second = svc.backupNow()
      expect(names()).toHaveLength(1)
      // The same backup still represents the current state, so it is returned
      // rather than null — a skip is not a failure.
      expect(second).toBe(first)
    })

    // Asserted on the content rather than on the number of files. The stamp
    // reaches seconds, and a test runs well inside one.
    it('is copied again once something changes', () => {
      svc.upsertDocument({ id: 'doc_a', title: 'a' })
      const first = svc.backupNow()
      const restoredFirst = new KnowledgeService(first!)
      expect(restoredFirst.getDocument('doc_b')).toBeNull()
      restoredFirst.close()

      svc.upsertDocument({ id: 'doc_b', title: 'b' })
      const again = svc.backupNow()
      expect(again).toBeTruthy()
      const restored = new KnowledgeService(again!)
      expect(restored.getDocument('doc_b')!.title, 'the change was not captured').toBe('b')
      restored.close()
    })

    // The point of the window is several distinct states to go back to. If a
    // skip counted as a backup the window would still fill with one.
    it('leaves the window holding distinct states', () => {
      for (let i = 0; i < 5; i++) {
        svc.upsertDocument({ id: `doc_${i}`, title: `t${i}` })
        svc.backupNow()
        svc.backupNow() // a restart with nothing written
        svc.backupNow()
      }
      expect(names().length).toBeLessThanOrEqual(5)
    })

    // ── The stamp ──
    //
    // A minute was not enough to tell two backups apart: two inside one minute
    // shared a name and the second silently replaced the first, costing a slot
    // in the window with nothing said about it.
    describe('the stamp a backup is filed under', () => {
      const at = (h: number, m: number, s: number) =>
        backupStamp(new Date(2026, 8, 25, h, m, s))

      it('separates two backups inside the same minute', () => {
        expect(at(18, 49, 3)).not.toBe(at(18, 49, 41))
      })

      it('still sorts chronologically as text', () => {
        const order = [at(18, 49, 3), at(18, 49, 41), at(18, 50, 0), at(19, 0, 0)]
        expect([...order].sort()).toEqual(order)
      })

      it('pads every field, so the widths never shift', () => {
        expect(at(9, 5, 3)).toBe('20260925-090503')
      })
    })

    // Backups written before the stamp carried seconds are still on disk. A
    // pattern that only accepted the new shape would make them invisible —
    // never pruned, and never compared against, so the next restart would copy
    // on top of a state it already held.
    it('still recognises backups named before seconds were added', () => {
      const backups = join(dir, 'backups')
      mkdirSync(backups, { recursive: true })
      writeFileSync(join(backups, 'knowledge-20260925-1849.db'), 'old-short-form')
      for (let i = 0; i < 8; i++) {
        writeFileSync(join(backups, `knowledge-20260926-12000${i}.db`), 'x')
      }
      expect(svc.pruneBackups()).toBe(2)
      // The oldest goes first, and the short form is treated as the oldest.
      expect(existsSync(join(backups, 'knowledge-20260925-1849.db'))).toBe(false)
    })

    it('takes the backup when it cannot tell, rather than skipping it', () => {
      svc.upsertDocument({ id: 'doc_a', title: 'a' })
      svc.backupNow()
      // The newest backup goes missing between runs. Erring towards copying is
      // the only safe direction for a backup routine to be wrong in.
      for (const f of names()) unlinkSync(join(dir, 'backups', f))
      expect(svc.backupNow()).toBeTruthy()
      expect(names()).toHaveLength(1)
    })
  })
})
