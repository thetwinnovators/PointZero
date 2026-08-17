// src/venture-intel/IntelligenceTab.jsx
//
// The Venture Flow intelligence loop, as a tab beside the existing ones.
//
// It shows the whole ladder rather than only the conclusions: what is being
// watched, what is being held back and why, what reached a recommendation, and
// what the historical record says for and against. A single complaint visibly
// sits at the bottom of the ladder, which is the point — the loop is a machine
// for not jumping to solutions.

import { useCallback, useEffect, useState } from 'react'
import {
  Radar, AlertTriangle, RefreshCw, ChevronDown, ChevronRight, Check, X, Clock,
  Search, ShieldQuestion, History, ScrollText, Plus,
} from 'lucide-react'
import {
  ventureIntelApi, MATURITY, RECOMMENDATION, MATCH_TYPE, CONFIDENCE,
} from './api.js'
import { showToast } from '../notifications/toastStore.js'

const rel = (iso) => {
  if (!iso) return '—'
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)
  if (!Number.isFinite(d)) return '—'
  return d > 0 ? `${d}d ago` : 'today'
}

function Pill({ text, color, bg }) {
  return (
    <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded"
          style={{ background: bg ?? `${color}1f`, color }}>
      {text}
    </span>
  )
}

/** How far up the ladder this candidate is, and what the next rung needs. */
function Ladder({ maturity, gap }) {
  const order = Object.entries(MATURITY).slice(0, 4)
  const current = MATURITY[maturity]?.rank ?? 0
  return (
    <div>
      <div className="flex items-center gap-1">
        {order.map(([id, m], i) => (
          <div key={id} className="flex items-center gap-1">
            <span
              className="text-[9px] px-1.5 py-0.5 rounded"
              style={m.rank <= current
                ? { background: `${m.color}22`, color: m.color }
                : { color: 'rgba(255,255,255,0.2)' }}
            >
              {m.label}
            </span>
            {i < order.length - 1 && <ChevronRight size={9} className="text-white/15" aria-hidden="true" />}
          </div>
        ))}
      </div>
      {gap?.missing?.length > 0 && (
        <p className="text-[10.5px] text-white/35 mt-1.5 leading-relaxed">
          To reach {gap.next?.replace(/_/g, ' ')}: {gap.missing.join('; ')}.
        </p>
      )}
    </div>
  )
}

function CrossCheck({ cc }) {
  if (!cc) return null
  return (
    <div className="rounded-lg px-3 py-2 mt-2"
         style={{ background: 'rgba(167,139,250,0.06)', border: '1px solid rgba(167,139,250,0.2)' }}>
      <div className="flex items-center gap-1.5 mb-1">
        <History size={11} className="text-violet-300/80" aria-hidden="true" />
        <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-violet-300/80">
          Historical cross-check
        </span>
      </div>
      <p className="text-[11.5px] text-white/65 leading-relaxed">{cc.summary}</p>

      {cc.matches?.length > 0 && (
        <div className="mt-2 space-y-1">
          {cc.matches.slice(0, 3).map((m) => {
            const t = MATCH_TYPE[m.matchType] ?? MATCH_TYPE.partial_match
            return (
              <div key={m.solutionId} className="flex items-start gap-2">
                <Pill text={t.label} color={t.color} />
                <span className="text-[11px] text-white/60 flex-1 min-w-0">
                  {m.title}
                  <span className="text-white/30"> · {m.outcomeStatus.replace(/_/g, ' ')} · {m.ageDays}d old</span>
                </span>
              </div>
            )
          })}
        </div>
      )}

      {cc.reusablePatterns?.length > 0 && (
        <p className="text-[11px] text-white/50 mt-2">
          <span className="text-emerald-300/70">Reusable:</span> {cc.reusablePatterns.join(', ')}
        </p>
      )}
      {cc.failedPatterns?.length > 0 && (
        <p className="text-[11px] text-white/50 mt-1">
          <span className="text-rose-300/70">Failed before:</span> {cc.failedPatterns.join(', ')}
        </p>
      )}
      {cc.mustRevalidate?.length > 0 && (
        <ul className="mt-1.5 space-y-0.5">
          {cc.mustRevalidate.map((r) => (
            <li key={r} className="text-[11px] text-amber-200/60 leading-relaxed">— {r}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

function CandidateCard({ cand, busy, onAct }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(null)
  const [drafting, setDrafting] = useState(false)
  const [contradiction, setContradiction] = useState('')

  const m = MATURITY[cand.maturity] ?? MATURITY.single_observation
  const c = CONFIDENCE[cand.confidence?.level] ?? CONFIDENCE.weak

  async function makeDraft() {
    setDrafting(true)
    try { setDraft(await ventureIntelApi.draft(cand.clusterId)) }
    catch (e) { showToast({ severity: 'warning', title: 'Could not draft', body: e?.message ?? String(e) }) }
    finally { setDrafting(false) }
  }

  return (
    <div className="rounded-xl overflow-hidden"
         style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)' }}>
      <div className="px-4 py-3">
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <p className="text-[13px] font-semibold text-white/90 leading-snug">{cand.label}</p>
            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
              <Pill text={m.label} color={m.color} />
              <Pill text={c.label} color={c.color} />
              <span className="text-[10.5px] text-white/35">
                {cand.stats.signalCount} signals · {cand.stats.distinctDays} days ·
                {' '}{cand.stats.sourceFamilies.length} independent source{cand.stats.sourceFamilies.length === 1 ? '' : 's'}
              </span>
            </div>
          </div>
          <span className="text-[15px] font-bold tabular-nums flex-shrink-0" style={{ color: m.color }}>
            {cand.opportunityScore}
          </span>
        </div>

        <div className="mt-2.5"><Ladder maturity={cand.maturity} gap={cand.gap} /></div>

        {/* Contradictions are never hidden: found or not-yet-looked-for, both say so. */}
        <div className="mt-2 flex items-center gap-1.5">
          <ShieldQuestion size={11} className={cand.stats.contradictionSearched ? 'text-emerald-300/60' : 'text-amber-300/60'} aria-hidden="true" />
          <span className="text-[11px] text-white/50">
            {cand.stats.contradictionSearched
              ? (cand.contradictions.length
                  ? `${cand.contradictions.length} piece(s) of contradicting evidence on file`
                  : 'Searched for contradicting evidence — none found')
              : 'Nobody has looked for evidence against this yet'}
          </span>
        </div>

        <button onClick={() => setOpen((v) => !v)}
                className="mt-2 text-[11px] text-white/40 hover:text-white/80 inline-flex items-center gap-1">
          {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          {open ? 'Hide the evidence' : `Show the ${cand.signals.length} observations behind this`}
        </button>

        {open && (
          <div className="mt-2 space-y-1.5">
            {cand.signals.slice(-8).map((s) => (
              <div key={s.id} className="rounded-md px-2.5 py-1.5"
                   style={{ background: 'rgba(255,255,255,0.02)' }}>
                <div className="flex items-center gap-1.5">
                  <Pill text={s.source.replace(/_/g, ' ')} color="#7dd3fc" />
                  <span className="text-[10px] text-white/25">{rel(s.occurredAt)} · {s.severity}</span>
                </div>
                <p className="text-[11px] text-white/60 mt-1 leading-relaxed">{s.raw}</p>
              </div>
            ))}
            {cand.contradictions.length > 0 && (
              <div className="rounded-md px-2.5 py-1.5"
                   style={{ background: 'rgba(251,113,133,0.06)', border: '1px solid rgba(251,113,133,0.2)' }}>
                <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-rose-300/70">Against</span>
                {cand.contradictions.map((x) => (
                  <p key={x} className="text-[11px] text-white/60 mt-0.5 leading-relaxed">{x}</p>
                ))}
              </div>
            )}
            <div className="flex gap-1.5 pt-1">
              <input
                value={contradiction}
                onChange={(e) => setContradiction(e.target.value)}
                placeholder="Record evidence that argues against this…"
                className="flex-1 rounded-md px-2.5 py-1.5 text-[11.5px] text-white/80 outline-none"
                style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.12)' }}
              />
              <button
                onClick={() => { onAct('contradiction', cand, contradiction); setContradiction('') }}
                disabled={busy}
                className="px-2.5 py-1.5 rounded-md text-[11.5px] text-white/70 hover:bg-white/[0.06] disabled:opacity-40"
                style={{ border: '1px solid rgba(255,255,255,0.12)' }}
              >
                {contradiction.trim() ? 'Record' : 'Searched, found none'}
              </button>
            </div>
          </div>
        )}
      </div>

      {draft && (
        <div className="px-4 pb-3" style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}>
          <div className="flex items-center gap-1.5 mt-3 mb-1.5">
            <Pill text={(RECOMMENDATION[draft.card.recommendation] ?? {}).label ?? draft.card.recommendation}
                  color={(RECOMMENDATION[draft.card.recommendation] ?? {}).color ?? '#9ca3af'} />
            <span className="text-[10.5px] text-white/35">
              urgency {draft.card.urgency.replace(/_/g, ' ')} · impact {draft.card.expectedImpact}
            </span>
          </div>

          <p className="text-[12px] font-semibold text-white/85">{draft.problem.title}</p>
          <p className="text-[11.5px] text-white/60 leading-relaxed mt-1">{draft.problem.problemSummary}</p>

          {draft.card.reasons?.length > 0 && (
            <ul className="mt-2 space-y-0.5">
              {draft.card.reasons.map((r) => (
                <li key={r} className="text-[11px] text-white/50 leading-relaxed">— {r}</li>
              ))}
            </ul>
          )}

          <CrossCheck cc={draft.card.crossCheck} />

          {draft.card.openQuestions?.length > 0 && (
            <div className="mt-2">
              <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-white/30">Still unknown</span>
              <ul className="mt-0.5 space-y-0.5">
                {draft.card.openQuestions.map((q) => (
                  <li key={q} className="text-[11px] text-white/45 leading-relaxed">— {q}</li>
                ))}
              </ul>
            </div>
          )}

          <details className="mt-2">
            <summary className="text-[11px] text-white/35 hover:text-white/70 cursor-pointer">
              Full problem statement
            </summary>
            <pre className="text-[10.5px] text-white/55 whitespace-pre-wrap leading-relaxed mt-1.5 rounded-lg px-3 py-2"
                 style={{ background: 'rgba(0,0,0,0.25)' }}>{draft.document}</pre>
          </details>
        </div>
      )}

      <div className="px-4 py-2.5 flex flex-wrap gap-2"
           style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}>
        {!draft ? (
          <button
            onClick={makeDraft}
            disabled={drafting || busy || cand.maturity === 'single_observation'}
            title={cand.maturity === 'single_observation'
              ? 'A single observation cannot become a problem statement — it needs to recur first'
              : 'Draft a problem statement. Nothing is saved until you approve it.'}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold disabled:opacity-30"
            style={{ background: 'rgba(56,189,248,0.15)', border: '1px solid rgba(56,189,248,0.35)', color: '#7dd3fc' }}
          >
            {drafting ? <RefreshCw size={12} className="animate-spin" /> : <Search size={12} />}
            Draft problem statement
          </button>
        ) : (
          <button
            onClick={() => onAct('approve', cand, draft)}
            disabled={busy}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold disabled:opacity-40"
            style={{ background: 'rgba(52,211,153,0.15)', border: '1px solid rgba(52,211,153,0.35)', color: '#6ee7b7' }}
          >
            <Check size={12} /> Approve as a Venture Flow problem
          </button>
        )}
        <button onClick={() => onAct('dismiss', cand)} disabled={busy}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] text-white/50 hover:bg-white/[0.06] disabled:opacity-40"
                style={{ border: '1px solid rgba(255,255,255,0.12)' }}>
          <X size={12} /> Not a problem
        </button>
      </div>
    </div>
  )
}

export default function IntelligenceTab() {
  const [state, setState] = useState('loading')
  const [error, setError] = useState('')
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [showHeld, setShowHeld] = useState(false)

  const load = useCallback(() => {
    setState('loading')
    Promise.all([
      ventureIntelApi.getCandidates(),
      ventureIntelApi.getStats().catch(() => null),
      ventureIntelApi.getProblems('approved').catch(() => ({ problems: [] })),
      ventureIntelApi.getLearning().catch(() => null),
    ])
      .then(([cands, stats, problems, learning]) => {
        setData({ ...cands, stats, problems: problems.problems ?? [], learning })
        setState('ok')
      })
      .catch((e) => { setError(e?.message ?? String(e)); setState('error') })
  }, [])

  useEffect(() => { load() }, [load])

  async function act(kind, cand, payload) {
    setBusy(true)
    try {
      if (kind === 'approve') {
        await ventureIntelApi.approveProblem(payload.problem, payload.card)
        showToast({ severity: 'success', title: 'Saved as a Venture Flow problem', body: payload.problem.title })
      } else if (kind === 'dismiss') {
        await ventureIntelApi.dismiss(cand.clusterId, 'not a problem')
        showToast({ severity: 'success', title: 'Dismissed', durationMs: 3_000 })
      } else if (kind === 'contradiction') {
        await ventureIntelApi.recordContradictions(cand.clusterId, payload?.trim() ? [payload.trim()] : [])
        showToast({ severity: 'success', title: payload?.trim() ? 'Contradiction recorded' : 'Recorded: searched, none found', durationMs: 3_000 })
      }
      load()
    } catch (e) {
      showToast({ severity: 'warning', title: 'Action failed', body: e?.message ?? String(e) })
    } finally { setBusy(false) }
  }

  if (state === 'error') {
    return (
      <div className="p-6">
        <div className="rounded-lg px-4 py-3 flex items-center gap-2"
             style={{ background: 'rgba(251,113,133,0.07)', border: '1px solid rgba(251,113,133,0.25)' }}>
          <AlertTriangle size={13} className="text-rose-300/80 flex-shrink-0" aria-hidden="true" />
          <p className="text-[12px] text-white/70">
            Can’t reach the intelligence loop — {error}. Nothing is being watched right now, and that is a
            connection problem rather than an absence of signals.
          </p>
          <button onClick={load} className="ml-auto text-[11px] font-semibold text-rose-200/80 hover:text-rose-100 inline-flex items-center gap-1">
            <RefreshCw size={11} /> Retry
          </button>
        </div>
      </div>
    )
  }

  const surfaceable = data?.surfaceable ?? []
  const held = data?.held ?? []

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <h2 className="text-[15px] font-semibold text-white/90 inline-flex items-center gap-2">
            <Radar size={15} className="text-sky-300/80" aria-hidden="true" /> Problem intelligence
          </h2>
          <p className="text-[12px] text-white/45 mt-1 leading-relaxed max-w-[680px]">
            Signals from the app, your research and the market, clustered and climbed up an evidence ladder.
            A complaint, an error or a headline is one observation — it becomes a problem only once it recurs,
            is corroborated by independent sources, and survives a look for evidence against it.
          </p>
        </div>
        <button onClick={load} disabled={busy}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] text-white/70 hover:bg-white/[0.06] disabled:opacity-40"
                style={{ border: '1px solid rgba(255,255,255,0.14)' }}>
          <RefreshCw size={12} className={state === 'loading' ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {data?.stats && (
        <div className="flex flex-wrap gap-2">
          {[
            ['Signals seen', data.stats.signals, '#7dd3fc'],
            ['Being watched', data.stats.openClusters, '#fbbf24'],
            ['Meets your bar', data.stats.surfaceable, '#34d399'],
            ['Approved problems', data.stats.problems, '#a78bfa'],
            ['Past solutions on file', data.stats.solutions, '#6ee7b7'],
            ['Outcomes recorded', data.stats.outcomes, '#9ca3af'],
          ].map(([label, n, color]) => (
            <div key={label} className="rounded-lg px-3 py-2"
                 style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)' }}>
              <div className="text-[9.5px] font-semibold uppercase tracking-[0.09em] text-white/30">{label}</div>
              <div className="text-[16px] font-bold mt-0.5" style={{ color }}>{n ?? 0}</div>
            </div>
          ))}
        </div>
      )}

      {state === 'loading' && <p className="text-[12px] text-white/30 py-8 text-center">Reading signals…</p>}

      {state === 'ok' && surfaceable.length === 0 && held.length === 0 && (
        <div className="rounded-lg px-4 py-6 text-center"
             style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.07)' }}>
          {/* "Signals seen: 12" above "No signals yet" is a contradiction on
              one screen. Signals that were ingested and then dismissed are not
              the same as none ever arriving, and the difference tells you
              whether the loop has an input problem or a judgement problem. */}
          <p className="text-[12.5px] text-white/55">
            {data?.stats?.signals > 0
              ? `Nothing on the ladder. All ${data.stats.signals} signal(s) reported so far were dismissed or withdrawn.`
              : 'No signals yet — nothing has been reported to the loop.'}
          </p>
          <p className="text-[11px] text-white/35 mt-1.5 leading-relaxed max-w-[520px] mx-auto">
            The loop watches app errors, workflow failures, your feedback, research and market sources.
            It stays empty until something is fed to it, which is honest: an empty ladder means no
            observations, not a healthy product.
          </p>
        </div>
      )}

      {surfaceable.map((c) => (
        <CandidateCard key={c.clusterId} cand={c} busy={busy} onAct={act} />
      ))}

      {/* Held-back candidates are shown on request, never silently dropped —
          the user should be able to audit what the thresholds are filtering. */}
      {held.length > 0 && (
        <div>
          <button onClick={() => setShowHeld((v) => !v)}
                  className="text-[11.5px] text-white/40 hover:text-white/80 inline-flex items-center gap-1">
            {showHeld ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {held.length} candidate{held.length === 1 ? '' : 's'} held below your threshold
          </button>
          {showHeld && (
            <div className="mt-2 space-y-2">
              {held.map((c) => (
                <div key={c.clusterId} className="rounded-lg px-3 py-2"
                     style={{ background: 'rgba(255,255,255,0.015)', border: '1px solid rgba(255,255,255,0.05)' }}>
                  <div className="flex items-center gap-2">
                    <span className="text-[12px] text-white/60 flex-1 min-w-0 truncate">{c.label}</span>
                    <Pill text={(MATURITY[c.maturity] ?? {}).label ?? c.maturity}
                          color={(MATURITY[c.maturity] ?? {}).color ?? '#6b7280'} />
                  </div>
                  <p className="text-[10.5px] text-white/30 mt-1">{c.surfaceReason}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {data?.problems?.length > 0 && (
        <div>
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.09em] text-white/30 mb-2 mt-4">
            Approved problems ({data.problems.length})
          </h3>
          <div className="space-y-2">
            {data.problems.map((p) => (
              <div key={p.id} className="rounded-lg px-4 py-3"
                   style={{ background: 'rgba(52,211,153,0.04)', border: '1px solid rgba(52,211,153,0.18)' }}>
                <div className="flex items-center gap-2">
                  <span className="text-[12.5px] font-semibold text-white/85 flex-1 min-w-0">{p.title}</span>
                  <Pill text={(CONFIDENCE[p.confidence?.level] ?? {}).label ?? '—'}
                        color={(CONFIDENCE[p.confidence?.level] ?? {}).color ?? '#6b7280'} />
                </div>
                <p className="text-[11.5px] text-white/55 mt-1 leading-relaxed">{p.problemSummary}</p>
                <p className="text-[10.5px] text-white/30 mt-1.5">
                  Next step: {p.recommendedNextStep.replace(/_/g, ' ')} · opportunity {p.impact?.opportunityScore}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {data?.learning && (
        <div className="rounded-lg px-4 py-3 mt-2"
             style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.07)' }}>
          <div className="flex items-center gap-1.5 mb-1">
            <ScrollText size={11} className="text-white/30" aria-hidden="true" />
            <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-white/30">
              What the loop has learned about its own judgement
            </span>
          </div>
          <p className="text-[11.5px] text-white/55 leading-relaxed">{data.learning.note}</p>
          {data.learning.outcomes > 0 && (
            <p className="text-[11px] text-white/40 mt-1">
              {data.learning.problemsConfirmedReal} of {data.learning.outcomes} confirmed real
              {data.learning.recommendationUsefulRate != null &&
                ` · recommendations useful ${Math.round(data.learning.recommendationUsefulRate * 100)}% of the time`}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
