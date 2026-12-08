// src/pointzero/core/framingForm.js — the problem framing (analysis stage 1)
// as a form a person can fill in, and back (user, 2026-12-08: whatever the
// AI writes, the person can write or edit too).
//
// Lists (other users, five whys, evidence) are one entry per line in the form.

const text = (v) => (v == null ? '' : String(v)).trim()
const lines = (v) => String(v ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})

/** The stored framing → the form's fields (all strings). */
export function framingToForm(stage1) {
  const s = obj(stage1)
  const who = obj(s.who)
  const whyHow = obj(s.whyHow)
  const whys = Array.isArray(whyHow.fiveWhys) ? whyHow.fiveWhys : (Array.isArray(s.fiveWhys) ? s.fiveWhys : [])
  const evidence = Array.isArray(s.evidence) ? s.evidence : []
  return {
    what: text(s.what),
    who: text(who.primary),
    also: Array.isArray(who.adjacent) ? who.adjacent.map(text).filter(Boolean).join('\n') : '',
    when: text(s.when),
    where: text(s.where),
    whys: whys.map(text).filter(Boolean).join('\n'),
    root: text(whyHow.rootCause ?? s.rootCause),
    evidence: evidence.map((e) => (typeof e === 'string' ? text(e) : text(e?.claim))).filter(Boolean).join('\n'),
  }
}

/** Is there anything written in the form? */
export const framingFormEmpty = (f) => !Object.values(obj(f)).some((v) => text(v))

/**
 * The form → the stored framing. Keeps whatever else the stored framing
 * carries (fields the form does not show), and an evidence entry's source when
 * its claim is unchanged.
 */
export function formToFraming(form, prior = null) {
  const f = obj(form)
  const p = obj(prior)
  const pWho = obj(p.who)
  const pWhyHow = obj(p.whyHow)
  const pEvidence = Array.isArray(p.evidence) ? p.evidence : []
  const evidence = lines(f.evidence).map((claim) => {
    const same = pEvidence.find((e) => typeof e === 'object' && e && text(e.claim) === claim)
    return same ? { ...same, claim } : claim
  })
  const next = {
    ...p,
    what: text(f.what),
    who: { ...pWho, primary: text(f.who), adjacent: lines(f.also) },
    when: text(f.when),
    where: text(f.where),
    whyHow: { ...pWhyHow, fiveWhys: lines(f.whys), rootCause: text(f.root) },
    evidence,
  }
  // The older flat shape: the form's values replace it, so it cannot disagree.
  delete next.fiveWhys
  delete next.rootCause
  return next
}
