// daemon/src/pointzero/sprints/merge.ts
//
// What a browser save (PUT /sprints/:id) may change, given what is stored.
//
// The browser saves whole sprints, but two things are written by the server
// while a sprint page is open: research runs (researchRuns, researchRaw) and
// the evidence drafts those runs attach to pillars. A save from a page that
// loaded before the run would otherwise erase them. A stage-5 re-run would
// erase evidence too, because it rebuilds the pillars. So:
//
//   - researchRuns and researchRaw belong to the server: a save keeps the
//     stored values (the browser never edits them);
//   - pillar evidence is a set keyed by item id that a save can add to and
//     edit, never shrink: an item in the save wins over the stored one (that
//     is how confirm, reject and overrides arrive), a stored item missing
//     from the save is kept. Rejecting marks an item (rejectedAt); it is not
//     deleted. Evidence on a pillar the save no longer has is kept on an
//     unscored pillar entry, which scoring ignores, so it is never lost.

type Json = Record<string, any>

const evidenceOf = (p: unknown): Json[] => (Array.isArray((p as Json)?.['evidence']) ? (p as Json)['evidence'] : [])

export function mergeEvidence(incoming: Json[], stored: Json[]): Json[] {
  const out: Json[] = []
  const seen = new Set<string>()
  for (const e of incoming) {
    out.push(e)
    if (e?.['id']) seen.add(String(e['id']))
  }
  for (const e of stored) {
    if (e?.['id'] && !seen.has(String(e['id']))) out.push(e)
  }
  return out
}

export function mergeServerOwned(incoming: Json, stored: Json | null): Json {
  if (!stored) return incoming
  const out: Json = { ...incoming, researchRuns: stored['researchRuns'] ?? [], researchRaw: stored['researchRaw'] ?? {} }

  const sp = stored['stage5']?.['pillars']
  if (!sp || typeof sp !== 'object') return out
  const hasStoredEvidence = Object.values(sp).some((p) => evidenceOf(p).length > 0)
  if (!hasStoredEvidence) return out

  const stage5: Json = incoming['stage5'] && typeof incoming['stage5'] === 'object' ? { ...incoming['stage5'] } : {}
  const pillars: Json = stage5['pillars'] && typeof stage5['pillars'] === 'object' ? { ...stage5['pillars'] } : {}
  for (const [name, p] of Object.entries(sp)) {
    const kept = evidenceOf(p)
    if (!kept.length) continue
    const cur = pillars[name]
    pillars[name] = cur && typeof cur === 'object'
      ? { ...cur, evidence: mergeEvidence(evidenceOf(cur), kept) }
      : { evidence: kept }
  }
  out['stage5'] = { ...stage5, pillars }
  return out
}
