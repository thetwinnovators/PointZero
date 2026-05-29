// src/components/chat/VtBadge.jsx
// Async VT scan badge shown next to external URLs in chat messages.
// Green shield for clean, red shield for malicious, amber ? for unknown, nothing for null/loading.

import { useEffect, useState } from 'react'
import { ShieldCheck, ShieldAlert, ShieldQuestion } from 'lucide-react'
import { useStoreSelector, useStoreActions } from '../../store/useStore.js'
import { scanUrl, shouldScanUrl, TTL_MS } from '../../lib/vtScan.js'

export function VtBadge({ url }) {
  const cached     = useStoreSelector(s => s.urlScans?.[url] ?? null)
  const { setUrlScan } = useStoreActions()
  const [scanning, setScanning] = useState(false)

  useEffect(() => {
    if (!shouldScanUrl(url)) return
    // Fresh entry in cache — no scan needed
    if (cached && Date.now() - cached.checkedAt < TTL_MS) return
    // Already scanning
    if (scanning) return
    let cancelled = false
    setScanning(true)
    scanUrl(url, {}, setUrlScan).then(() => {
      if (!cancelled) setScanning(false)
    })
    return () => { cancelled = true }
  }, [url, cached])

  // During scan: show nothing (silent)
  if (scanning && !cached) return null
  if (!cached) return null

  if (cached.unknown) return (
    <span title="Not in VirusTotal database" className="inline-flex items-center ml-0.5 opacity-40">
      <ShieldQuestion size={10} className="text-amber-400" />
    </span>
  )
  if (cached.clean === false) return (
    <span title={`VirusTotal: ${cached.malicious} malicious, ${cached.suspicious} suspicious`} className="inline-flex items-center ml-0.5">
      <ShieldAlert size={10} className="text-rose-400" />
    </span>
  )
  return (
    <span title="VirusTotal: clean" className="inline-flex items-center ml-0.5 opacity-50">
      <ShieldCheck size={10} className="text-emerald-400" />
    </span>
  )
}
