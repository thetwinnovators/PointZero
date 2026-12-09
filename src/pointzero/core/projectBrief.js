// src/pointzero/core/projectBrief.js — what the project overview says about a
// project above its stage cards (user, 2026-12-09, project stages mockup): a
// few facts, the problem statement and a three-line brief. Pure. Only what
// the project holds: nothing is made up, an assumed client fact says so, and
// the client's name is masked when Anonymize is on.

import { isClientProject, aliasOf, basisOf, isNonAnswer, INTAKE_FIELDS, maskClient } from './clientDiscovery.js'
import { PROJECT_TYPES, projectTypeOf, answered, optionLabel } from './questionnaire.js'
import { presetOf } from './outputs.js'
import { intentsOf, intentsLabel } from './intents.js'
import { OWNER } from './team.js'

const text = (v) => String(v ?? '').trim()
const clip = (s, n = 160) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1)

/** The facts under the title: [{ label, value }]. */
export function projectFacts(item) {
  const facts = []
  if (isClientProject(item)) {
    const alias = aliasOf(item)
    facts.push({ label: 'Company', value: alias ? capital(alias) : text(item?.clientProfile?.clientName) || 'Not named yet' })
  }
  facts.push({ label: 'Kind', value: PROJECT_TYPES[projectTypeOf(item)]?.label ?? PROJECT_TYPES.idea.label })
  facts.push({ label: 'Path', value: presetOf(item?.intakeAnswers?.outputs?.value)?.name ?? intentsLabel(intentsOf(item)) })
  facts.push({ label: 'Owner', value: OWNER.name })
  return facts
}

/** The problem statement as written (a client's in your words), masked; '' when there is none. */
export function problemOf(item) {
  const raw = isClientProject(item) ? text(item?.clientProfile?.problemYours) || text(item?.problemStatement) : text(item?.problemStatement)
  return text(maskClient(raw, item))
}

// The client facts that make the best brief, in order.
const BRIEF_FIELDS = ['asked', 'success', 'industry', 'size', 'geography', 'deadlines', 'stakeholders', 'channels']
const FIELD = Object.fromEntries(INTAKE_FIELDS.map((f) => [f.key, f]))

/**
 * Up to `max` brief lines: [{ text, assumed }]. A client project's from its
 * intake, an assumed fact marked as one; an idea's from the start answers.
 * Empty when the project holds none yet.
 */
export function briefLines(item, max = 3) {
  const lines = []
  if (isClientProject(item)) {
    for (const key of BRIEF_FIELDS) {
      const v = text(item?.clientProfile?.[key])
      if (!v || isNonAnswer(v)) continue
      lines.push({ text: clip(`${FIELD[key].label}: ${maskClient(v, item)}`), assumed: basisOf(item, key) === 'assumed' })
    }
  } else {
    const a = item?.intakeAnswers ?? {}
    if (answered(a.known)) lines.push({ text: clip(`What you already know: ${text(a.known.value)}`), assumed: false })
    if (answered(a.audience)) lines.push({ text: `Who will see the result: ${optionLabel('audience', a.audience.value)}`, assumed: a.audience.by === 'copilot' })
    if (answered(a.time)) lines.push({ text: `Time you have: ${optionLabel('time', a.time.value)}`, assumed: a.time.by === 'copilot' })
  }
  return lines.slice(0, max)
}
