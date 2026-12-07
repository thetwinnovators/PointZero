// src/pointzero/core/greeting.js — the home page's greeting (user, 2026-12-06):
// by the time of day and the signed-in first name, "Good evening, Chech."
// Late at night it says so instead.

export function greetingFor(name, now = new Date()) {
  const h = now.getHours()
  const part = h < 5 ? null : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 22 ? 'evening' : null
  const first = String(name ?? '').trim().split(/\s+/)[0]
  const who = first ? `, ${first}` : ''
  return part ? `Good ${part}${who}.` : `Working late${who}?`
}
