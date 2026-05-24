// src/components/flowtask/timeFormat.js
export function formatDuration(ms) {
  if (!ms) return null
  if (ms < 1000)   return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`
}

export function formatRelative(ms) {
  if (!ms) return null
  const diff = Date.now() - ms
  if (diff < 0) {
    const f = -diff
    if (f < 3_600_000)  return `in ${Math.floor(f / 60_000)}m`
    if (f < 86_400_000) return `in ${Math.floor(f / 3_600_000)}h`
    return `in ${Math.floor(f / 86_400_000)}d`
  }
  if (diff < 60_000)     return 'just now'
  if (diff < 3_600_000)  return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}
