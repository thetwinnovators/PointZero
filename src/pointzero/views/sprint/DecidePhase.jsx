// src/pointzero/views/sprint/DecidePhase.jsx — phase 3, the Decision view
// (PRD §6.2): score gauge, coverage, the verdict with its code-generated
// rationale (always visible), "Why not BUILD?", the five pillars with their
// evidence, web research, the scorecard detail, and the disposition.
// Nothing here computes a score or a verdict: it shows what code computed.

import WhatIfPanel from './WhatIfPanel.jsx'
import { OriginChip } from '../../design/components/Origin.jsx'
import { originOf, isAI } from '../../core/provenance.js'
import { useState } from 'react'
import { Gauge, Scale, ChevronDown, ChevronRight, AlertTriangle, HelpCircle, ListChecks, Flag, Search, Hourglass, ClipboardCheck } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextField } from '../../design/components/Field.jsx'
import { VerdictBadge, Chip } from '../../design/components/Badge.jsx'
import { Meter, Term } from '../../design/components/Misc.jsx'
import { Section, ScoreGauge } from './parts.jsx'
import { SectionLook } from './sectionLook.js'
import EvidencePanel from './EvidencePanel.jsx'
import ResearchPanel from './ResearchPanel.jsx'
import AllSources from './AllSources.jsx'
import Scorecard from '../components/Scorecard.jsx'
import ScoreAudit from '../components/ScoreAudit.jsx'
import { coverageSummary } from '../../core/coverage.js'
import { computeCompositeScore } from '../../core/shared.js'
import { pillarRows, overallFreshness, whyNotBuild } from '../../core/decision.js'
import { itemVerdict } from '../../core/sprintFlow.js'
import { setDisposition, DISPOSITIONS } from '../../core/evidenceOps.js'
import { provisional, reviewAssumption, reopenAssumption } from '../../core/assumptions.js'

// The choices are actions (usability test, 2026-12-03: "Validated" read as something that had already happened).
const DISPOSITION_LABEL = { validated: 'Go ahead', parked: 'Park it', dropped: 'Drop it' }

function freshnessLine(f) {
  const parts = [f.fresh && `${f.fresh} fresh`, f.aging && `${f.aging} aging`, f.stale && `${f.stale} stale`, f.undated && `${f.undated} undated`].filter(Boolean)
  return parts.length ? parts.join(', ') : 'no dated web sources'
}

function PillarRow({ s, row, now }) {
  const [open, setOpen] = useState(false)
  const pct = row.score == null ? 0 : Math.max(0, Math.min(10, row.score)) * 10
  return (
    // Very light teal while closed, white when opened (user, 2026-12-06).
    <li className={`border-b border-line last:border-0 transition-colors duration-200 ${open ? "bg-page" : "bg-primary-tint/50"}`} data-pz-entity="pillar" data-pz-entity-id={row.name}>
      <button
        type="button"
        data-pz-id="decide.pillar.toggle"
        data-pz-entity-id={row.key}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="grid w-full grid-cols-[20px_1fr] items-center gap-x-2 gap-y-1 px-3 py-3 text-left hover:bg-primary-tint md:grid-cols-[20px_180px_1fr_auto]"
      >
        {open ? <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /> : <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />}
        <span className="text-body font-medium text-ink">
          {row.name}
          {row.mapped
            ? <span className="text-caption font-normal"> · weight {row.weight}{row.key !== row.name ? ` (named “${row.key}” in the scorecard)` : ''}</span>
            : <span className="text-caption font-normal"> · {row.reason === 'duplicate' ? 'a second name for a pillar already scored' : 'not one of the five pillars'}; left out of the score</span>}
        </span>
        <span className="col-start-2 flex items-center gap-2 md:col-start-auto">
          <span className="h-2 w-full max-w-60 overflow-hidden rounded-xs bg-ink-muted/30" aria-hidden="true"><span className="block h-full bg-primary" style={{ width: `${pct}%` }} /></span>
          <span className="w-12 text-body tabular-nums text-ink">{row.score == null ? '—' : `${row.score}/10`}</span>
        </span>
        <span className="col-start-2 flex flex-wrap items-center gap-3 text-caption font-normal text-ink-soft md:col-start-auto">
          {row.qualifying
            ? <span className="inline-flex items-center gap-1 rounded-pill border border-build-accent bg-build-tint px-2 text-build">Backed</span>
            : <span className="inline-flex h-5 items-center rounded-pill bg-note-blush px-2 text-caption font-semibold text-heading">Not backed</span>}
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>{row.counts.discovery} yours</span>
            <span>{row.counts.web} confirmed web</span>
            <span>{row.counts.drafts} to review</span>
          </span>
        </span>
      </button>
      {open && (
        <div className="px-3 pb-4 md:pl-8">
          {!row.mapped && <p className="mb-2 text-caption font-normal text-ink-soft">Evidence here does not count toward the verdict, because this is not one of the five pillars.</p>}
          <p className="mb-2 text-caption font-normal text-ink-soft">Web sources: {freshnessLine(row.freshness)}{row.freshness.oldest ? `; oldest ${row.freshness.oldest.slice(0, 10)}` : ''}.</p>
          <EvidencePanel s={s} pillar={row.key} now={now} />
        </div>
      )}
    </li>
  )
}

const ORIGIN = { assumed: 'Agent .0 assumed', skipped: 'You skipped the question', 'copilot-draft': 'Agent .0 drafted' }

/** The assumptions ledger (CF-4): review each to make the verdict final (UA-4). */
function Assumptions({ s }) {
  const list = Array.isArray(s.item.copilotAssumptions) ? s.item.copilotAssumptions : []
  const [drafts, setDrafts] = useState({})
  if (!list.length) return null
  const open = list.filter((a) => !a.reviewedAt).length
  return (
    <Section id="decide-assumptions" title="Assumptions" icon={ClipboardCheck} description={open ? `${open} not reviewed yet. Until they are, the verdict is shown as Provisional. Correct any that are wrong, then mark them reviewed; if a correction matters, re-run the stages it affects.` : 'All reviewed. The verdict is final.'}>
      <ul className="flex flex-col">
        {list.map((a) => (
          <li key={a.id} className="flex flex-col gap-1.5 border-b border-line py-2 last:border-0" data-pz-entity="assumption" data-pz-entity-id={a.id}>
            <span className="text-caption font-normal text-ink-soft">{ORIGIN[a.origin] ?? 'Assumption'}{a.reviewedAt ? `; reviewed ${String(a.reviewedAt).slice(0, 10)}` : ''}</span>
            {a.reviewedAt ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex-1 text-body text-ink">{a.text}</span>
                <Button pzId="decide.assumptions.reopen" data-pz-entity-id={a.id} variant="tertiary" size="sm" onClick={() => s.save(reopenAssumption(s.latest.current, a.id))}>Reopen</Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-[14rem] flex-1">
                  <TextField pzId="decide.assumptions.text" data-pz-entity-id={a.id} label="Assumption" value={drafts[a.id] ?? a.text} onChange={(e) => setDrafts((d) => ({ ...d, [a.id]: e.target.value }))} />
                </div>
                <Button pzId="decide.assumptions.review" data-pz-entity-id={a.id} variant="secondary" size="sm" onClick={() => s.save(reviewAssumption(s.latest.current, a.id, { text: drafts[a.id] }))}>Mark reviewed</Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Section>
  )
}

function Disposition({ s }) {
  const d = s.item.disposition
  const [value, setValue] = useState(d?.value ?? null)
  const [reason, setReason] = useState(d?.reason ?? '')
  const changed = value !== (d?.value ?? null) || (reason.trim() || null) !== (d?.reason ?? null)
  return (
    <Section id="decide-disposition" title="Leadership decision" icon={Flag} description="What you will do with this idea. The verdict is PointZero's; this is yours. It does not change the score or the verdict.">
      <div role="radiogroup" aria-label="Decision" className="flex flex-wrap gap-2">
        {DISPOSITIONS.map((v) => (
          <button
            key={v} type="button" role="radio" aria-checked={value === v}
            data-pz-id="decide.disposition.choice" data-pz-entity-id={v}
            onClick={() => setValue(v)}
            className={`h-9 rounded-md border px-3 text-body ${value === v ? 'border-primary bg-primary-tint font-medium text-ink' : 'border-ink-muted text-ink hover:border-primary'}`}
          >{DISPOSITION_LABEL[v]}</button>
        ))}
      </div>
      <TextField pzId="decide.disposition.reason" label="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <Button pzId="decide.disposition.save" variant="secondary" size="sm" disabled={!value || !changed} onClick={() => s.apply(setDisposition(s.latest.current, value, reason))}>Save decision</Button>
        {d && <Button pzId="decide.disposition.clear" variant="tertiary" size="sm" onClick={() => { setValue(null); setReason(''); s.apply(setDisposition(s.latest.current, null)) }}>Clear</Button>}
        {d && <span className="text-caption font-normal text-ink-soft">You chose {DISPOSITION_LABEL[d.value]} on {String(d.decidedAt).slice(0, 10)}{d.reason ? `: ${d.reason}` : ''}.</span>}
      </div>
    </Section>
  )
}

export default function DecidePhase({ s, next }) {
  const { item } = s
  const [now] = useState(() => new Date())
  if (!item.stage5?.pillars) {
    return (
      <Section title="Decision" icon={Gauge}>
        <p className="text-body text-ink">There is no scorecard yet. Run the analysis (stage 5 builds the scorecard), or retry stage 5 in Analyse.</p>
      </Section>
    )
  }
  // Computed from the pillars by code, as on the Projects list; the stored number only if there is nothing to compute from.
  const stored = Number(item.compositeScore)
  const score = computeCompositeScore(item.stage5.pillars) ?? (item.compositeScore != null && Number.isFinite(stored) ? stored : null)
  const verdict = itemVerdict(item, now)
  const prov = provisional(item)
  const cov = coverageSummary(item, { now })
  const fresh = overallFreshness(item, now)
  const why = whyNotBuild(item, now)
  const rows = pillarRows(item, now)
  const unbacked = rows.filter((r) => r.mapped && !r.qualifying).map((r) => r.name)
  const gather = () => document.getElementById('decide-research')?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  return (
    // The score and verdict fixed on the right, the rest of Decide on the left
    // (user, 2026-12-02); below 1024 px the verdict comes first. Each section
    // is the shared panel (user, 2026-12-06).
    <SectionLook.Provider value="panel">
    <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-6">
      <aside aria-label="Score and verdict" className="lg:sticky lg:top-[var(--pz-sprint-top)] lg:order-2 lg:max-h-[calc(100vh-var(--pz-sprint-top)-1rem)] lg:overflow-y-auto">
      <Section id="decide-verdict" title="Score and verdict" icon={Gauge}>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3" data-pz-id="decide.score">
            <Term concept="concept.composite-score"><span className="text-caption text-ink-soft">Score, computed by PointZero from the five pillars</span></Term>
            {score != null ? <ScoreGauge score={score} /> : <p className="text-body text-ink">No score: no pillar has a number.</p>}
            {isAI(originOf(item, 'stage5')) && (
              <p className="flex flex-wrap items-center gap-1.5 text-caption font-normal text-ink-soft">
                <OriginChip origin={originOf(item, 'stage5')} prefix="Pillar scores: " />
                PointZero computes the score from them; the AI does not set it.
              </p>
            )}
          </div>
          <div className="flex flex-col gap-3 border-t border-line pt-3" data-pz-id="decide.coverage">
            <Term concept="concept.pillar-coverage">
              <span className="inline-flex items-center gap-1 text-body text-ink tabular-nums">
                {cov.pillars.scored < 5 && <AlertTriangle size={14} strokeWidth={1.5} className="text-drop-accent" aria-hidden="true" />}
                {cov.pillars.scored}/5 pillars{cov.pillars.scored < 5 ? ': not comparable with other projects' : ''}
              </span>
            </Term>
            <Term concept="concept.evidence-coverage">
              <Meter done={cov.evidence.backed} total={cov.evidence.total} what="Pillar" label="Evidence coverage" valueText={`${cov.evidence.backed} of ${cov.evidence.total} pillars backed (BUILD needs 60%)`} />
            </Term>
            <Term concept="concept.freshness">
              <span className="text-caption font-normal text-ink-soft">Web sources: {freshnessLine(fresh)}{fresh.oldest ? `; oldest source ${fresh.oldest.slice(0, 10)}` : ''}</span>
            </Term>
            {cov.pillars.unmapped.length > 0 && <p className="text-caption font-normal text-ink-soft">Left out of the score (not one of the five pillars): {cov.pillars.unmapped.join(', ')}.</p>}
          </div>
        </div>

        {verdict && (
          <div className="flex flex-col gap-2 rounded-md bg-primary-tint p-3" role="status" data-pz-id="decide.verdict">
            <div className="flex flex-wrap items-center gap-2">
              <Term concept="concept.verdict"><span className="text-caption text-ink-soft">Verdict</span></Term>
              <VerdictBadge verdict={verdict.verdict} />
              {prov && <Term concept="concept.provisional"><Chip icon={Hourglass} tone="provisional">Provisional</Chip></Term>}
            </div>
            <p className="text-caption font-normal text-ink">{verdict.rationale}</p>
            {prov && (
              <div className="flex flex-wrap items-center gap-2 rounded-md bg-provisional-tint px-3 py-2" role="note">
                <Hourglass size={16} strokeWidth={1.5} aria-hidden="true" />
                <span className="flex-1 text-body text-ink">
                  Provisional: {prov.count} {prov.count === 1 ? 'item needs' : 'items need'} your review.
                  <span className="block text-caption font-normal">{prov.reason}</span>
                </span>
                <Button pzId="decide.review-now" variant="primary" size="inner" to={`/sprints/${item.id}?view=review`}>Review now</Button>
              </div>
            )}
            {Array.isArray(item.verdictHistory) && item.verdictHistory.length > 0 && (
              <details className="text-caption">
                <summary data-pz-id="decide.verdict.history" className="cursor-pointer text-primary">
                  Verdict history ({item.verdictHistory.length}): last changed {String(item.verdictHistory.at(-1).at).slice(0, 10)}
                </summary>
                <ol className="mt-2 flex flex-col gap-1">
                  {[...item.verdictHistory].reverse().map((h, i) => (
                    <li key={i} className="font-normal text-ink"><span className="tabular-nums">{String(h.at).slice(0, 10)}</span>: {h.note}</li>
                  ))}
                </ol>
              </details>
            )}
          </div>
        )}

        {why.length > 0 && verdict?.verdict !== 'BUILD' && (
          <div className="flex flex-col gap-2">
            <h3 className="flex items-center gap-1.5 text-body font-medium text-ink"><HelpCircle size={16} strokeWidth={1.5} className="text-primary" aria-hidden="true" />Why not Build?</h3>
            <ul className="list-disc space-y-1 pl-5 text-caption font-normal text-ink">{why.map((w, i) => <li key={i}>{w.text}</li>)}</ul>
            {why.some((w) => w.kind === 'evidence' || w.kind === 'age') && (
              <Button pzId="decide.gather-evidence" variant={next === 'gather-evidence' ? 'primary' : 'secondary'} size="sm" icon={Search} onClick={gather} className="self-start">Gather evidence</Button>
            )}
          </div>
        )}
      </Section>
      </aside>

      <div className="flex min-w-0 flex-col gap-5 lg:order-1">
      <Section id="decide-pillars" title="Pillars and evidence" icon={Scale} description="Open a pillar to review its sources, confirm or reject them, or add your own discovery evidence. Only evidence that is not the model's own counts.">
        <ul className="rounded-md border border-line bg-page">{rows.map((r) => <PillarRow key={r.name} s={s} row={r} now={now} />)}</ul>
      </Section>

      <AllSources item={item} />

      <WhatIfPanel item={item} />

      <Assumptions s={s} />

      <ResearchPanel s={s} suggestPillars={unbacked} />

      <Section
        id="decide-scorecard"
        title="Scorecard detail"
        icon={ListChecks}
      >
        {/* Always shown (user, 2026-12-06: "don't hide this"). */}
        <div className="flex flex-col gap-4"><Scorecard scorecard={item.stage5} /><ScoreAudit scoreAudit={item.stage5?.scoreAudit} /></div>
      </Section>

      <Disposition s={s} />
      </div>
    </div>
    </SectionLook.Provider>
  )
}
