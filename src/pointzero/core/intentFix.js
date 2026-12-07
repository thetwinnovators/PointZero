// src/pointzero/core/intentFix.js — "Do it for me" on one intent of the intent
// map (user, 2026-12-06). Pure.
//
// Agent .0 (the model on this computer) reads the intent, its gaps and the
// intents it could link to, and suggests how to close each gap: a link to an
// intent that already exists, a new intent, or a hypothesis to test it. The
// suggestions are shown first; only the ones you tick are applied. A new
// intent is added as a draft waiting for review, so it counts for nothing
// until you accept it. What the model is sent is masked when Anonymize is on.
import { INTENT_KINDS, intentMap, findEntry, updateEntry, addSectionDrafts, sendToRegister, accepted, DRAFT_RULE } from './discovery.js'
import { maskClient } from './clientDiscovery.js'

const str = (v, max = 300) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const intentText = (e) => (e.kind === 'ui' ? `${e.screen}: ${e.text}` : e.kind === 'user' && e.segment ? `${e.segment}: ${e.text}` : e.text)

/** What this intent is missing: the kind it should serve (up), the kind that should serve it (down), and a test. */
export function intentNeeds(item, e) {
  const gaps = intentMap(item).gaps.filter((g) => g.intentId === e.id)
  const has = (t) => gaps.some((g) => g.text === t)
  return {
    gaps,
    up: has('This user intent serves no business intent.') ? 'business' : has('This UI intent serves no user intent.') ? 'user' : null,
    down: has('No user intent serves this business intent.') ? 'user' : has('No screen or step lets users do this.') ? 'ui' : null,
    test: gaps.some((g) => g.severity === 'untested'),
  }
}

/** The intents it could be linked to, as C1, C2… for the model. */
function candidates(item, e, kind) {
  return kind ? accepted(item, 'intents').filter((x) => x.kind === kind && x.id !== e.id) : []
}

const SHAPES = {
  business: '{"kind":"business","intent":"...","why":"...","measure":"..."}',
  user: '{"kind":"user","segment":"...","want":"...","soThat":"..."}',
  ui: '{"kind":"ui","screen":"...","mustLet":"...","communicate":"..."}',
}

export function intentFixMessages(item, e, { facts }) {
  const need = intentNeeds(item, e)
  const cands = candidates(item, e, need.up)
  const m = (t) => maskClient(t, item)
  const tasks = [
    need.up && `It must serve a ${INTENT_KINDS[need.up].label.toLowerCase()}. If one of the CANDIDATES fits, put its id in "link". If none fits, add one new ${need.up} intent to "add".`,
    need.down && `Nothing serves it yet. Add one new ${need.down} intent to "add" that serves it.`,
    need.test && 'Nothing tests it. Write one hypothesis in "hypothesis", starting "We believe that", saying what would have to be true, and why.',
  ].filter(Boolean)
  const kinds = [need.up, need.down].filter(Boolean)
  const system = [
    'You help a consultant close the gaps in an intent map before they meet a client.',
    DRAFT_RULE,
    ...tasks,
    `Answer with JSON only, in this shape: {"link":["C1"],"add":[${kinds.map((k) => SHAPES[k]).join(',') || ''}],"hypothesis":"We believe that ..."}`,
    'Leave out anything you were not asked for. Keep each text under 25 words.',
  ].join('\n')
  const parts = [
    `FACTS:\n${facts}`,
    `THE INTENT (${INTENT_KINDS[e.kind].label}): ${m(intentText(e))}`,
    `ITS GAPS:\n${need.gaps.map((g) => `- ${g.text}`).join('\n')}`,
    cands.length ? `CANDIDATES:\n${cands.map((c, i) => `C${i + 1}: ${m(intentText(c))}`).join('\n')}` : null,
  ].filter(Boolean)
  return [{ role: 'system', content: system }, { role: 'user', content: `<data>\n${parts.join('\n\n')}\n</data>` }]
}

function firstJson(text) {
  const s = String(text ?? ''), i = s.indexOf('{'), j = s.lastIndexOf('}')
  if (i < 0 || j <= i) return null
  try { return JSON.parse(s.slice(i, j + 1)) } catch { return null }
}

/** The suggestions, each with a label you can read: [{ id, type, label, ... }]. */
export function parseIntentFix(item, e, raw) {
  const j = firstJson(raw)
  if (!j || typeof j !== 'object') return { suggestions: [], problem: 'The model did not answer in the expected shape.' }
  const need = intentNeeds(item, e)
  const cands = candidates(item, e, need.up)
  const out = []
  const linked = new Set(e.serves ?? [])
  for (const r of Array.isArray(j.link) ? j.link : []) {
    const c = cands[Number(String(r).replace(/\D/g, '')) - 1]
    if (c && !linked.has(c.id)) { linked.add(c.id); out.push({ id: `link:${c.id}`, type: 'link', targetId: c.id, label: `Link it to the ${INTENT_KINDS[c.kind].label.toLowerCase()}: ${intentText(c)}` }) }
  }
  const allowed = [need.down, out.some((x) => x.type === 'link') ? null : need.up].filter(Boolean)
  for (const a of Array.isArray(j.add) ? j.add : []) {
    const kind = allowed.find((k) => k === a?.kind) ?? (allowed.length === 1 ? allowed[0] : null)
    if (!kind || out.some((x) => x.type === 'add' && x.draft.kind === kind)) continue
    const draft = kind === 'business' ? { kind, text: str(a.intent ?? a.text), why: str(a.why), measure: str(a.measure) }
      : kind === 'user' ? { kind, segment: str(a.segment, 120), text: str(a.want ?? a.text), soThat: str(a.soThat) }
        : { kind, screen: str(a.screen, 120), text: str(a.mustLet ?? a.text), communicate: str(a.communicate) }
    if (draft.text.length < 8 || (kind === 'ui' && draft.screen.length < 2)) continue
    out.push({ id: `add:${kind}`, type: 'add', direction: kind === need.down ? 'down' : 'up', draft, label: `Draft a new ${INTENT_KINDS[kind].label.toLowerCase()}: ${intentText(draft)}` })
  }
  const h = str(j.hypothesis, 600)
  if (need.test && h.length >= 20) out.push({ id: 'hyp', type: 'hypothesis', statement: h, label: `Add a hypothesis to the register: ${h}` })
  return { suggestions: out, problem: out.length ? null : 'The model suggested nothing usable.' }
}

/** Apply the suggestions you ticked. New intents are drafts waiting for review. */
export function applyIntentFix(item, id, chosen, { model = null } = {}) {
  let next = item
  const e0 = findEntry(next, 'intents', id)
  if (!e0) return next
  const serves = new Set(e0.serves ?? [])
  for (const s of chosen.filter((x) => x.type === 'link')) serves.add(s.targetId)
  for (const s of chosen.filter((x) => x.type === 'add')) {
    const { item: withDraft, added } = addSectionDrafts(next, 'intents', [{ ...s.draft, ref: 'N1', serves: [] }], { model })
    next = withDraft
    const d = added[0]
    if (!d) continue
    if (s.direction === 'down') next = updateEntry(next, 'intents', d.id, { serves: [id] })
    else serves.add(d.id)
  }
  if (serves.size !== (e0.serves ?? []).length) next = updateEntry(next, 'intents', id, { serves: [...serves] })
  const hyp = chosen.find((x) => x.type === 'hypothesis')
  if (hyp) next = sendToRegister(next, 'intents', id, { statement: hyp.statement, type: INTENT_KINDS[e0.kind].hypothesisType, basis: { kind: 'model', note: 'Worded by Agent .0' } }).item
  return next
}
