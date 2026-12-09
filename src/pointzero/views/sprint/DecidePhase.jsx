// src/pointzero/views/sprint/DecidePhase.jsx — phase 3, the Decision view
// (PRD §6.2): score gauge, coverage, the verdict with its code-generated
// rationale (always visible), "Why not BUILD?", the five pillars with their
// evidence, web research, the scorecard detail, and the disposition.
// Nothing here computes a score or a verdict: it shows what code computed.

import PillarsPanel from './PillarsPanel.jsx'
import { OriginChip } from '../../design/components/Origin.jsx'
import { originOf, isAI } from '../../core/provenance.js'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Gauge, ArrowRight, Play, Scale, AlertTriangle, HelpCircle, ListChecks, Flag, Search, Hourglass, ClipboardCheck, Route, RotateCcw } from 'lucide-react'
import { openEditPath } from '../path/editPath.js'
import Button from '../../design/components/Button.jsx'
import { TextField } from '../../design/components/Field.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { VERDICTS } from '../../design/components/badgeTables.js'
import { Meter, Term } from '../../design/components/Misc.jsx'
import { TrayCard } from '../../design/components/TrayPanel.jsx'
import { Section, ScoreGauge } from './parts.jsx'
import { SectionLook } from './sectionLook.js'
import ResearchPanel from './ResearchPanel.jsx'
import AllSources from './AllSources.jsx'
import Scorecard from '../components/Scorecard.jsx'
import ScoreAudit from '../components/ScoreAudit.jsx'
import { coverageSummary } from '../../core/coverage.js'
import { computeCompositeScore } from '../../core/shared.js'
import { simulate } from '../../core/whatif.js'
import { pillarRows, overallFreshness, whyNotBuild } from '../../core/decision.js'
import { itemVerdict, stageStates, needsWork, discoveryDone, hasOutput, PHASE_LABELS } from '../../core/sprintFlow.js'
import { isClientProject } from '../../core/clientDiscovery.js'
import { setDisposition, DISPOSITIONS } from '../../core/evidenceOps.js'
import { provisional, reviewAssumption, reopenAssumption } from '../../core/assumptions.js'

// The choices are actions (usability test, 2026-12-03: "Validated" read as something that had already happened).
const DISPOSITION_LABEL = { validated: 'Go ahead', parked: 'Park it', dropped: 'Drop it' }

function freshnessLine(f) {
  const parts = [f.fresh && `${f.fresh} fresh`, f.aging && `${f.aging} aging`, f.stale && `${f.stale} stale`, f.undated && `${f.undated} undated`].filter(Boolean)
  return parts.length ? parts.join(', ') : 'no dated web sources'
}

/**
 * Runs stage 5 again, where the scorecard is incomplete: no score, fewer than
 * five pillars, or a pillar under another name (user, 2026-12-08: "Never have
 * an empty state without a resolution").
 */
function RerunScorecard({ s, entity }) {
  return (
    <Button pzId="decide.scorecard.rerun" data-pz-entity-id={entity} variant="secondary" size="sm" icon={RotateCcw}
      disabled={s.running || !!s.generating} onClick={() => s.run({ only: ['stage5'] })}>Run stage 5 again</Button>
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

/**
 * No scorecard yet: never a dead end (user, 2026-12-08: "Never have an empty
 * state without a resolution"). Each case offers the step that resolves it.
 */
function NoScorecard({ s }) {
  const { item } = s
  const [, setParams] = useSearchParams()
  const go = (phase) => setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', phase); n.delete('view'); n.delete('item'); return n })
  const stages = stageStates(item)
  const st5 = stages.find((x) => x.key === 'stage5')
  const ready = discoveryDone(item) || hasOutput(item)
  const build = () => { go('analyse'); s.run({ only: stages.filter(needsWork).map((x) => x.key) }) }
  return (
    <Section title="Decision" icon={Gauge}>
      {!ready ? (
        <>
          <p className="text-body text-ink">There is no scorecard yet. The analysis builds it, and the analysis needs the problem first.</p>
          <Button pzId="decide.empty.define" variant="primary" iconRight={ArrowRight} className="self-start" onClick={() => go(isClientProject(item) ? 'define' : 'research')}>Go to {isClientProject(item) ? 'Problem definition' : PHASE_LABELS.research}</Button>
        </>
      ) : st5?.state === 'skipped' ? (
        <>
          <p className="text-body text-ink">There is no scorecard yet: stage 5, which builds it, is not on your path. Add the Idea scorecard and verdict to your path.</p>
          <div className="flex flex-wrap gap-2">
            <Button pzId="decide.empty.edit-path" variant="primary" icon={Route} onClick={openEditPath}>Edit path</Button>
            <Button pzId="decide.empty.analyse" variant="secondary" iconRight={ArrowRight} onClick={() => go('analyse')}>Go to Analyze</Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-body text-ink">There is no scorecard yet. Stage 5 of the analysis builds it from what you have{st5?.state === 'failed' ? '; its last run failed' : ''}.</p>
          <div className="flex flex-wrap gap-2">
            <Button pzId="decide.empty.build" variant="agent" icon={Play} disabled={!!s.generating} onClick={build}>{st5?.state === 'failed' ? 'Retry the scorecard' : 'Build the scorecard'}</Button>
            <Button pzId="decide.empty.analyse" variant="secondary" iconRight={ArrowRight} onClick={() => go('analyse')}>Go to Analyze</Button>
          </div>
        </>
      )}
    </Section>
  )
}

// Each verdict's card colour and what it means for the next step.
const VERDICT_LOOK = {
  BUILD: { card: 'bg-build-tint!', word: 'text-build', icon: 'text-build', means: 'The evidence supports building v1.' },
  VALIDATE: { card: 'bg-validate-tint!', word: 'text-validate', icon: 'text-validate', means: 'Promising, not proven: test the riskiest assumptions before you build.' },
  PARK: { card: 'bg-park-tint!', word: 'text-heading', icon: 'text-park-accent', means: 'Not strong enough yet: set it aside and come back with new evidence.' },
  DROP: { card: 'bg-drop-tint!', word: 'text-heading', icon: 'text-drop-accent', means: 'Below the floor: stop here unless something important changes.' },
}

/** The verdict word, large, with its icon: never colour alone. */
function VerdictHeadline({ verdict }) {
  const v = VERDICTS[verdict]
  const look = VERDICT_LOOK[verdict]
  if (!v || !look) return null
  const Icon = v.icon
  return (
    <p className={`flex items-center gap-2 font-heading text-h2 ${look.word}`}>
      <Icon size={28} strokeWidth={1.5} aria-hidden="true" className={look.icon} />{v.label}
    </p>
  )
}

export default function DecidePhase({ s, next }) {
  const { item } = s
  const [now] = useState(() => new Date())
  const [, setParams] = useSearchParams()
  // Try other scores (replaces What if, user 2026-12-08): null when off. Never saved.
  const [tries, setTries] = useState(null)
  const sim = useMemo(() => (tries ? simulate(item, tries, now) : null), [item, tries, now])
  if (!item.stage5?.pillars) return <NoScorecard s={s} />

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
  const go = (phase) => setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', phase); n.delete('view'); n.delete('item'); return n })
  const showWhy = why.length > 0 && verdict?.verdict !== 'BUILD'
  // Gather evidence under "Why not Build?" already goes to Web research.
  const gatherShown = showWhy && why.some((w) => w.kind === 'evidence' || w.kind === 'age')
  // A low score or a weak pillar comes from the analysis, so Analyze is where it changes;
  // too few pillars has Run stage 5 again above (user, 2026-12-08: never a dead end).
  const scoreLow = why.some((w) => w.kind === 'score' || w.kind === 'pillar')

  return (
    // The score and verdict fixed on the right, the rest of Decide on the left
    // (user, 2026-12-02); below 1024 px the verdict comes first. Each section
    // is the shared panel (user, 2026-12-06).
    <SectionLook.Provider value="panel">
    <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-6">
      <aside aria-label="Score and verdict" className="lg:sticky lg:top-[var(--pz-sprint-top)] lg:order-2 lg:max-h-[calc(100vh-var(--pz-sprint-top)-1rem)] lg:overflow-y-auto">
      {/* The score, the verdict under it, the coverage and Why not Build, each in
          its own container (user, 2026-12-08: "better visual separation"). */}
      <Section id="decide-verdict" title="Score and verdict" icon={Gauge} cards>
          <TrayCard className="gap-3!" data-pz-id="decide.score">
            <Term concept="concept.composite-score"><span className="text-caption text-ink-soft">Score, computed by PointZero from the five pillars</span></Term>
            {score != null ? <ScoreGauge score={score} tried={sim?.changed.length ? sim.after.score : null} /> : <p className="text-body text-ink">No score: no pillar has a number.</p>}
            {sim?.changed.length > 0 && (
              <p className="flex flex-col gap-1 bg-copilot-tint px-3 py-2 text-caption font-normal text-ink" role="status" aria-live="polite" data-pz-id="decide.whatif.result">
                <span>Your try (not saved): <span className="font-semibold tabular-nums">{sim.after.score ?? '—'}</span>{sim.after.verdict ? <>, which PointZero would call <span className="font-semibold">{VERDICTS[sim.after.verdict.verdict]?.label ?? sim.after.verdict.verdict}</span></> : null}.</span>
                {sim.after.verdict?.rationale && <span>{sim.after.verdict.rationale}</span>}
              </p>
            )}
            {isAI(originOf(item, 'stage5')) && (
              <p className="flex flex-wrap items-center gap-1.5 text-caption font-normal text-ink-soft">
                <OriginChip origin={originOf(item, 'stage5')} prefix="Pillar scores: " />
                PointZero computes the score from them; the AI does not set it.
              </p>
            )}
          </TrayCard>

        {verdict && (
          // The verdict as the headline of its card, in its own colour, with what it
          // means and why (user, 2026-12-08: "make this visually clear").
          <TrayCard className={`gap-3! border-transparent! ${(VERDICT_LOOK[verdict.verdict] ?? VERDICT_LOOK.VALIDATE).card}`} role="status" data-pz-id="decide.verdict">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Term concept="concept.verdict"><span className="text-caption text-ink-soft">Verdict</span></Term>
              {prov && <Term concept="concept.provisional"><Chip icon={Hourglass} tone="provisional">Provisional</Chip></Term>}
            </div>
            <VerdictHeadline verdict={verdict.verdict} />
            <p className="text-body font-semibold text-heading">{(VERDICT_LOOK[verdict.verdict] ?? VERDICT_LOOK.VALIDATE).means}</p>
            <p className="border-t border-ink/10 pt-3 text-body text-ink">{verdict.rationale}</p>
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
          </TrayCard>
        )}

          <TrayCard className="gap-3!" data-pz-id="decide.coverage">
            <Term concept="concept.pillar-coverage">
              <span className="inline-flex items-center gap-1 text-body text-ink tabular-nums">
                {cov.pillars.scored < 5 && <AlertTriangle size={14} strokeWidth={1.5} className="text-drop-accent" aria-hidden="true" />}
                {cov.pillars.scored}/5 pillars{cov.pillars.scored < 5 ? ': not comparable with other projects' : ''}
              </span>
            </Term>
            <Term concept="concept.evidence-coverage">
              <Meter done={cov.evidence.backed} total={cov.evidence.total} what="Pillar" label="Evidence coverage" valueText={`${cov.evidence.backed} of ${cov.evidence.total} pillars backed by outside evidence (Build needs ${Math.ceil(0.6 * cov.evidence.total)})`} />
            </Term>
            <Term concept="concept.freshness">
              <span className="text-caption font-normal text-ink-soft">Web sources: {freshnessLine(fresh)}{fresh.oldest ? `; oldest source ${fresh.oldest.slice(0, 10)}` : ''}</span>
            </Term>
            {/* No dated source: Web research is where they come from (user, 2026-12-08: never a dead end). */}
            {!(fresh.fresh || fresh.aging || fresh.stale || fresh.undated) && !gatherShown && (
              <Button pzId="decide.freshness.gather" variant="tertiary" size="sm" icon={Search} className="self-start" onClick={gather}>Find web sources</Button>
            )}
            {cov.pillars.unmapped.length > 0 && <p className="text-caption font-normal text-ink-soft">Left out of the score (not one of the five pillars): {cov.pillars.unmapped.join(', ')}.</p>}
            {/* No score, fewer than five pillars, or one under another name: stage 5 can score them again. */}
            {(cov.pillars.scored < 5 || cov.pillars.unmapped.length > 0) && <span className="self-start"><RerunScorecard s={s} entity="coverage" /></span>}
          </TrayCard>

        {showWhy && (
          <TrayCard className="gap-2!" data-pz-id="decide.why">
            <h3 className="flex items-center gap-1.5 text-body font-medium text-ink"><HelpCircle size={16} strokeWidth={1.5} className="text-primary" aria-hidden="true" />Why not Build?</h3>
            <ul className="list-disc space-y-1 pl-5 text-caption font-normal text-ink">{why.map((w, i) => <li key={i}>{w.text}</li>)}</ul>
            {(gatherShown || scoreLow) && (
              <div className="flex flex-wrap gap-2">
                {gatherShown && (
                  <Button pzId="decide.gather-evidence" variant={next === 'gather-evidence' ? 'primary' : 'secondary'} size="sm" icon={Search} onClick={gather}>Gather evidence</Button>
                )}
                {scoreLow && <Button pzId="decide.why.analyse" variant="secondary" size="sm" iconRight={ArrowRight} onClick={() => go('analyse')}>Go to Analyze</Button>}
              </div>
            )}
          </TrayCard>
        )}
      </Section>
      </aside>

      <div className="flex min-w-0 flex-col gap-5 lg:order-1">
      {/* Each pillar score shown once (user, 2026-12-08): radar against a benchmark,
          rows with score and evidence, and Try other scores in place of What if. */}
      <Section id="decide-pillars" title="Pillars and evidence" icon={Scale} description="Each pillar once: its shape against the benchmark, then its score and evidence. Open a pillar to review its sources, confirm or reject them, or add your own. Only evidence that is not the model's own counts.">
        <PillarsPanel s={s} rows={rows} now={now} tries={tries} setTries={setTries} RerunScorecard={RerunScorecard} />
      </Section>

      <AllSources item={item} />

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
