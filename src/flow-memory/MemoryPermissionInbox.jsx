// src/flow-memory/MemoryPermissionInbox.jsx
//
// Permission requests, rendered inside the Ask Flow.AI conversation.
//
// A request for permission belongs where the user already is. Filing it only
// in the Memory Center would mean FlowAI asks in a room the user is not
// standing in — and an unanswered request is indistinguishable from one that
// was never made. So every pending request appears at the foot of the chat,
// and the same actions are available there as in the Memory Center.

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import MemoryPermissionCard from './MemoryPermissionCard.jsx'
import { flowMemoryApi, CATEGORY_LABEL } from './api.js'
import { subscribeMemory, notifyMemoryChanged } from './memoryBus.js'
import { showToast } from '../notifications/toastStore.js'

const POLL_MS = 45_000

export default function MemoryPermissionInbox({ compact = false, max = 3 }) {
  const [items, setItems] = useState([])
  const [error, setError] = useState(null)
  const [busy, setBusy]   = useState(false)

  const load = useCallback(() => {
    flowMemoryApi.getSuggestions()
      .then((r) => { setItems(r.suggestions ?? []); setError(null) })
      .catch((e) => {
        setItems([])
        // 404 means this daemon has no memory store, so no request can exist
        // and silence is truthful. Every other failure means a request might
        // be waiting and we cannot see it — which the user must be told,
        // because an unseen permission request is the one thing that would
        // make this feature a lie.
        setError(e?.status === 404 ? null : (e?.message ?? String(e)))
      })
  }, [])

  useEffect(() => {
    load()
    const unsub = subscribeMemory(load)
    const t = setInterval(load, POLL_MS)
    return () => { unsub(); clearInterval(t) }
  }, [load])

  async function act(fn, title) {
    setBusy(true)
    try {
      await fn()
      showToast({ severity: 'success', title, durationMs: 3_000 })
      notifyMemoryChanged()
    } catch (e) {
      showToast({ severity: 'warning', title: 'Action failed', body: e?.message ?? String(e) })
    } finally {
      setBusy(false)
      load()
    }
  }

  if (error) {
    return (
      <div
        className="rounded-lg px-3 py-2 flex items-center gap-2"
        style={{ background: 'rgba(251,113,133,0.06)', border: '1px solid rgba(251,113,133,0.22)' }}
      >
        <AlertTriangle size={11} className="text-rose-300/70 flex-shrink-0" aria-hidden="true" />
        <span className="text-[11px] text-white/60">
          Can’t check for memory requests — {error}
        </span>
        <button onClick={load} className="ml-auto text-[11px] text-rose-200/70 hover:text-rose-100 flex items-center gap-1">
          <RefreshCw size={10} aria-hidden="true" /> Retry
        </button>
      </div>
    )
  }

  if (items.length === 0) return null

  const shown = items.slice(0, max)
  const rest  = items.length - shown.length

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.09em] text-white/30">
          {items.length === 1 ? 'FlowAI is asking permission' : `FlowAI is asking permission (${items.length})`}
        </span>
      </div>

      {shown.map((sug) => (
        <MemoryPermissionCard
          key={sug.id}
          suggestion={sug}
          compact={compact}
          busy={busy}
          onSave={(edits) => act(() => flowMemoryApi.approve(sug.id, edits), `Saved — ${sug.title}`)}
          onReject={() => act(() => flowMemoryApi.reject(sug.id), 'Rejected — not saved')}
          onDefer={() => act(() => flowMemoryApi.defer(sug.id, 24), 'Deferred for a day')}
          onMuteCategory={(c) => act(
            () => flowMemoryApi.setMuted(c, true),
            `FlowAI will stop suggesting ${CATEGORY_LABEL[c] ?? c}`,
          )}
          onEnableAutosave={(c) => act(
            () => flowMemoryApi.setAutosave(c, true).then(() => flowMemoryApi.patchSettings({ mode: 'autosave_approved' })),
            `Autosave on for ${CATEGORY_LABEL[c] ?? c} only`,
          )}
        />
      ))}

      {rest > 0 && (
        <Link
          to="/memory?tab=flowai&mtab=pending"
          className="block text-[11px] text-white/40 hover:text-white/70 underline underline-offset-2"
        >
          {rest} more waiting in the Memory Center
        </Link>
      )}
    </div>
  )
}
