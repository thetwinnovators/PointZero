// src/components/share/ShareDialog.jsx
import { useEffect, useState } from 'react'
import { Send, X, Users, User } from 'lucide-react'
import { fetchPresence, shareItem } from '../../lib/sync/sharedSync.js'
import { SHARE_OPEN_EVENT } from '../../lib/share/shareDialogState.js'

export default function ShareDialog() {
  const [target, setTarget]   = useState(null)   // { item, slice } | null
  const [members, setMembers] = useState([])
  const [recipient, setRecipient] = useState('all')
  const [busy, setBusy]   = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    function onOpen(e) {
      setTarget(e.detail); setRecipient('all'); setError(null)
      fetchPresence().then(setMembers).catch(() => setMembers([]))
    }
    window.addEventListener(SHARE_OPEN_EVENT, onOpen)
    return () => window.removeEventListener(SHARE_OPEN_EVENT, onOpen)
  }, [])

  if (!target) return null
  const title = target.item?.title || target.item?.name || target.item?.url || 'this item'

  async function onShare() {
    setBusy(true); setError(null)
    const res = await shareItem(target.item, target.slice, recipient)
    setBusy(false)
    if (res.ok) setTarget(null)
    else setError(res.error || 'Could not share. Try again.')
  }

  const onlineCutoff = Date.now() - 120_000
  const pick = (val) => () => setRecipient(val)
  const rowCls = (val) =>
    `flex items-center gap-2 w-full text-left px-3 py-2 rounded-lg border transition-colors ${
      recipient === val ? 'border-teal-400/40 bg-teal-500/10 text-white' : 'border-white/10 text-white/70 hover:bg-white/[0.04]'
    }`

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }}
      onClick={(e) => { if (e.target === e.currentTarget) setTarget(null) }}>
      <div className="relative w-full max-w-sm rounded-2xl border border-white/[0.08] p-5"
        style={{ background: 'rgba(18,18,28,0.97)', boxShadow: '0 24px 80px rgba(0,0,0,0.7)' }}>
        <button onClick={() => setTarget(null)} className="absolute top-3 right-3 p-1.5 rounded-lg hover:bg-white/[0.06]" style={{ color: 'rgba(255,255,255,0.4)' }}>
          <X size={15} />
        </button>
        <h2 className="text-[15px] font-semibold text-white/90 mb-1">Share this!</h2>
        <p className="text-xs text-white/40 mb-4 truncate">{title}</p>

        <div className="space-y-1.5 max-h-60 overflow-y-auto">
          <button className={rowCls('all')} onClick={pick('all')}>
            <Users size={14} /> Everyone
          </button>
          {members.map((m) => (
            <button aria-label="Pick" key={m.instance} className={rowCls(m.instance)} onClick={pick(m.instance)}>
              <User size={14} />
              <span className="flex-1">{m.instance}</span>
              {m.last_seen > onlineCutoff && <span className="w-2 h-2 rounded-full bg-emerald-400" title="online" />}
            </button>
          ))}
        </div>

        {error && <p className="text-[11px] text-rose-400 mt-3">{error}</p>}

        <div className="flex justify-end gap-2 mt-4">
          <button onClick={() => setTarget(null)} className="px-3 py-1.5 rounded-lg text-xs text-white/50 hover:text-white/80">Cancel</button>
          <button aria-label="Share" onClick={onShare} disabled={busy}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium disabled:opacity-50"
            style={{ background: 'rgba(45,212,191,0.15)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.25)' }}>
            <Send size={12} /> {busy ? 'Sharing…' : 'Share'}
          </button>
        </div>
      </div>
    </div>
  )
}
