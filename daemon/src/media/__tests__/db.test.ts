import { describe, it, expect } from 'vitest'
import Database from 'better-sqlite3'
import { initMediaDb } from '../db.js'

function makeDb() {
  return new Database(':memory:')
}

describe('initMediaDb', () => {
  it('creates the media_jobs table', () => {
    const db = makeDb()
    initMediaDb(db)
    const tables = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as any[]).map(r => r.name)
    expect(tables).toContain('media_jobs')
    db.close()
  })

  it('is idempotent — calling twice does not throw', () => {
    const db = makeDb()
    expect(() => { initMediaDb(db); initMediaDb(db) }).not.toThrow()
    db.close()
  })

  it('media_jobs has all required columns', () => {
    const db = makeDb()
    initMediaDb(db)
    const cols = (db.prepare('PRAGMA table_info(media_jobs)').all() as any[]).map(c => c.name)
    for (const col of ['id','provider','providerJobId','type','mode','model','prompt','sourceImageUrl','status','resultUrl','error','createdAt','updatedAt']) {
      expect(cols).toContain(col)
    }
    db.close()
  })

  it('creates the createdAt index', () => {
    const db = makeDb()
    initMediaDb(db)
    const indexes = (db.prepare(`SELECT name FROM sqlite_master WHERE type='index'`).all() as any[]).map(r => r.name)
    expect(indexes).toContain('media_jobs_createdAt_idx')
    db.close()
  })
})
