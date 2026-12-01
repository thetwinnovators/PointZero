// src/pointzero/views/settings/HealthBanner.jsx — the startup model check (FR-16).
// Shown under the header when the model cannot be used, with the cause and
// the fix: pick a model, or check again. Nothing is shown while it works.

import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { AlertOctagon, RefreshCw, Settings2 } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { subscribeHealth, refreshHealth } from '../../lib/llm/health.js'

export default function HealthBanner() {
  const [state, setState] = useState({ health: null, checking: false })
  const { pathname } = useLocation()
  useEffect(() => subscribeHealth((health, checking) => setState({ health, checking })), [])
  const h = state.health
  if (!h || h.state === 'ok' || h.state === 'disabled') return null
  return (
    <div role="alert" className="border-b border-drop-accent bg-drop-tint">
      <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-3 px-6 py-2">
        <AlertOctagon size={18} strokeWidth={1.5} className="flex-shrink-0 text-drop-accent" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-body text-ink"><span className="font-medium">The model is not ready. </span>{h.message}</p>
        {pathname !== '/settings' && <Button pzId="shell.health.pick-model" variant="secondary" size="sm" icon={Settings2} to="/settings">Pick a model</Button>}
        <Button pzId="shell.health.recheck" variant="tertiary" size="sm" icon={RefreshCw} loading={state.checking} onClick={() => refreshHealth()}>Check again</Button>
      </div>
    </div>
  )
}
