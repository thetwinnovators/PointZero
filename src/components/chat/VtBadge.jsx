// src/components/chat/VtBadge.jsx
// Async VT scan badge shown next to external URLs in chat messages.
// Green shield for clean, red shield for malicious, amber ? for unknown, nothing for null/loading.

import { useEffect, useState } from 'react'
import { ShieldCheck, ShieldAlert, ShieldQuestion } from 'lucide-react'
import { useStoreSelector, useStoreActions } from '../../store/useStore.js'
import { scanUrl, shouldScanUrl } from '../../lib/vtScan.js'

const TTL_MS = 7 * 24 * 60 * 60 * 1000

export function VtBadge({ url }) {
  const urlScans       = useStoreSelector(s => s.urlScans || {})
  const { setUrlScan } = useStoreActions()
  const [result,  setResult]  = useState(urlScans[url] ?? null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!shouldScanUrl(url)) return
    const cached = urlScans[url]
    if (cached && Date.now() - cached.checkedAt < TTL_MS) {
      setResult(cached)
      return
    }
    let cancelled = false
    setLoading(true)
    scanUrl(url, urlScans, setUrlScan).then((r) => {
      if (!cancelled) { setResult(r); setLoading(false) }
    })
    return () => { cancelled = true }
  }, [url])

  if (loading) return null // wait silently
  if (!result) return null
  if (result.unknown) return (
    <span title="Not in VirusTotal database" className="inline-flex items-center ml-0.5 opacity-40">
      <ShieldQuestion size={10} className="text-amber-400" />
    </span>
  )
  if (result.clean === false) return (
    <span title={`VirusTotal: ${result.malicious} malicious, ${result.suspicious} suspicious`} className="inline-flex items-center ml-0.5">
      <ShieldAlert size={10} className="text-rose-400" />
    </span>
  )
  // clean === true
  return (
    <span title="VirusTotal: clean" className="inline-flex items-center ml-0.5 opacity-50">
      <ShieldCheck size={10} className="text-emerald-400" />
    </span>
  )
}
