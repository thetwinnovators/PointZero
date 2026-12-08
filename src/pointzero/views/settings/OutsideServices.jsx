// src/pointzero/views/settings/OutsideServices.jsx — Settings → Leaves this
// computer (roadmap 0c, F-3b): every service that can send something off this
// computer, with its state now and what it sends. Read-only; each is changed
// in its own card below.

import { useEffect, useState } from 'react'
import { ShieldCheck, AlertTriangle, RefreshCw } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Section } from '../sprint/parts.jsx'
import { getOutsideServices } from '../../core/api.js'

const CHIP = 'inline-flex h-6 items-center whitespace-nowrap rounded-pill border px-2 text-caption'

export default function OutsideServices() {
  const [services, setServices] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const load = () => getOutsideServices().then((r) => { setError(null); setServices(r.services ?? []) })
    .catch((e) => setError(`${e?.message ?? e}. Is the PointZero server running?`))
  useEffect(() => { load() }, [])
  const retry = () => { setLoading(true); load().finally(() => setLoading(false)) }

  const on = services?.filter((s) => s.on).length ?? 0
  return (
    <Section id="settings-outside" title="Leaves this computer" icon={ShieldCheck}
      description="Your projects stay on this computer. These are the only things that can send something elsewhere, and what each one sends.">
      {services && (
        <p className="text-body text-ink" role="status">
          <span className="font-semibold">{on === 0 ? 'Nothing is on.' : `${on} of ${services.length} on.`}</span>
        </p>
      )}
      {error && <p role="alert" className="flex items-start gap-1.5 text-body text-ink"><AlertTriangle size={16} strokeWidth={1.5} className="mt-1 flex-shrink-0 text-drop-accent" aria-hidden="true" />{error}</p>}
      {error && !services && (
        <Button pzId="settings.outside.retry" variant="secondary" size="sm" icon={RefreshCw} loading={loading} disabled={loading} onClick={retry} className="self-start">Try again</Button>
      )}
      {services && (
        <ul className="flex flex-col divide-y divide-line border-y border-line" aria-label="Services that can leave this computer">
          {services.map((s) => (
            <li key={s.id} className="flex flex-col gap-1 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-body font-semibold text-ink">{s.name}</span>
                <span className={`${CHIP} ${s.on ? 'border-primary bg-primary-tint text-ink' : 'border-line bg-page text-ink'}`}>{s.on ? 'On' : 'Off'}</span>
              </div>
              <p className="text-body text-ink">{s.state}</p>
              <p className="text-body text-ink"><span className="font-semibold">Sends: </span>{s.sends}</p>
              {s.settingsId && (
                <a href={`#${s.settingsId}`} data-pz-id="settings.outside.goto" data-pz-entity-id={s.id}
                  className="self-start text-body font-semibold text-primary underline underline-offset-2">Change it in Settings</a>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
