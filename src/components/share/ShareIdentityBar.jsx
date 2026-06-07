// src/components/share/ShareIdentityBar.jsx
import { useState } from 'react'
import { UserCircle, Check, Pencil } from 'lucide-react'
import { getUsername, setUsername, isUsernameTaken } from '../../lib/sync/shareIdentity.js'
import { fetchPresence } from '../../lib/sync/sharedSync.js'

export default function ShareIdentityBar() {
  const [name, setName]   = useState(getUsername())
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  const [error, setError] = useState(null)
  const [busy, setBusy]   = useState(false)

  async function save() {
    const clean = draft.trim()
    if (!clean) { setError('Pick a name'); return }
    setBusy(true)
    const peers = await fetchPresence().catch(() => [])   // fresh uniqueness check at save time
    setBusy(false)
    if (isUsernameTaken(clean, peers)) { setError('That name is taken — pick another'); return }
    setUsername(clean); setName(clean); setEditing(false); setError(null)
  }

  return (
    <div className="flex items-center gap-2 mb-4 px-3 py-2 rounded-lg border border-white/[0.06] bg-white/[0.02]">
      <UserCircle size={15} className="text-white/40 flex-shrink-0" />
      {editing ? (
        <>
          <input autoFocus value={draft}
            onChange={(e) => { setDraft(e.target.value); setError(null) }}
            onKeyDown={(e) => { if (e.key === 'Enter') save() }}
            placeholder="Your username"
            className="flex-1 bg-white/[0.04] border border-white/10 rounded px-2 py-1 text-xs text-white/80 outline-none focus:border-white/20" />
          <button onClick={save} disabled={busy} aria-label="Save username"
            className="p-1 rounded hover:bg-white/[0.06] text-teal-400 disabled:opacity-50"><Check size={14} /></button>
        </>
      ) : (
        <>
          <span className="text-xs text-white/60">Sharing as <span className="text-white/90 font-medium">{name}</span></span>
          <button onClick={() => { setDraft(name); setEditing(true) }} aria-label="Change username"
            className="ml-auto p-1 rounded hover:bg-white/[0.06] text-white/40"><Pencil size={13} /></button>
        </>
      )}
      {error && <span className="text-[11px] text-rose-400 ml-2">{error}</span>}
    </div>
  )
}
