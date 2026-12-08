// src/pointzero/views/client/sourceText.js — a Define fact's source line, shortened.

/** "From Workshop Brief…Comments.docx, read 7 Dec" from a stored source line; the full line goes in the tooltip. */
export function shortSource(source) {
  const s = String(source ?? '').trim()
  const file = s.match(/"([^"]+)"/)?.[1]
  const read = s.match(/read (\d{4})-(\d{2})-(\d{2})/)
  if (!file) return s
  const dot = file.lastIndexOf('.')
  const ext = dot > 0 ? file.slice(dot) : ''
  const stem = dot > 0 ? file.slice(0, dot) : file
  const name = stem.length > 28 ? `${stem.slice(0, 18).replace(/[\s._-]+$/, '')}…${stem.slice(-6).replace(/^[\s._-]+/, '')}${ext}` : file
  const when = read ? `, read ${Number(read[3])} ${new Date(Date.UTC(+read[1], +read[2] - 1, 1)).toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })}` : ''
  return `From ${name}${when}`
}
