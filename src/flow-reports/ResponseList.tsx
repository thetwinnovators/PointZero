// src/flow-reports/ResponseList.tsx
//
// The accounts of what was done about one finding, oldest first.
//
// ── Why a list rather than a field ───────────────────────────────────────────
//
// A finding is answered more than once. Something is tried, a scan runs again
// months later, somebody adds what they learned in between. Holding that as one
// string meant every new account overwrote the last, and there was no way to
// revise one entry or drop one without hand-editing the lot.
//
// ── Deleting the last one reopens the finding ────────────────────────────────
//
// A resolution with nothing said for it is an unfinished resolution — that rule
// predates this file and the score is computed from it. So removing the only
// response puts the finding back and moves the number. The confirmation says so
// before it happens rather than letting the score change unannounced.
//
// ── Where an account came from is kept ───────────────────────────────────────
//
// Typed here, or read out of a document somebody uploaded. An edit revises the
// wording and never converts one into the other, because a reader deciding how
// much to trust an account is entitled to know which it is.

import { useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import type { FindingResponse } from './api.js'

const WHEN: Intl.DateTimeFormatOptions =
  { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }

export default function ResponseList({ responses, closes, onEdit, onDelete }: {
  responses: FindingResponse[]
  /** True when this finding is closed, so losing the last response reopens it. */
  closes: boolean
  onEdit?: (id: string, body: string) => Promise<void>
  onDelete?: (id: string) => Promise<void>
}) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (responses.length === 0) return null

  const save = async (id: string) => {
    if (!onEdit || !draft.trim() || busy) return
    setBusy(true)
    try {
      await onEdit(id, draft.trim())
      setEditingId(null)
    } finally { setBusy(false) }
  }

  const remove = async (id: string) => {
    if (!onDelete || busy) return
    setBusy(true)
    try {
      await onDelete(id)
      setConfirmId(null)
    } finally { setBusy(false) }
  }

  return (
    <ul className="mt-3 space-y-2">
      {responses.map((r, i) => (
        <li key={r.id} className="rounded-lg border border-white/10 bg-black/25 p-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] text-white/35">
            <span className="text-white/45">
              {responses.length > 1 ? `${i + 1} of ${responses.length} · ` : ''}
              {new Date(r.createdAt).toLocaleString(undefined, WHEN)}
            </span>
            {r.source === 'imported' && (
              <span>· imported{r.sourceName ? ` from ${r.sourceName}` : ''}</span>
            )}
            {r.editedAt && (
              <span>· revised {new Date(r.editedAt).toLocaleString(undefined, WHEN)}</span>
            )}

            <span className="ml-auto flex items-center gap-1.5">
              {onEdit && (
                <button
                  type="button"
                  onClick={() => { setDraft(r.body); setEditingId(r.id); setConfirmId(null) }}
                  title="Revise this response"
                  aria-label="Revise this response"
                  className="rounded p-0.5 text-white/30 transition-colors hover:text-white/75"
                >
                  <Pencil size={11} />
                </button>
              )}
              {onDelete && (
                <button
                  type="button"
                  onClick={() => { setConfirmId(r.id); setEditingId(null) }}
                  title="Remove this response"
                  aria-label="Remove this response"
                  className="rounded p-0.5 text-white/30 transition-colors
                    hover:text-[color:var(--color-danger)]"
                >
                  <Trash2 size={11} />
                </button>
              )}
            </span>
          </div>

          {editingId === r.id ? (
            <>
              <textarea
                value={draft}
                rows={4}
                onChange={(e) => setDraft(e.target.value)}
                className="mt-2 w-full resize-y rounded-md border border-white/12 bg-black/40
                  px-2.5 py-2 text-[12px] leading-relaxed text-white/85 outline-none
                  focus:border-white/25"
              />
              {!draft.trim() && (
                <p className="mt-1.5 text-[11.5px]" style={{ color: 'var(--color-danger)' }}>
                  A resolution reason is required.
                </p>
              )}
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  disabled={!draft.trim() || busy}
                  onClick={() => void save(r.id)}
                  className="rounded-md px-3 py-1 text-[11.5px] font-medium transition-colors
                    disabled:cursor-not-allowed disabled:opacity-40"
                  style={{
                    border: '1px solid var(--color-success-border)',
                    background: 'var(--color-success-bg)',
                    color: 'var(--color-success)',
                  }}
                >
                  {busy ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="text-[11.5px] text-white/45 transition-colors hover:text-white/80"
                >
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <p className="mt-1.5 whitespace-pre-wrap text-[12px] leading-relaxed text-white/80">
              {r.body}
            </p>
          )}

          {confirmId === r.id && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-md
              border border-white/10 bg-black/30 px-2.5 py-2 text-[11.5px]">
              <span className="flex-1 leading-snug text-white/60">
                {closes && responses.length === 1
                  ? 'This is the only response. Removing it reopens the finding and puts '
                    + 'its score back.'
                  : 'Remove this response for good?'}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void remove(r.id)}
                className="font-medium disabled:opacity-40"
                style={{ color: 'var(--color-danger)' }}
              >
                {busy ? 'Removing…' : 'Remove'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmId(null)}
                className="text-white/40 transition-colors hover:text-white/75"
              >
                No
              </button>
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
