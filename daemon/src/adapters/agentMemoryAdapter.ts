// Agent memory adapter - durable cross-session key-value store using better-sqlite3.
// Gives the agent durable memory that persists across restarts and job runs.

import Database from 'better-sqlite3'

const CREATE_TABLES = `
  CREATE TABLE IF NOT EXISTS agent_memory (
    key       TEXT PRIMARY KEY,
    value     TEXT NOT NULL,
    namespace TEXT NOT NULL DEFAULT 'default',
    tags      TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS agent_memory_ns_idx ON agent_memory (namespace);
`

interface MemoryRow {
  key: string
  value: string
  namespace: string
  tags: string | null
  createdAt: string
  updatedAt: string
}

export function createAgentMemoryAdapter(dbPath: string) {
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.exec(CREATE_TABLES)

  function now(): string {
    return new Date().toISOString()
  }

  function parseTags(tags: string | null): string[] {
    if (!tags) return []
    try { return JSON.parse(tags) } catch { return [] }
  }

  function rowToEntry(row: MemoryRow) {
    return {
      key: row.key,
      value: (() => { try { return JSON.parse(row.value) } catch { return row.value } })(),
      namespace: row.namespace,
      tags: parseTags(row.tags),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }
  }

  return {
    /** Store a value under a key. Upserts. */
    set(params: {
      key: string
      value: unknown
      namespace?: string
      tags?: string[]
    }) {
      const ns = params.namespace ?? 'default'
      const ts = now()
      const serialized = typeof params.value === 'string'
        ? params.value
        : JSON.stringify(params.value)
      const tagsJson = params.tags?.length ? JSON.stringify(params.tags) : null
      db.prepare(`
        INSERT INTO agent_memory (key, value, namespace, tags, createdAt, updatedAt)
        VALUES (@key, @value, @namespace, @tags, @createdAt, @updatedAt)
        ON CONFLICT(key) DO UPDATE SET
          value = excluded.value,
          namespace = excluded.namespace,
          tags = excluded.tags,
          updatedAt = excluded.updatedAt
      `).run({ key: params.key, value: serialized, namespace: ns, tags: tagsJson, createdAt: ts, updatedAt: ts })
      return { key: params.key, namespace: ns }
    },

    /** Get a value by exact key. */
    get(params: { key: string }) {
      const row = db.prepare('SELECT * FROM agent_memory WHERE key = ?').get(params.key) as MemoryRow | undefined
      if (!row) return { found: false, key: params.key, value: null }
      return { found: true, ...rowToEntry(row) }
    },

    /** Delete a key. */
    delete(params: { key: string }) {
      const info = db.prepare('DELETE FROM agent_memory WHERE key = ?').run(params.key)
      return { deleted: info.changes > 0, key: params.key }
    },

    /** List entries, optionally filtered by namespace or tag. */
    list(params: { namespace?: string; tag?: string; limit?: number; offset?: number }) {
      const limit = Math.min(params.limit ?? 50, 200)
      const offset = params.offset ?? 0
      let rows: MemoryRow[]

      if (params.namespace && params.tag) {
        const allInNs = db.prepare(
          'SELECT * FROM agent_memory WHERE namespace = ? ORDER BY updatedAt DESC'
        ).all(params.namespace) as MemoryRow[]
        const filtered = allInNs.filter((r) => parseTags(r.tags).includes(params.tag!))
        rows = filtered.slice(offset, offset + limit)
      } else if (params.namespace) {
        rows = db.prepare(
          'SELECT * FROM agent_memory WHERE namespace = ? ORDER BY updatedAt DESC LIMIT ? OFFSET ?'
        ).all(params.namespace, limit, offset) as MemoryRow[]
      } else if (params.tag) {
        const all = db.prepare(
          'SELECT * FROM agent_memory ORDER BY updatedAt DESC'
        ).all() as MemoryRow[]
        rows = all.filter((r) => parseTags(r.tags).includes(params.tag!)).slice(offset, offset + limit)
      } else {
        rows = db.prepare(
          'SELECT * FROM agent_memory ORDER BY updatedAt DESC LIMIT ? OFFSET ?'
        ).all(limit, offset) as MemoryRow[]
      }

      return {
        entries: rows.map(rowToEntry),
        count: rows.length,
      }
    },

    close() {
      db.close()
    },
  }
}
