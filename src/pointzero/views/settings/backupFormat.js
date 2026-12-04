// src/pointzero/views/settings/backupFormat.js — how Settings → Backups writes dates and sizes.

export const when = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function size(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
