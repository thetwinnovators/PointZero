import { useEffect, useState } from 'react'
import { Bell, BellOff } from 'lucide-react'
import { getBriefDeliveryPrefs, setBriefDeliveryPrefs } from '../../lib/briefs/briefDeliveryPrefs.js'

export default function BriefDeliveryPrefsPanel({ isConnected = false }) {
  const [prefs, setPrefs] = useState(getBriefDeliveryPrefs)

  useEffect(() => {
    const onChange = (e) => setPrefs(e.detail)
    window.addEventListener('fm:brief-delivery-prefs-changed', onChange)
    return () => window.removeEventListener('fm:brief-delivery-prefs-changed', onChange)
  }, [])

  const update = (patch) => setPrefs(setBriefDeliveryPrefs(patch))

  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-5">
      <div className="flex items-center gap-2 mb-4">
        {prefs.telegramEnabled ? <Bell className="w-4 h-4 text-emerald-300" /> : <BellOff className="w-4 h-4 text-white/40" />}
        <h3 className="text-sm font-semibold tracking-wide text-white/90">Brief Delivery — Telegram</h3>
      </div>

      <Toggle
        label="Send briefs to Telegram"
        sub="Master switch. Off = nothing is pushed even if Telegram is connected."
        checked={prefs.telegramEnabled}
        onChange={(v) => update({ telegramEnabled: v })}
      />
      {!isConnected && (
        <p className="text-xs text-white/35 mt-1 mb-1">
          Telegram not yet connected — settings will apply once connected.
        </p>
      )}

      <div className={prefs.telegramEnabled ? '' : 'opacity-40'}>
        <Toggle
          label="Daily AI News Digest"
          sub="The morning roundup of AI developments."
          checked={prefs.newsDigest}
          onChange={(v) => update({ newsDigest: v })}
          disabled={!prefs.telegramEnabled}
        />
        <Toggle
          label="Topic Briefs"
          sub="Per-topic briefs when ≥3 items accumulate."
          checked={prefs.topicBriefs}
          onChange={(v) => update({ topicBriefs: v })}
          disabled={!prefs.telegramEnabled}
        />
      </div>
    </div>
  )
}

function Toggle({ label, sub, checked, onChange, disabled = false }) {
  return (
    <label className={`flex items-start gap-3 py-3 border-t border-white/5 first:border-t-0 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
        className="mt-1 accent-purple-500 disabled:opacity-50"
      />
      <div className="flex-1">
        <div className="text-sm text-white/90">{label}</div>
        <div className="text-xs text-white/50">{sub}</div>
      </div>
    </label>
  )
}
