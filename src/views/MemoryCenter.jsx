// src/views/MemoryCenter.jsx
//
// The Memory Center now lives inside the Knowledge Base — both are context
// FlowAI reads from, and separating them by author rather than by page keeps
// that relationship visible. This route stays as a redirect so older links,
// including the ones autosave toasts have already emitted, keep working.

import { Navigate, useSearchParams } from 'react-router-dom'

export default function MemoryCenter() {
  const [params] = useSearchParams()
  const next = new URLSearchParams({ tab: 'flowai' })
  // Carry a deep link through: ?focus=<id> and an explicit section.
  for (const key of ['focus', 'mtab']) {
    const v = params.get(key)
    if (v) next.set(key, v)
  }
  // The old page used `tab` for its own sections; map that onto the panel's.
  const legacySection = params.get('tab')
  if (legacySection && !next.has('mtab')) next.set('mtab', legacySection)

  return <Navigate to={`/memory?${next}`} replace />
}
