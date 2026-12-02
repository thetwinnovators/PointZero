// src/pointzero/core/guideHealth.js — how well the help matches the app
// (Copilot update §6.8, AW-5). Pure.
//
// Reads the audit log: "help drift" (a control the guide describes was not on
// the page), "help gap" (something on the page the guide does not describe),
// and the feedback people gave on answers (helpful, not helpful, "this does
// not match what I see"). Adds them up per guide entry, worst first, and the
// share of answers marked helpful (the success metric is at least 80%).

export const FEEDBACK = { helpful: 'Helpful', 'not-helpful': 'Not helpful', mismatch: "Doesn't match what I see" }

/**
 * @param {Array<{ action, outcome, args, detail, at }>} entries  audit entries
 * @returns {{ rows: Array<{ id, drift, gap, mismatch, notHelpful, helpful, last }>, helpful: number, rated: number, share: number|null }}
 */
export function guideHealth(entries) {
  const rows = new Map()
  const row = (id) => rows.get(id) ?? rows.set(id, { id, drift: 0, gap: 0, mismatch: 0, notHelpful: 0, helpful: 0, last: null }).get(id)
  let helpful = 0, rated = 0
  for (const e of entries ?? []) {
    const ids = [].concat(e.args?.anchor ?? e.args?.refs ?? []).filter(Boolean)
    const touch = (field) => { for (const id of ids.length ? ids : ['(no guide entry)']) { const r = row(id); r[field]++; r.last = r.last && r.last > e.at ? r.last : e.at } }
    if (e.action === 'help.drift') touch('drift')
    else if (e.action === 'help.gap') touch('gap')
    else if (e.action === 'help.feedback') {
      if (e.outcome === 'helpful') { helpful++; rated++; touch('helpful') }
      else if (e.outcome === 'not-helpful') { rated++; touch('notHelpful') }
      else if (e.outcome === 'mismatch') { rated++; touch('mismatch') }
    }
  }
  const score = (r) => r.drift * 3 + r.mismatch * 3 + r.gap * 2 + r.notHelpful
  const list = [...rows.values()].filter((r) => score(r) > 0).sort((a, b) => score(b) - score(a) || String(b.last).localeCompare(String(a.last)))
  return { rows: list, helpful, rated, share: rated ? helpful / rated : null }
}
