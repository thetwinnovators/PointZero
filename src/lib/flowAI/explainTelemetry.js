// src/lib/flowAI/explainTelemetry.js
// Local-only explain telemetry — stored in IndexedDB, never sent anywhere.
// Table: explain_events { id, ts, viewId, entityType?, featureId?, kind }

const DB_NAME = 'fm_explain'
const STORE   = 'explain_events'

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { autoIncrement: true, keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror   = () => reject(req.error)
  })
}

/** Write one explain event. Fire-and-forget — errors are swallowed. */
export async function recordExplainEvent({ viewId, entityType, featureId, kind }) {
  try {
    const db = await openDb()
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).add({
      ts: Date.now(),
      viewId:     viewId     ?? null,
      entityType: entityType ?? null,
      featureId:  featureId  ?? null,
      kind,
    })
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej })
    db.close()
  } catch { /* silent */ }
}

/** Read all events from the last 7 days. */
export async function getExplainEventsThisWeek() {
  const since = Date.now() - 7 * 24 * 60 * 60 * 1_000
  try {
    const db = await openDb()
    return await new Promise((resolve, reject) => {
      const results = []
      const tx  = db.transaction(STORE, 'readonly')
      tx.onabort = () => { db.close(); reject(tx.error ?? new Error('tx aborted')) }
      tx.onerror = () => { db.close(); reject(tx.error) }
      const req = tx.objectStore(STORE).openCursor()
      req.onsuccess = (e) => {
        const cursor = e.target.result
        if (cursor) {
          if (cursor.value.ts >= since) results.push(cursor.value)
          cursor.continue()
        } else {
          resolve(results)
          db.close()
        }
      }
    })
  } catch { return [] }
}
