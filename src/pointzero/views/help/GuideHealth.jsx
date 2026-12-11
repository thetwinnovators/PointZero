// src/pointzero/views/help/GuideHealth.jsx — the help-drift report (Copilot
// update §6.8): where the guide and the app disagree, from the local audit
// log, worst first, and how many answers people found helpful.

import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { listCopilotAudit } from '../../core/api.js'
import { guideHealth } from '../../core/guideHealth.js'
import { lookup } from '../../manifest/index.js'

export default function GuideHealth() {
  const [h, setH] = useState(null)
  const [error, setError] = useState(null)
  const load = () => listCopilotAudit().then((r) => setH(guideHealth(r.entries ?? []))).catch((e) => setError(String(e?.message ?? e)))
  useEffect(() => { load() }, [])
  // Back to "Reading the audit log…" while it reads again.
  const retry = () => { setError(null); load() }
  if (error) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-body text-ink" role="alert">The audit log could not be read: {error}</p>
        <Button pzId="help.guide-health.retry" variant="secondary" size="sm" icon={RefreshCw} onClick={retry} className="self-start">Try again</Button>
      </div>
    )
  }
  if (!h) return <p className="text-body text-ink" role="status">Reading the audit log…</p>
  const name = (id) => { const e = lookup(id); return e?.label ?? e?.title ?? e?.term ?? id }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-body text-ink">
        {h.rated ? `${Math.round(h.share * 100)}% of the ${h.rated} answers people rated were helpful (the aim is at least 80%).` : 'No answers have been rated yet.'}
      </p>
      {h.rows.length === 0 ? <p className="text-body text-ink">No drift: the guide and the app agree everywhere it has been checked.</p> : (
        <table className="w-full border-collapse text-body text-ink">
          <thead><tr className="border-b border-line text-left text-caption"><th className="py-1 pr-2">Guide entry</th><th className="px-2">Not on the page</th><th className="px-2">Not in the guide</th><th className="px-2">“Doesn't match”</th><th className="px-2">Not helpful</th><th className="px-2">Last</th></tr></thead>
          <tbody>{h.rows.slice(0, 30).map((r) => (
            <tr key={r.id} className="border-b border-line">
              <td className="py-1 pr-2">{name(r.id)}<span className="block text-caption font-normal">{r.id}</span></td>
              <td className="px-2 tabular-nums">{r.drift || ''}</td><td className="px-2 tabular-nums">{r.gap || ''}</td>
              <td className="px-2 tabular-nums">{r.mismatch || ''}</td><td className="px-2 tabular-nums">{r.notHelpful || ''}</td>
              <td className="px-2 text-caption font-normal">{String(r.last ?? '').slice(0, 10)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </div>
  )
}
