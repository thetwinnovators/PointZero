// src/pointzero/core/copilot/scenarios.js — requests that come with files.
//
// A scenario is a sample request with the client's files and the validation
// evidence that go with it (user, 2026-12-18: "simulate the uploading of the
// necessary files or evidences"). When Do it for me runs a request that
// matches one, it uploads the client's files after creating the project, and
// after the analysis it uploads the evidence files and adds each as evidence
// on the pillar it supports, for you to check. Only evidence a person checked
// moves the score (core/evidenceLift.js); .0 never checks it.
//
// The app registers none: its requests are the person's own. The single-file
// prototype registers its fictional samples (prototype/pointzero/scenarios.js).
// Pure; no stored state beyond the registered list.

/**
 * @typedef {{ name: string, text: string }} ScenarioFile
 * @typedef {{ pillar: string, claim: string }} ScenarioClaim
 * @typedef {{ file: ScenarioFile, kind: string, date: string, claims: ScenarioClaim[] }} ScenarioEvidence
 * @typedef {{ key: string, industry: string, title: string, statement: string, files: ScenarioFile[], evidence: ScenarioEvidence[] }} Scenario
 */

let registered = []

/** Set the scenarios Do it for me knows (the prototype's samples). */
export function registerScenarios(list) {
  registered = (Array.isArray(list) ? list : []).filter((s) => s && s.key && s.statement)
}

export const scenarios = () => registered

const norm = (t) => String(t ?? '').toLowerCase().replace(/\s+/g, ' ').trim()

/** The scenario a request or a problem statement is, or null. */
export function scenarioFor(text) {
  const t = norm(text)
  if (t.length < 20) return null
  // also: other wordings of the same request (the prototype's rough draft and .0's improved one).
  return registered.find((s) => [s.statement, ...(s.also ?? [])].some((x) => norm(x) === t || t.includes(norm(x).slice(0, 120)))) ?? null
}

/** The evidence items a scenario adds, one per claim: [{ pillar, claim, kind, date, sourceFile }]. */
export function evidenceItems(scenario) {
  return (scenario?.evidence ?? []).flatMap((e) => (e.claims ?? []).map((c) => ({
    pillar: c.pillar, claim: c.claim, kind: e.kind, date: e.date, sourceFile: e.file.name,
  })))
}
