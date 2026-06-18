import { useState } from 'react'
import { ShieldOff, ShieldCheck } from 'lucide-react'
import { flowTradeApi } from './api.js'

export function KillSwitchButton({ active, onToggle }) {
  const [loading, setLoading] = useState(false)
  const [confirm, setConfirm] = useState(false)

  async function toggle() {
    if (!active && !confirm) { setConfirm(true); return }
    setConfirm(false)
    setLoading(true)
    try {
      await flowTradeApi.setKillSwitch(!active, { flattenPositions: !active })
      onToggle?.(!active)
    } catch (e) {
      console.error('[kill-switch]', e)
    } finally {
      setLoading(false)
    }
  }

  if (active) {
    return (
      <button
        onClick={toggle}
        disabled={loading}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold border border-red-400/60 bg-red-500/20 text-red-300 hover:bg-red-500/30 transition-colors animate-pulse disabled:opacity-50"
        title="Kill switch active — click to deactivate"
      >
        <ShieldOff size={13} />
        Kill switch ON
      </button>
    )
  }

  return (
    <button
      onClick={toggle}
      disabled={loading}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium border transition-colors disabled:opacity-50 ${
        confirm
          ? 'border-orange-400/60 bg-orange-500/20 text-orange-300 hover:bg-orange-500/30'
          : 'border-white/10 bg-white/[0.04] text-white/40 hover:text-white/70 hover:border-white/20'
      }`}
      title="Activate kill switch — halts all new orders"
    >
      <ShieldCheck size={13} />
      {confirm ? 'Confirm halt' : 'Kill switch'}
    </button>
  )
}
