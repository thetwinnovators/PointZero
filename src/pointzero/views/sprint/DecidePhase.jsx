// src/pointzero/views/sprint/DecidePhase.jsx — phase 3, the Decision view
// (PRD §6.2): score gauge, coverage, the verdict with its code-generated
// rationale (always visible), "Why not BUILD?", the five pillars with their
// evidence, web research, the scorecard detail, and the disposition.
// Nothing here computes a score or a verdict: it shows what code computed.

import PillarsPanel from './PillarsPanel.jsx'
import { OriginChip } from '../../design/components/Origin.jsx'
import { originOf, isAI } from '../../core/provenance.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Gauge, Lock, ArrowRight, Play, Scale, AlertTriangle, HelpCircle, ListChecks, Flag, Search, Hourglass, ClipboardCheck, Route, RotateCcw, BookCheck, ChevronDown, ChevronUp, MessageCircleQuestion, BadgeCheck, PenLine } from 'lucide-react'
import HypothesisBadge from '../client/HypothesisBadge.jsx'
import { whatYouNowKnow, KNOWN_ORDER } from '../../core/knownNow.js'
import { openEditPath } from '../path/editPath.js'
import Button from '../../design/components/Button.jsx'
import { TextField, TextArea, SelectField } from '../../design/components/Field.jsx'
import { LEADERS } from '../../core/team.js'
import { RadioGroup } from '../../design/components/RadioGroup.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { VERDICTS } from '../../design/components/badgeTables.js'
import { Meter, Term, EmptyState, Card } from '../../design/components/Misc.jsx'
import { TrayCard } from '../../design/components/TrayPanel.jsx'
import { Section, ScoreGauge } from './parts.jsx'
import { SectionLook } from './sectionLook.js'
import PhaseParts from './PhaseParts.jsx'
import { StageFeasibility } from './AnalysePhase.jsx'
import { openAnalysis, revealById } from './reveal.js'
import { outputsInUse } from '../../core/outputState.js'
import { partsFor } from '../../core/navigation.js'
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
import { compiled, honestRead } from '../../core/decisionSummary.js'
import { fileNotes } from '../../core/fileKnowledge.js'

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

const ORIGIN = { assumed: '.0 assumed', skipped: 'You skipped the question', 'copilot-draft': '.0 drafted' }

/** How each kind of knowing reads in What you now know. */
const KNOWN_LABEL = { validated: 'Confirmed', invalidated: 'Ruled out', 'client-reported': 'From the client', sourced: 'From a source' }
const KNOWN_FIRST = 4

/**
 * What you now know (user, 2026-12-09): what a person, the client or a source
 * has backed, strongest first, and how much is still assumed. Computed by code
 * (core/knownNow.js). Never a dead end: with nothing known it offers Questions to ask.
 */
function KnownNow({ item }) {
  const [, setParams] = useSearchParams()
  const [all, setAll] = useState(false)
  const k = whatYouNowKnow(item)
  const go = (phase, part = null) => setParams((cur) => {
    const n = new URLSearchParams(cur)
    n.set('phase', phase)
    if (part) n.set('part', part); else n.delete('part')
    n.delete('view'); n.delete('item')
    return n
  })
  const shown = all ? k.known : k.known.slice(0, KNOWN_FIRST)
  return (
    <TrayCard className="gap-3!" data-pz-id="decide.known">
      <h3 className="flex items-center gap-1.5 text-body font-medium text-ink"><BookCheck size={16} strokeWidth={1.5} className="text-primary" aria-hidden="true" />What you now know</h3>
      {k.known.length === 0 ? (
        <EmptyState icon={BookCheck} title="Nothing is backed yet"
          action={<Button pzId="decide.known.ask" variant="secondary" size="sm" icon={MessageCircleQuestion} onClick={() => go('validate', 'questions')}>Questions to ask</Button>}>
          Everything is still a hypothesis until a person, the client or a source confirms it. Questions to ask lists what to check first.
        </EmptyState>
      ) : (
        <>
          <ul aria-label="What you know, by how you know it" className="grid grid-cols-2 gap-x-3 gap-y-1.5">
            {KNOWN_ORDER.map((st) => (
              <li key={st} className="flex items-center justify-between gap-2 text-caption font-normal text-ink">
                <span>{KNOWN_LABEL[st]}</span>
                <span className="font-data tabular-nums text-heading">{k.counts[st]}</span>
              </li>
            ))}
          </ul>
          <ul className="flex flex-col gap-2 border-t border-line pt-3">
            {shown.map((r) => (
              <li key={r.id} className="flex flex-col items-start gap-1">
                <HypothesisBadge status={r.status} />
                <span className="text-caption font-normal text-ink">{r.text}</span>
              </li>
            ))}
          </ul>
          {k.known.length > KNOWN_FIRST && (
            <Button pzId="decide.known.all" variant="tertiary" size="sm" icon={all ? ChevronUp : ChevronDown} className="self-start" aria-expanded={all} onClick={() => setAll((v) => !v)}>
              {all ? 'Show fewer' : `Show all ${k.known.length}`}
            </Button>
          )}
        </>
      )}
      {k.intake && <p className="text-caption font-normal text-ink-soft">Client facts: {k.intake.known} of {k.intake.total} known.</p>}
      {k.assumed > 0 && <p className="text-caption font-normal text-ink-soft">{k.assumed} still assumed.</p>}
      {k.assumed > 0 && k.known.length > 0 && (
        <Button pzId="decide.known.ask" variant="secondary" size="sm" icon={MessageCircleQuestion} className="self-start" onClick={() => go('validate', 'questions')}>Questions to ask</Button>
      )}
    </TrayCard>
  )
}

/** The assumptions ledger (CF-4): review each to make the verdict final (UA-4). */
function Assumptions({ s }) {
  const list = Array.isArray(s.item.copilotAssumptions) ? s.item.copilotAssumptions : []
  const [drafts, setDrafts] = useState({})
  const [, setParams] = useSearchParams()
  // Never a blank tab (user, 2026-12-09: "no dead ends"): say why it is empty and where to go next.
  if (!list.length) {
    const toPart = (id) => setParams((cur) => { const n = new URLSearchParams(cur); n.set('part', id); return n }, { replace: true })
    return (
      <Section id="decide-assumptions" title="Assumptions" icon={ClipboardCheck}>
        <EmptyState icon={ClipboardCheck} title="Nothing is assumed for you"
          action={<Button pzId="decide.assumptions.next" variant="primary" iconRight={ArrowRight} onClick={() => toPart('decision')}>Go to Decision</Button>}>
          .0 has not drafted any answers on this project, so there is nothing to review here. When it does, each draft is listed here to correct and mark reviewed before the verdict is final.
        </EmptyState>
      </Section>
    )
  }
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

const stamp = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')

/** One signed decision (user, 2026-12-09: "the card with their digital signature will be placed below"). */
function SignedDecision({ r, current }) {
  return (
    <Card as="li" radius="md" data-pz-id="decide.disposition.signed" data-pz-entity-id={r.signature ?? r.decidedAt}
      className={`flex flex-col gap-4 border p-5 ${current ? 'border-primary-soft' : 'border-line'}`}>
      <div className="flex flex-wrap items-center gap-2">
        {r.value ? <Chip>{DISPOSITION_LABEL[r.value]}</Chip> : <Chip>Decision cleared</Chip>}
        {current && <Chip className="bg-primary-tint text-heading">Current decision</Chip>}
        <time dateTime={r.decidedAt} className="ml-auto text-caption font-normal text-ink-soft">{stamp(r.decidedAt)}</time>
      </div>
      {r.reason && <p className="max-w-[80ch] whitespace-pre-wrap text-body text-ink">{r.reason}</p>}
      <div className="flex flex-wrap items-end justify-between gap-4 border-t border-line pt-4">
        {r.by ? (
          <div className="flex flex-col">
            {/* The signature: the signer's name, written as a signature. */}
            <span className="font-heading text-h2 font-light italic leading-tight text-heading">{r.by.name}</span>
            <span className="text-caption font-normal text-ink-soft">{r.by.name}{r.by.role ? `, ${r.by.role}` : ''}</span>
          </div>
        ) : <span className="text-caption font-normal text-ink-soft">Recorded before decisions were signed</span>}
        {r.signature && (
          <div className="flex flex-col items-end gap-0.5 text-caption font-normal text-ink-soft">
            <span className="flex items-center gap-1 font-semibold text-primary"><BadgeCheck size={16} strokeWidth={1.5} aria-hidden="true" />Signed digitally</span>
            <span className="font-data tabular-nums">Signature ID {r.signature}</span>
          </div>
        )}
      </div>
    </Card>
  )
}

function Disposition({ s, title = 'Your decision', onReady = null, yieldPrimary = false }) {
  const d = s.item.disposition
  const [value, setValue] = useState(d?.value ?? null)
  const [reason, setReason] = useState('')
  // Who decided: one of the (made-up) leaders (user, 2026-12-09).
  const [whoId, setWhoId] = useState('')
  const by = LEADERS.find((p) => p.id === whoId) ?? null
  const ready = !!value && !!by && reason.trim().length > 0
  // One primary on the page: Save and sign takes it once the decision is filled in.
  useEffect(() => { onReady?.(ready) }, [onReady, ready])
  const record = [...(Array.isArray(s.item.dispositionHistory) ? s.item.dispositionHistory : d ? [d] : [])].reverse()
  // Locked until the pillars are scored (user, 2026-12-09): the decision rests on
  // the score and its evidence. A choice made earlier is kept, never cleared.
  if (computeCompositeScore(s.item.stage5?.pillars) == null) {
    // To Score and verdict on this page, which says what the score needs and offers it (no dead end).
    const toScore = () => revealById('decide-no-score')
    return (
      <Section id="decide-disposition" title={title} icon={Flag}>
        <EmptyState icon={Lock} title="Opens once there is a score"
          action={<Button pzId="decide.disposition.locked.go" variant="secondary" iconRight={ArrowRight} onClick={toScore}>See what the score needs</Button>}>
          Your decision rests on the score and the evidence behind each pillar, so you record it once the pillars are scored.
          {d?.value ? ` Your earlier choice, ${DISPOSITION_LABEL[d.value]}, is kept.` : ''}
        </EmptyState>
      </Section>
    )
  }
  const missing = !value ? 'Choose a decision first.' : !by ? 'Choose who decided first.' : !reason.trim() ? 'Write the reason first.' : undefined
  function sign() {
    s.apply(setDisposition(s.latest.current, value, reason, new Date(), by))
    setReason('')
    setWhoId('')
  }
  return (
    <Section id="decide-disposition" title={title} icon={Flag} description="What the business will do with this idea, signed by whoever decided. The verdict is PointZero's; this is yours. It does not change the score or the verdict.">
      {/* Streamlined (user, 2026-12-09): decision and signer side by side, the reason under them, one Save. */}
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,320px)]">
        <RadioGroup pzId="decide.disposition.choice" legend="Decision" inline
          options={DISPOSITIONS.map((v) => ({ value: v, label: DISPOSITION_LABEL[v] }))}
          value={value} onChange={setValue} />
        <SelectField pzId="decide.disposition.by" label="Decided by" required value={whoId} onChange={(e) => setWhoId(e.target.value)}
          options={[{ value: '', label: 'Choose who decided' }, ...LEADERS.map((p) => ({ value: p.id, label: `${p.name}, ${p.role}` }))]} />
      </div>
      <TextArea pzId="decide.disposition.reason" label="Reason" required rows={3} value={reason}
        hint="Saved with their name, the time and a signature ID. Earlier decisions stay below."
        onChange={(e) => setReason(e.target.value)} />
      <div className="flex flex-wrap items-center gap-3">
        <Button pzId="decide.disposition.save" variant={yieldPrimary && !ready ? 'secondary' : 'primary'} size="sm" icon={PenLine} disabled={!ready} title={missing} onClick={sign}>Save and sign</Button>
        {!ready && <span className="text-caption font-normal text-ink-soft">{missing}</span>}
      </div>
      {/* Every decision, newest first, each a signed card; nothing is overwritten. */}
      {record.length > 0 && (
        <div data-pz-id="decide.disposition.record" className="flex flex-col gap-3 border-t border-line pt-5">
          <h4 className="text-body font-semibold text-heading">Signed decisions ({record.length})</h4>
          <ol className="flex flex-col gap-3">
            {record.map((r, i) => <SignedDecision key={`${r.decidedAt}-${i}`} r={r} current={i === 0 && !!r.value && d?.decidedAt === r.decidedAt} />)}
          </ol>
        </div>
      )}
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
  const build = () => s.run({ only: stages.filter(needsWork).map((x) => x.key) })
  return (
    <Section id="decide-no-score" title="Score and verdict" icon={Gauge}>
      {!ready ? (
        <EmptyState icon={Gauge} title="No scorecard yet"
          action={<Button pzId="decide.empty.define" variant="primary" iconRight={ArrowRight} onClick={() => go(isClientProject(item) ? 'define' : 'research')}>Go to {isClientProject(item) ? 'Problem definition' : PHASE_LABELS.research}</Button>}>
          The analysis builds the scorecard, and the analysis needs the problem first.
        </EmptyState>
      ) : st5?.state === 'skipped' ? (
        <EmptyState icon={Route} title="No scorecard yet"
          action={<Button pzId="decide.empty.edit-path" variant="primary" icon={Route} onClick={openEditPath}>Edit path</Button>}>
          Stage 5, which builds the scorecard, is not on your path. Add the Idea scorecard and verdict to your path.
        </EmptyState>
      ) : (
        <EmptyState icon={Gauge} title="No scorecard yet"
          action={(
            <div className="flex flex-wrap gap-2">
              <Button pzId="decide.empty.build" variant="agent" icon={Play} disabled={!!s.generating} onClick={build}>{st5?.state === 'failed' ? 'Retry the scorecard' : 'Build the scorecard'}</Button>
              <Button pzId="decide.empty.analyse" variant="secondary" icon={ListChecks} onClick={openAnalysis}>Open Analysis</Button>
            </div>
          )}>
          Stage 5 of the analysis builds it from what you have{st5?.state === 'failed' ? '; its last run failed' : ''}.
        </EmptyState>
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

// The tag on each compiled row: backed, the model's, or nothing yet.
const COMPILED_TONE = { ok: 'build', ai: 'copilot', none: 'drop' }

/**
 * The Decision page, kept simple for leadership (mockup
 * decide-leadership-summary.html; user, 2026-12-09: "build the new decision
 * page"): the score and verdict, an honest account of what the project has
 * compiled, a short read, and the signed decision. The detail stays one link
 * away. Every line is worked out by code (core/decisionSummary.js).
 */
function DecisionSummary({ s, now, next = null, detail = null }) {
  const { item } = s
  const [, setParams] = useSearchParams()
  const toPart = (id) => setParams((cur) => { const n = new URLSearchParams(cur); n.set('part', id); return n }, { replace: true })
  // Pillars and evidence folded in, closed until asked for (user, 2026-12-09: "remove "Pillars and evidence" page").
  const [detailOpen, setDetailOpen] = useState(false)
  // The next step is the page's one primary: Gather evidence, until a decision is ready to sign.
  const [signable, setSignable] = useState(false)
  const gatherFirst = next === 'gather-evidence' && !signable
  const fold = useRef(null)
  useEffect(() => {
    const el = fold.current
    if (!el) return undefined
    // Show me, Gather evidence or a link to a pillar opens the section first.
    const open = () => setDetailOpen(true)
    el.addEventListener('pz:reveal', open)
    return () => el.removeEventListener('pz:reveal', open)
  }, [])
  const openDetail = () => { setDetailOpen(true); requestAnimationFrame(() => document.getElementById('decide-pillars-fold')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })) }
  const stored = Number(item.compositeScore)
  const score = item.stage5?.pillars ? (computeCompositeScore(item.stage5.pillars) ?? (item.compositeScore != null && Number.isFinite(stored) ? stored : null)) : null
  const verdict = item.stage5?.pillars ? itemVerdict(item, now) : null
  const prov = provisional(item)
  const rows = compiled(item, { files: fileNotes(item.id).length, now })
  const read = honestRead(item, { now })
  const look = verdict ? (VERDICT_LOOK[verdict.verdict] ?? VERDICT_LOOK.VALIDATE) : null
  const pillar = (p) => `${p.name}, ${p.score} of 10${p.backed ? ', backed by outside evidence' : ', the model’s estimate'}`
  return (
    <div className="flex flex-col gap-5" data-pz-id="decide.summary">
      {/* Two columns on a wide screen (user, 2026-12-09: "2 column layout"); read in order when narrow. */}
      <div className="grid items-start gap-5 xl:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-5">
      {score == null || !verdict ? <NoScorecard s={s} /> : (
        <Section id="decide-summary-verdict" title="Score and verdict" icon={Gauge}>
          <div className="grid gap-6 md:grid-cols-[280px_minmax(0,1fr)] md:items-stretch xl:grid-cols-1">
            <div className="flex flex-col items-center gap-2 text-center" data-pz-id="decide.score">
              <Term concept="concept.composite-score"><span className="text-caption text-ink-soft">Score, computed by PointZero from the five pillars</span></Term>
              <ScoreGauge score={score} model={computeCompositeScore(item.stage5.pillars, { evidence: false })} />
              {isAI(originOf(item, 'stage5')) && (
                <p className="flex flex-wrap items-center justify-center gap-1.5 text-caption font-normal text-ink-soft">
                  <OriginChip origin={originOf(item, 'stage5')} prefix="Pillar scores: " />
                  PointZero computes the score from them; the AI does not set it.
                </p>
              )}
            </div>
            <div className={`flex flex-col justify-center gap-3 rounded-xs px-6 py-6 ${look.card.replace('!', '')}`} role="status" data-pz-id="decide.verdict">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Term concept="concept.verdict"><span className="text-caption text-ink-soft">Verdict</span></Term>
                {prov && <Term concept="concept.provisional"><Chip icon={Hourglass} tone="provisional">Provisional</Chip></Term>}
              </div>
              <VerdictHeadline verdict={verdict.verdict} />
              <p className="text-lead text-heading">{look.means}</p>
              <p className="max-w-[62ch] border-t border-ink/10 pt-3 text-body text-ink">{verdict.rationale}</p>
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
            </div>
          </div>
        </Section>
      )}

      <Section id="decide-summary-compiled" title="What the project has compiled" icon={ListChecks}>
        <ul className="flex flex-col" data-pz-id="decide.summary.compiled">
          {rows.map((r) => (
            <li key={r.key} data-pz-entity-id={r.key} className="grid gap-x-4 gap-y-1 border-t border-line py-3.5 first:border-t-0 first:pt-0 md:grid-cols-[180px_minmax(0,1fr)_auto] md:items-baseline">
              <span className="text-body font-semibold text-heading">{r.label}</span>
              <span className="text-body text-ink">{r.detail}</span>
              <Chip tone={COMPILED_TONE[r.tag.tone]} className="justify-self-start">{r.tag.text}</Chip>
            </li>
          ))}
        </ul>
      </Section>
      </div>

      <div className="flex min-w-0 flex-col gap-5">
      {(read.strongest || read.openCount > 0 || read.change.length > 0) && (
        <Section id="decide-summary-read" title="The honest read" icon={Scale}>
          <div className="flex flex-col gap-6" data-pz-id="decide.summary.read">
            <div className="grid gap-6 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <h4 className="text-body font-semibold text-heading">Strongest</h4>
                <p className="text-body text-ink">{read.strongest ? pillar(read.strongest) : 'No pillar has a score yet.'}</p>
              </div>
              <div className="flex flex-col gap-1.5">
                <h4 className="text-body font-semibold text-heading">Weakest</h4>
                <p className="text-body text-ink">{read.weakest ? pillar(read.weakest) : 'No pillar stands out as weaker.'}</p>
              </div>
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <h4 className="text-body font-semibold text-heading">Not known yet</h4>
                {read.unknown.length ? (
                  <>
                    <ul className="flex list-disc flex-col gap-1 pl-5 text-body text-ink">{read.unknown.map((u, i) => <li key={i}>{u}</li>)}</ul>
                    {read.openCount > read.unknown.length && <p className="text-caption font-normal text-ink-soft">{read.openCount} hypotheses are still assumed{read.highCount ? `, ${read.highCount} of them high priority` : ''}.</p>}
                  </>
                ) : <p className="text-body text-ink">Every hypothesis in the register has been checked.</p>}
              </div>
            </div>
            {read.change.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <h4 className="text-body font-semibold text-heading">What would change the decision</h4>
                <ul className="flex list-disc flex-col gap-1 pl-5 text-body text-ink">{read.change.map((c, i) => <li key={i}>{c}</li>)}</ul>
                {/* Never a dead end: evidence is gathered on Pillars and evidence, in Web research. */}
                {read.needsEvidence && (
                  <Button pzId="decide.summary.gather" variant={gatherFirst ? 'primary' : 'secondary'} size="sm" icon={Search} className="mt-2 self-start" onClick={() => { setDetailOpen(true); revealById('decide-research') }}>Gather evidence</Button>
                )}
              </div>
            )}
          </div>
        </Section>
      )}

      <Disposition s={s} onReady={setSignable} yieldPrimary={gatherFirst} />
      </div>
      </div>

      <nav aria-label="The detail behind this" className="flex flex-wrap items-center gap-x-6 gap-y-2" data-pz-id="decide.summary.detail">
        <span className="text-caption font-normal text-ink-soft">The detail behind this:</span>
        {detail && <Button pzId="decide.summary.detail.link" data-pz-entity-id="pillars" variant="inline" onClick={openDetail}>Pillars and evidence</Button>}
        {[['feasibility', 'Priority matrix'], ['assumptions', 'Assumptions']].map(([id, label]) => (
          <Button key={id} pzId="decide.summary.detail.link" data-pz-entity-id={id} variant="inline" onClick={() => toPart(id)}>{label}</Button>
        ))}
      </nav>

      {detail && (
        // Each pillar's score and evidence, sources to confirm, web research and the scorecard detail.
        <div ref={fold} id="decide-pillars-fold" className="flex flex-col gap-4 scroll-mt-[var(--pz-sprint-top,8rem)]">
          <Button pzId="decide.pillars.fold" variant="secondary" icon={detailOpen ? ChevronUp : ChevronDown} className="self-start" aria-expanded={detailOpen} aria-controls="decide-pillars-body"
            onClick={() => setDetailOpen((v) => !v)}>{detailOpen ? 'Hide pillars and evidence' : 'Pillars and evidence'}</Button>
          <div id="decide-pillars-body" hidden={!detailOpen} className="flex flex-col gap-5">{detail}</div>
        </div>
      )}
    </div>
  )
}

export default function DecidePhase({ s, next }) {
  const { item } = s
  const [now] = useState(() => new Date())
  // Try other scores (replaces What if, user 2026-12-08): null when off. Never saved.
  const [tries, setTries] = useState(null)
  const sim = useMemo(() => (tries ? simulate(item, tries, now) : null), [item, tries, now])
  // Decide's sub-tabs: the Decision page (with the pillars and evidence folded in), feasibility and the assumptions.
  const partsWith = (pillars) => {
    const node = { decision: <DecisionSummary s={s} now={now} next={next} detail={item.stage5?.pillars ? pillars : null} />, feasibility: <StageFeasibility s={s} />, assumptions: <Assumptions s={s} /> }
    return partsFor('decide', { inUse: outputsInUse(item), client: isClientProject(item) }).map((p) => ({ ...p, node: node[p.id] }))
  }
  const DESC = 'Whether to build: the score and its evidence, how feasible it is, what is still assumed, and what you decide.'
  // The Decision page carries the score and verdict itself, full width, for leadership (user, 2026-12-09).
  const [params, setParams] = useSearchParams()
  const decideParts = partsFor('decide', { inUse: outputsInUse(item), client: isClientProject(item) })
  const onSummary = (decideParts.some((p) => p.id === params.get('part')) ? params.get('part') : decideParts[0]?.id) === 'decision'
  // Show me on a control in the hidden side column opens the Priority matrix, where the column shows.
  const side = useRef(null)
  useEffect(() => {
    const el = side.current
    if (!el) return undefined
    const reveal = () => setParams((cur) => { const n = new URLSearchParams(cur); n.set('part', 'feasibility'); return n }, { replace: true })
    el.addEventListener('pz:reveal', reveal)
    return () => el.removeEventListener('pz:reveal', reveal)
  })
  if (!item.stage5?.pillars) return <SectionLook.Provider value="panel"><PhaseParts phase="decide" title="Decide" description={DESC} parts={partsWith(<NoScorecard s={s} />)} /></SectionLook.Provider>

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
  // Web research is in Pillars and evidence on the Decision page: revealing it opens that page and the section.
  const gather = () => revealById('decide-research')
  const showWhy = why.length > 0 && verdict?.verdict !== 'BUILD'
  // Gather evidence under "Why not Build?" already goes to Web research.
  const gatherShown = showWhy && why.some((w) => w.kind === 'evidence' || w.kind === 'age')
  // A low score or a weak pillar comes from the analysis, so its menu is where it changes;
  // too few pillars has Run stage 5 again above (user, 2026-12-08: never a dead end).
  const scoreLow = why.some((w) => w.kind === 'score' || w.kind === 'pillar')

  return (
    // The score and verdict fixed on the right, the rest of Decide on the left
    // (user, 2026-12-02); below 1024 px the verdict comes first. Each section
    // is the shared panel (user, 2026-12-06).
    <SectionLook.Provider value="panel">
    <div className={`flex flex-col gap-5 lg:items-start lg:gap-6 ${onSummary ? '' : 'lg:grid lg:grid-cols-[minmax(0,1fr)_400px]'}`}>
      {/* On the Decision page the score and verdict are on the page itself, so this column steps aside;
          Show me on one of its controls opens the Priority matrix, where it is shown. */}
      <aside ref={side} hidden={onSummary} aria-label="Score and verdict" className="lg:sticky lg:top-[var(--pz-sprint-top)] lg:order-2 lg:max-h-[calc(100vh-var(--pz-sprint-top)-1rem)] lg:overflow-y-auto">
      {/* The score, the verdict under it, the coverage and Why not Build, each in
          its own container (user, 2026-12-08: "better visual separation"). */}
      <Section id="decide-verdict" title="Score and verdict" icon={Gauge} cards>
          <TrayCard className="gap-3!" data-pz-id="decide.score">
            <Term concept="concept.composite-score"><span className="text-caption text-ink-soft">Score, computed by PointZero from the five pillars</span></Term>
            {score != null ? <ScoreGauge score={score} model={computeCompositeScore(item.stage5.pillars, { evidence: false })} tried={sim?.changed.length ? sim.after.score : null} /> : (
              <EmptyState icon={Gauge} title="No score yet" action={<RerunScorecard s={s} entity="score" />}>
                No pillar has a number, so PointZero has nothing to compute the score from. Run stage 5 again to score the pillars.
              </EmptyState>
            )}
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

          <KnownNow item={item} />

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
                {scoreLow && <Button pzId="decide.why.analyse" variant="secondary" size="sm" icon={ListChecks} onClick={openAnalysis}>Open Analysis</Button>}
              </div>
            )}
          </TrayCard>
        )}
      </Section>
      </aside>

      <div className="flex min-w-0 flex-col gap-5 lg:order-1">
      <PhaseParts phase="decide" title="Decide" description={DESC} parts={partsWith(<>
      {/* Each pillar score shown once (user, 2026-12-08): radar against a benchmark,
          rows with score and evidence, and Try other scores in place of What if. */}
      <Section id="decide-pillars" title="Pillars and evidence" icon={Scale} description="Each pillar once: its shape against the benchmark, then its score and evidence. Open a pillar to review its sources, confirm or reject them, or add your own. Only evidence that is not the model's own counts.">
        <PillarsPanel s={s} rows={rows} now={now} tries={tries} setTries={setTries} RerunScorecard={RerunScorecard} />
      </Section>

      <AllSources item={item} />

      <ResearchPanel s={s} suggestPillars={unbacked} />

      <Section
        id="decide-scorecard"
        title="Scorecard detail"
        icon={ListChecks}
      >
        {/* Always shown (user, 2026-12-06: "don't hide this"). */}
        <div className="flex flex-col gap-4"><Scorecard scorecard={item.stage5} /><ScoreAudit scoreAudit={item.stage5?.scoreAudit} /></div>
      </Section>

      </>)} />
      </div>
    </div>
    </SectionLook.Provider>
  )
}
