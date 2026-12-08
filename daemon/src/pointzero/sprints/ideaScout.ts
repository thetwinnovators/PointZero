// daemon/src/pointzero/sprints/ideaScout.ts
//
// Idea Scout — the first cross-app agent: mines the user's own research
// (followed topics, recent searches, saved content, documents, memory notes,
// and — when the frontend passes them — Opportunity Radar pain signals) and
// proposes new ideas into PointZero as DRAFTS.
//
// Honesty rules, same as everywhere else in the app:
//   - every candidate must CITE the evidence entries that inspired it
//     (numbered E# references) — uncited candidates are dropped
//   - resolved citations are stored on the item (evidence_summary_json,
//     a column that existed unused since v1 — this is its purpose)
//   - it never auto-runs sprints; the user judges what deserves the tokens
//   - it never re-proposes existing ideas, including DROPPED ones — the
//     user's verdicts are respected (dedupe by title/problem overlap)
//   - fewer than MIN_EVIDENCE entries → it declines to invent ("insufficient
//     evidence" instead of hallucinating a business out of nothing)
//
// Runs weekly (unref'd timer) + on demand via POST /api/sprints/scout.

export interface ScoutEvidence {
  kind: 'topic' | 'search' | 'save' | 'document' | 'memory' | 'signal' | 'cluster'
  text: string
}

export interface ScoutExtras {
  /** Radar pain signals, passed by the frontend on manual scout (localStorage-only data). */
  signals?: Array<{ painText?: string; source?: string; intensityScore?: number }>
  clusters?: Array<{ clusterName?: string; signalCount?: number; opportunityScore?: number }>
}

export interface ScoutResult {
  state: 'saved' | 'no-candidates' | 'insufficient-evidence' | 'llm-failed'
  evidenceCount: number
  generated: number
  saved: number
  skippedDuplicates: number
  /** Drafts dropped for citing unrelated projects (agent-quality F5). */
  skippedBlends?: number
  titles: string[]
  message?: string
}

export interface IdeaScoutDeps {
  /** Optional user-state blob (topics, searches, saves, memory entries), or null. PointZero passes null. */
  loadState(): Promise<any | null>
  /** Light document rows from knowledge.db. */
  listDocuments(): Array<{ title?: string; excerpt?: string | null; tags?: string[] }>
  /** Existing venture items (for dedupe + the do-not-propose list). */
  listVentureItems(): Array<{ id: string; title: string; problemStatement?: string; status?: string }>
  /** LLM completion via the daemon bridge. */
  generate(prompt: string): Promise<string>
  /** Persist a new draft venture item. */
  saveItem(item: Record<string, any>): void
  notify(n: { eventType: string; severity: 'info' | 'warning' | 'success'; title: string; body?: string; sourceLabel: string }): void
  now?(): number
}

const MIN_EVIDENCE = 3
const MAX_IDEAS = 3
const CAPS = { topic: 12, search: 12, save: 15, document: 12, memory: 8, signal: 15, cluster: 6 }

/** Prompt version, kept on the drafts it writes (agent-quality). 2: no forced pairing, no client projects. */
export const SCOUT_PROMPT_VERSION = 2
/** Lower than the 0.7 it was: at 0.7 it drew links between projects that have none (agent-quality F5). */
export const SCOUT_TEMPERATURE = 0.4

/**
 * Whether Scout may read a project as evidence (agent-quality F5): never a
 * client project, nor a project Scout wrote, a proposed one or a practice one.
 */
export function scoutMayRead(i: { projectMode?: string; source?: string | null; status?: string }): boolean {
  return i?.projectMode !== 'client_discovery' && i?.source !== 'idea_scout' && i?.status !== 'proposed' && i?.source !== 'practice'
}

// ── Evidence bundling ─────────────────────────────────────────────────────────

function take<T>(arr: T[], n: number): T[] { return arr.slice(0, Math.max(0, n)) }

export function buildEvidence(
  state: any,
  docs: Array<{ title?: string; excerpt?: string | null; tags?: string[] }>,
  extras?: ScoutExtras,
): ScoutEvidence[] {
  const out: ScoutEvidence[] = []
  const st = state ?? {}

  // userTopics is an object keyed by topic id, not an array. Reading it with
  // Array.isArray alone quietly yielded nothing, so Scout has been drafting
  // ideas without a single one of the user's followed topics in its evidence.
  const topics: any[] = Array.isArray(st.userTopics)
    ? st.userTopics
    : (st.userTopics && typeof st.userTopics === 'object' ? Object.values(st.userTopics) : [])
  for (const t of take(topics, CAPS.topic)) {
    const name = t?.name ?? t?.slug
    if (name) out.push({ kind: 'topic', text: `Followed topic: ${name}${t?.query ? ` (query: ${t.query})` : ''}` })
  }

  const searches = st.searches && typeof st.searches === 'object'
    ? Object.entries(st.searches as Record<string, any>)
        .sort(([, a], [, b]) => String(b?.lastAt ?? '').localeCompare(String(a?.lastAt ?? '')))
    : []
  for (const [q, d] of take(searches, CAPS.search)) {
    out.push({ kind: 'search', text: `Searched "${q}" (${d?.count ?? 1}×)` })
  }

  const saves = st.saves && typeof st.saves === 'object'
    ? Object.values(st.saves as Record<string, any>)
        .filter((s: any) => s?.item?.title)
        .sort((a: any, b: any) => String(b?.savedAt ?? '').localeCompare(String(a?.savedAt ?? '')))
    : []
  for (const s of take(saves, CAPS.save) as any[]) {
    out.push({ kind: 'save', text: `Saved ${s.item.type ?? 'item'}: ${s.item.title}` })
  }

  for (const d of take(docs ?? [], CAPS.document)) {
    if (!d?.title) continue
    const excerpt = String(d.excerpt ?? '').slice(0, 140)
    out.push({ kind: 'document', text: `Document: ${d.title}${excerpt ? ` — ${excerpt}` : ''}` })
  }

  const memory = st.memoryEntries && typeof st.memoryEntries === 'object'
    ? Object.values(st.memoryEntries as Record<string, any>).filter((m: any) => m?.content)
    : []
  for (const m of take(memory, CAPS.memory) as any[]) {
    out.push({ kind: 'memory', text: `Memory note (${m.category ?? 'note'}): ${String(m.content).slice(0, 160)}` })
  }

  for (const s of take(extras?.signals ?? [], CAPS.signal)) {
    if (!s?.painText) continue
    out.push({ kind: 'signal', text: `Pain signal (${s.source ?? 'web'}, intensity ${s.intensityScore ?? '?'}/10): ${String(s.painText).slice(0, 180)}` })
  }
  for (const c of take(extras?.clusters ?? [], CAPS.cluster)) {
    if (!c?.clusterName) continue
    out.push({ kind: 'cluster', text: `Emerging pain cluster: "${c.clusterName}" (${c.signalCount ?? '?'} signals, opportunity ${Math.round(c.opportunityScore ?? 0)})` })
  }

  return out
}

// ── LLM output parsing (tolerant — local 7B models wrap JSON in prose) ────────

export function extractIdeaArray(text: string): Array<Record<string, any>> {
  const tryParse = (s: string): any => { try { return JSON.parse(s) } catch { return null } }
  const clean = String(text ?? '').replace(/```(?:json)?/gi, '').trim()

  let parsed = tryParse(clean)
  if (!parsed) {
    const start = clean.indexOf('[')
    if (start >= 0) {
      // bracket-scan to the matching close so trailing prose doesn't break parse
      let depth = 0
      for (let i = start; i < clean.length; i++) {
        if (clean[i] === '[') depth++
        else if (clean[i] === ']') { depth--; if (depth === 0) { parsed = tryParse(clean.slice(start, i + 1)); break } }
      }
    }
  }
  if (!Array.isArray(parsed)) return []
  return parsed.filter((c) =>
    c && typeof c === 'object' &&
    typeof c.title === 'string' && c.title.trim() &&
    typeof c.problem_statement === 'string' && c.problem_statement.trim(),
  )
}

// ── Dedupe ────────────────────────────────────────────────────────────────────

function tokens(s: string): Set<string> {
  return new Set(String(s ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length > 3))
}

export function isDuplicate(candidate: { title: string; problem_statement?: string }, existing: Array<{ title: string; problemStatement?: string }>): boolean {
  const ct = tokens(`${candidate.title} ${candidate.problem_statement ?? ''}`)
  if (ct.size === 0) return false
  for (const e of existing) {
    const et = tokens(`${e.title} ${e.problemStatement ?? ''}`)
    if (et.size === 0) continue
    let inter = 0
    for (const w of ct) if (et.has(w)) inter++
    const jaccard = inter / (ct.size + et.size - inter)
    if (jaccard >= 0.5) return true
    // near-identical titles alone are enough
    const tA = tokens(candidate.title), tB = tokens(e.title)
    if (tA.size > 0 && tB.size > 0) {
      let ti = 0; for (const w of tA) if (tB.has(w)) ti++
      if (ti / Math.min(tA.size, tB.size) >= 0.8) return true
    }
  }
  return false
}

/**
 * Whether an idea cites two projects that share no subject (agent-quality F5):
 * the "telehealth for physio patients and fibre customers" kind of draft.
 * Only project entries ([document]) are compared; a followed topic or a search
 * is short and legitimately shares few words with what it led to.
 */
export function blendsUnrelated(cited: string[]): boolean {
  const STOP = new Set(['document', 'with', 'that', 'this', 'their', 'they', 'from', 'have', 'will', 'into', 'about', 'more', 'than', 'what', 'when', 'which', 'users', 'user', 'customers', 'people', 'need', 'needs'])
  const docs = cited.filter((c) => c.startsWith('[document]')).map((c) => new Set([...tokens(c)].filter((w) => !STOP.has(w))))
  for (let i = 0; i < docs.length; i++) {
    for (let j = i + 1; j < docs.length; j++) {
      const a = docs[i]!, b = docs[j]!
      if (!a.size || !b.size) continue
      let inter = 0
      for (const w of a) if (b.has(w)) inter++
      if (inter / (a.size + b.size - inter) < 0.06) return true
    }
  }
  return false
}

// ── The scout ─────────────────────────────────────────────────────────────────

export class IdeaScout {
  private timer: ReturnType<typeof setInterval> | null = null
  private running = false

  constructor(
    private readonly deps: IdeaScoutDeps,
    private readonly opts: { intervalMs?: number } = {},
  ) {}

  start(): void {
    this.stop()
    this.timer = setInterval(() => {
      this.runOnce().catch((e: any) => console.warn('[idea-scout] run error:', e?.message))
    }, this.opts.intervalMs ?? 7 * 24 * 3600_000)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null }
  }

  async runOnce(extras?: ScoutExtras): Promise<ScoutResult> {
    if (this.running) return { state: 'no-candidates', evidenceCount: 0, generated: 0, saved: 0, skippedDuplicates: 0, titles: [], message: 'scout already running' }
    this.running = true
    try {
      return await this.execute(extras)
    } finally {
      this.running = false
    }
  }

  private now(): number { return this.deps.now ? this.deps.now() : Date.now() }

  private async execute(extras?: ScoutExtras): Promise<ScoutResult> {
    const state = await this.deps.loadState().catch(() => null)
    const docs = (() => { try { return this.deps.listDocuments() } catch { return [] } })()
    const evidence = buildEvidence(state, docs, extras)

    if (evidence.length < MIN_EVIDENCE) {
      return {
        state: 'insufficient-evidence', evidenceCount: evidence.length,
        generated: 0, saved: 0, skippedDuplicates: 0, titles: [],
        message: `Only ${evidence.length} evidence entries found — follow topics, save research, or run a Radar scan first.`,
      }
    }

    const existing = (() => { try { return this.deps.listVentureItems() } catch { return [] } })()
    const evidenceList = evidence.map((e, i) => `E${i + 1} [${e.kind}] ${e.text}`).join('\n')
    const avoidList = existing.slice(0, 30).map(e => `- ${e.title}`).join('\n') || '(none yet)'

    const prompt = [
      'You are a venture scout. From the user\'s OWN research evidence below, propose up to',
      `${MAX_IDEAS} NEW business/venture ideas grounded in that evidence.`,
      '',
      'EVIDENCE (numbered — cite these):',
      evidenceList,
      '',
      'DO NOT propose anything similar to these existing ideas:',
      avoidList,
      '',
      'Rules:',
      '- Cite the evidence entries each idea rests on by number (e.g. "E3") in its citations array: one is enough.',
      '- Cite two or more only when they are about the same people and the same problem. Never combine entries about different organisations, industries or problems into one idea.',
      '- Ground ideas in real pains/interests visible in the evidence; no generic startup ideas.',
      '- Use only facts in the evidence. Never invent a number, a name or a source.',
      '- Be specific about the wedge (the narrow first foothold).',
      '- If the evidence supports no new idea, reply with [].',
      '',
      'Reply with ONLY a JSON array, no prose:',
      '[{"title": "...", "problem_statement": "2-3 sentences", "target_user": "...", "wedge": "...", "why_now": "1 sentence", "citations": ["E1","E4"]}]',
    ].join('\n')

    let raw: string
    try {
      raw = await this.deps.generate(prompt)
    } catch (err: any) {
      return {
        state: 'llm-failed', evidenceCount: evidence.length,
        generated: 0, saved: 0, skippedDuplicates: 0, titles: [],
        message: String(err?.message ?? err),
      }
    }

    const candidates = extractIdeaArray(raw)
    let saved = 0, skippedDuplicates = 0, blended = 0
    const titles: string[] = []

    for (const c of candidates.slice(0, MAX_IDEAS)) {
      // Uncited candidates are dropped — the citations ARE the value.
      const cited = (Array.isArray(c.citations) ? c.citations : [])
        .map((ref: any) => {
          const m = /^E(\d+)$/i.exec(String(ref).trim())
          const idx = m ? Number(m[1]) - 1 : -1
          return idx >= 0 && idx < evidence.length ? `[${evidence[idx]!.kind}] ${evidence[idx]!.text}` : null
        })
        .filter(Boolean) as string[]
      if (cited.length === 0) continue
      // Two projects with nothing in common, made into one idea (agent-quality F5).
      if (blendsUnrelated(cited)) { blended++; continue }

      if (isDuplicate(c as any, existing)) { skippedDuplicates++; continue }

      const ts = this.now()
      const nowIso = new Date(ts).toISOString()
      const item = {
        id: `vf_scout_${ts.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        title: String(c.title).slice(0, 120),
        problemStatement: [
          String(c.problem_statement),
          c.target_user ? `Target user: ${c.target_user}` : null,
          c.wedge ? `Wedge: ${c.wedge}` : null,
        ].filter(Boolean).join('\n\n'),
        shortSummary: c.why_now ? String(c.why_now).slice(0, 200) : null,
        // Proposed, not draft. A scouted idea is PointZero putting something
        // into the user's workspace unasked; it waits for approval the same
        // way a suggested memory does, and the Ideas grid never shows it.
        status: 'proposed',
        source: 'idea_scout',
        evidenceSummary: cited,
        schemaVersion: 2,
        createdAt: nowIso,
        updatedAt: nowIso,
      }
      this.deps.saveItem(item)
      existing.push({ id: item.id, title: item.title, problemStatement: item.problemStatement })
      titles.push(item.title)
      saved++
    }

    if (saved > 0) {
      this.deps.notify({
        eventType: 'idea_scout_results',
        severity: 'info',
        title: `Idea Scout: ${saved} new candidate${saved === 1 ? '' : 's'}`,
        body: `${titles.join(' · ')} — drafted in PointZero with evidence citations. Start a project on anything promising.`,
        sourceLabel: 'Idea Scout',
      })
    }

    return {
      state: saved > 0 ? 'saved' : 'no-candidates',
      evidenceCount: evidence.length,
      generated: candidates.length,
      saved, skippedDuplicates, titles,
      ...(blended ? { skippedBlends: blended } : {}),
    }
  }
}
