// src/pointzero/views/sprint/AnalysePhase.jsx — phase 2: the six-stage run
// (PRD §6.2 run view): progress, elapsed time, Cancel, per-stage retry (FR-4),
// specific messages for empty responses (FR-17), raw output (FR-19), and the
// stage results. A failed stage never hides the others.

import { Generating } from '../../design/components/Generating.jsx'
import { OriginChip, AIContent } from '../../design/components/Origin.jsx'
import { combinedOrigin, originOf } from '../../core/provenance.js'
import { markEdited } from '../../core/provenance.js'
import { useEffect, useState } from 'react'
import { Skeleton } from '../../design/components/Misc.jsx'
import { useParams, useSearchParams } from 'react-router-dom'
import { PhaseTeam } from '../team/TeamBar.jsx'
import { useTeam } from '../team/presence.js'
import {
  Play, RotateCcw, Square, CheckCircle2, Loader2, AlertTriangle, CircleSlash, Circle, CircleDashed,
  ListChecks, Lightbulb, Scale, ScrollText, Swords, X, ArrowRight, Route,
} from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { Section, GeneratedField } from './parts.jsx'
import PainSolutionMap from '../components/PainSolutionMap.jsx'
import FeasibilityTable from '../components/FeasibilityTable.jsx'
import ExecutiveSummary from './ExecutiveSummary.jsx'
import { stageStates, needsWork, nextBestAction } from '../../core/sprintFlow.js'
import { STAGE_EXPECTED, STAGE_ERROR_TEXT } from '../../core/stageMeta.js'
import { discoveryDone, hasOutput, PHASE_LABELS } from '../../core/sprintFlow.js'
import { outputOf } from '../../core/outputs.js'
import { isClientProject } from '../../core/clientDiscovery.js'
import { openEditPath } from '../path/editPath.js'

/** Problem definition's name: "Problem definition" in a client project. */
// Where the discovery answers are: Problem definition for a client, Research for an idea (user, 2026-12-08).
const defineName = (item) => (isClientProject(item) ? 'Problem definition' : PHASE_LABELS.research)
const answersPhase = (item) => (isClientProject(item) ? 'define' : 'research')

const STATE = {
  done: { icon: CheckCircle2, word: 'Done', cls: 'text-build' },
  running: { icon: Loader2, word: 'Running', cls: 'text-primary animate-spin' },
  failed: { icon: AlertTriangle, word: 'Failed', cls: 'text-drop-accent' },
  empty: { icon: CircleSlash, word: 'Empty response', cls: 'text-drop-accent' },
  'not-started': { icon: Circle, word: 'Not started', cls: 'text-ink' },
  skipped: { icon: CircleDashed, word: 'Not in your path', cls: 'text-ink' },
}


/** Which results tab shows each stage's output (the scorecard, stage 5, is read in Decide). */
// The framing (stage 1) is read in Problem definition (user, 2026-12-03), the scorecard (stage 5) in Decide.
const STAGE_TAB = { stage2: 'ideation', stage3: 'ideation', stage4: 'feasibility', stage6: 'report' }

/**
 * Run analysis (or Cancel) and the live progress sit above the results; the
 * six stages and how each went open in a dialog from the Stages button
 * (user, 2026-12-02), so the results get the full width. Each stage name in
 * the dialog opens its result; the stages shown in the open tab are marked.
 */
function RunBar({ s, tab, onView, next, part = 'all' }) {
  const { item } = s
  const [open, setOpen] = useState(false)
  const isRunning = s.running || item.status === 'running'
  const stages = stageStates(item, { running: isRunning })
  const ready = discoveryDone(item) || hasOutput(item)
  const lastLog = s.progress || (Array.isArray(item.runLogs) ? item.runLogs.at(-1) : '')
  const inPath = stages.filter((st) => st.state !== 'skipped')
  const done = inPath.filter((st) => st.state === 'done').length
  const failed = stages.filter((st) => st.state === 'failed' || st.state === 'empty').length
  // Path steps that are not analysis stages, so the counts add up (usability test, 2026-12-03: the path said 7, the analysis 6).
  const elsewhere = (Array.isArray(item.desiredOutputs) ? item.desiredOutputs : [])
    .map((o) => outputOf(typeof o === 'string' ? o : o?.key)).filter((o) => o && o.makes.kind !== 'stage').map((o) => o.name)

  // part 'status': only the progress and errors, under the title row.
  if (part === 'status') {
    if (ready && !isRunning && !(item.status === 'failed' && item.error)) return null
    return (
      <div className="flex flex-col gap-4">
        {/* Never a dead end (user, 2026-12-08): the step that unlocks the run is one click away. */}
        {!ready && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-body text-ink">Answer the discovery questions in {defineName(item)} first; the analysis reads them.</p>
            <Button pzId="analyse.status.define" variant="primary" size="inner" iconRight={ArrowRight} to={`/sprints/${item.id}?phase=${answersPhase(item)}`}>Go to {defineName(item)}</Button>
          </div>
        )}
        {isRunning && <Generating label={lastLog || 'Starting…'} follow={lastLog} since={s.runStartedAt} lines={0} className="p-3" />}
        {!isRunning && item.status === 'failed' && item.error && (
          <p role="alert" className="rounded-xs border border-drop-accent bg-drop-tint px-3 py-2 text-body text-ink">{item.error}</p>
        )}
      </div>
    )
  }
  const retry = next === 'retry-failed' && !isRunning ? nextBestAction(item) : null
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {retry && (
          <>
            <span id="analyse-retry-reason" className="text-caption font-normal text-ink-soft">{retry.reason}</span>
            <Button pzId="analyse.run.retry" variant="primary" size="inner" icon={RotateCcw} aria-describedby="analyse-retry-reason"
              onClick={() => s.run({ only: stageStates(item).filter(needsWork).map((x) => x.key) })} disabled={!ready || !!s.generating}>
              {retry.label}
            </Button>
          </>
        )}
        {!isRunning && ready && !inPath.length && (
          <>
            <span id="analyse-run-reason" className="text-caption font-normal text-ink-soft">No analysis stage is on your path.</span>
            <Button pzId="analyse.run.edit-path" variant="secondary" size="inner" icon={Route} onClick={openEditPath}>Edit path</Button>
          </>
        )}
        {isRunning ? (
          <Button pzId="analyse.run.cancel" variant="destructive" size="inner" icon={Square} onClick={s.cancelRun} title={s.running ? 'Stop the analysis' : 'The run stopped when the page reloaded; release it so you can run it again'}>Cancel</Button>
        ) : (
          <Button pzId="analyse.run.start" variant="agent" size="inner" icon={hasOutput(item) ? RotateCcw : Play} onClick={() => s.run()} disabled={!ready || !!s.generating || !inPath.length}
            aria-describedby={ready && !inPath.length ? 'analyse-run-reason' : undefined}>
            {!hasOutput(item) ? 'Run analysis' : inPath.length === stages.length ? 'Re-run all stages' : `Re-run your path's ${inPath.length} ${inPath.length === 1 ? 'stage' : 'stages'}`}
          </Button>
        )}
        <Button pzId="analyse.stages.open" variant="secondary" size="inner" icon={ListChecks} aria-haspopup="dialog" onClick={() => setOpen(true)} title="The analysis stages and how each went">
          Stages: {done} of {inPath.length} done{failed ? `, ${failed} failed` : ''}
        </Button>
      </div>

      <Dialog open={open} onClose={() => setOpen(false)} pzId="analyse.stages.dialog" width="max-w-[560px]" title="Analysis stages"
        description={`PointZero runs ${inPath.length === stages.length ? 'six stages' : `the ${inPath.length} ${inPath.length === 1 ? 'stage' : 'stages'} your path needs`}, in order.${elsewhere.length ? ` Your path's other ${elsewhere.length === 1 ? 'step' : `${elsewhere.length} steps`} (${elsewhere.join(', ')}) ${elsewhere.length === 1 ? 'is' : 'are'} made outside the analysis.` : ''} Select a stage's name to read what it produced.`}
        close={<Button pzId="analyse.stages.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={() => setOpen(false)} />}>
        <div className="flex flex-col gap-1.5">
          <p className="flex items-baseline justify-between gap-2 text-caption font-normal text-ink-soft">
            <span>{isRunning ? 'Running now.' : ready ? 'Re-run one stage, or retry one that failed.' : `Answer the discovery questions in ${defineName(item)} first.`}</span>
            <span className="font-data">{done}/{inPath.length} done</span>
          </p>
          {!isRunning && !ready && (
            <Button pzId="analyse.stages.define" variant="secondary" size="sm" iconRight={ArrowRight} className="self-start" to={`/sprints/${item.id}?phase=${answersPhase(item)}`}>Go to {defineName(item)}</Button>
          )}
          <div className="h-1.5 overflow-hidden rounded-xs bg-line" aria-hidden="true">
            <div className="h-full bg-primary transition-[width] duration-500 ease-out-soft" style={{ width: `${(done / Math.max(1, inPath.length)) * 100}%` }} />
          </div>
        </div>
        <ol className="-mx-6 flex flex-col">
          {stages.map((st) => {
            const m = STATE[st.state]
            const Icon = m.icon
            const retryable = !isRunning && ready && st.state !== 'done' && st.state !== 'running' && st.state !== 'skipped'
            const raw = item.stageRaw?.[st.key]
            const ctx = item.contextWarnings?.[st.key]
            const target = STAGE_TAB[st.key]
            const shown = !!target && target === tab
            const num = <span className="font-data text-caption font-normal">{String(st.n).padStart(2, '0')}</span>
            return (
              <li key={st.key} className={`flex flex-col gap-1.5 px-6 py-3 transition-colors duration-200 ${shown ? 'bg-primary-tint' : ''}`} data-pz-entity="stage" data-pz-entity-id={st.key} aria-current={shown ? 'true' : undefined}>
                <div className="flex items-start gap-2">
                  <Icon size={16} strokeWidth={1.5} className={`mt-0.5 flex-shrink-0 ${m.cls}`} aria-hidden="true" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    {target ? (
                      <button type="button" data-pz-id="analyse.run.view" data-pz-entity-id={st.key} onClick={() => { onView(target); setOpen(false) }}
                        className="text-left text-body font-medium text-ink underline-offset-2 hover:text-primary hover:underline">
                        {num} {st.label}
                      </button>
                    ) : (
                      <span className="text-body font-medium text-ink">{num} {st.label}</span>
                    )}
                    <span className="text-caption font-normal text-ink-soft">{m.word}{st.state === 'skipped' || target ? '' : st.key === 'stage1' ? ` · read it in ${defineName(item)}` : ' · read it in Decide'}</span>
                  </div>
                  {st.state === 'skipped' && (
                    <Button pzId="analyse.stages.edit-path" data-pz-entity-id={st.key} variant="tertiary" size="sm" icon={Route} aria-label={`Edit path to add ${st.label}`}
                      onClick={() => { setOpen(false); openEditPath() }}>Edit path</Button>
                  )}
                  {(st.state === 'done' && !isRunning) && (
                    <Button pzId="analyse.run.retry-stage" data-pz-entity-id={st.key} variant="tertiary" size="icon" icon={RotateCcw} aria-label={`Re-run ${st.label}`} title="Re-run this stage" onClick={() => s.run({ only: [st.key] })} disabled={!!s.generating} />
                  )}
                </div>
                {(st.state === 'failed' || st.state === 'empty') && (
                  <p className="pl-6 text-caption font-normal text-ink-soft">{STAGE_ERROR_TEXT[st.error] ?? STAGE_ERROR_TEXT.missing} Expected: {STAGE_EXPECTED[st.key]}</p>
                )}
                {retryable && (
                  <Button pzId="analyse.run.retry-stage" data-pz-entity-id={st.key} variant="secondary" size="sm" icon={RotateCcw} onClick={() => s.run({ only: [st.key] })} disabled={!!s.generating} className="ml-6 self-start">
                    Retry this stage
                  </Button>
                )}
                {ctx && (
                  <p className="flex items-start gap-1.5 pl-6 text-caption font-normal text-ink-soft">
                    <AlertTriangle size={14} strokeWidth={1.5} className="mt-px flex-shrink-0 text-park-accent" aria-hidden="true" />
                    The prompt for this stage used about {ctx.estimatedTokens} of the model&apos;s {ctx.numCtx} tokens, leaving little room for the answer; it may have been cut short. A shorter problem statement or discovery leaves more room.
                  </p>
                )}
                {ctx && (
                  <Button pzId="analyse.stages.shorten" data-pz-entity-id={st.key} variant="tertiary" size="sm" iconRight={ArrowRight} className="ml-6 self-start" to={`/sprints/${item.id}?phase=${isClientProject(item) ? 'define' : 'frame'}`}>Shorten the problem</Button>
                )}
                {raw && (
                  <details className="pl-6 text-caption">
                    <summary data-pz-id="analyse.run.raw" data-pz-entity-id={st.key} className="cursor-pointer text-primary">Show the model&apos;s raw output</summary>
                    <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-sm bg-subtle p-2 font-data text-caption font-normal text-ink-soft">{raw}</pre>
                  </details>
                )}
              </li>
            )
          })}
        </ol>
      </Dialog>
    </div>
  )
}

/** A stage's slot: its content, or why it is empty and a retry. */
/**
 * A stage that failed says so above whatever it left behind (UX review F1,
 * 2026-12-07): a failed run used to show its half-read output as if it were a
 * result. Retry runs that one stage; when the prompt overflowed the model,
 * Shorten the problem goes to Problem definition.
 */
function StageFailure({ s, st }) {
  const { item } = s
  const isRunning = s.running || item.status === 'running'
  const ctx = item.contextWarnings?.[st.key] ?? Object.values(item.contextWarnings ?? {}).find(Boolean)
  return (
    <div role="alert" data-pz-id="analyse.stage.failed" data-pz-entity-id={st.key} className="flex flex-col gap-3 rounded-md border border-drop-accent bg-drop-tint p-4">
      <p className="flex items-start gap-2 text-body font-semibold text-heading">
        <AlertTriangle size={18} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-drop-accent" aria-hidden="true" />
        {st.label} did not finish on the last run.
      </p>
      <p className="text-body text-ink">
        {STAGE_ERROR_TEXT[st.error] ?? STAGE_ERROR_TEXT.missing}
        {ctx ? ` The prompt was about ${ctx.estimatedTokens} tokens and the model reads ${ctx.numCtx}, so a shorter problem statement is the likeliest fix.` : ''}
        {' '}Anything shown below is from an earlier or incomplete run; check it before you rely on it.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button pzId="analyse.stage.failed.retry" data-pz-entity-id={st.key} variant="secondary" size="sm" icon={RotateCcw}
          onClick={() => s.run({ only: [st.key] })} disabled={isRunning || !!s.generating}>Retry this stage</Button>
        {ctx && <Button pzId="analyse.stage.failed.shorten" variant="tertiary" size="sm" to={`/sprints/${item.id}?phase=${isClientProject(item) ? 'define' : 'frame'}`}>Shorten the problem</Button>}
      </div>
    </div>
  )
}

function StageSlot({ s, keys, children }) {
  const { item } = s
  const has = keys.some((k) => item[k] != null)
  const isRunning = s.running || item.status === 'running'
  const states = stageStates(item, { running: isRunning })
  const broken = states.find((x) => keys.includes(x.key) && (x.state === 'failed' || x.state === 'empty'))
  if (has) {
    const origin = combinedOrigin(item, keys)
    // The pill sits inside the panels it labels (user, 2026-12-06), so StageSlot
    // passes it down instead of drawing it above them.
    const body = <AIContent origin={origin}>{typeof children === 'function' ? children(<OriginChip origin={origin} />) : (<div className="flex flex-col gap-2"><OriginChip origin={origin} />{children}</div>)}</AIContent>
    return broken ? <div className="flex flex-col gap-4"><StageFailure s={s} st={broken} />{body}</div> : body
  }
  const st = states.find((x) => x.key === keys.at(-1))
  // Never a dead end (user, 2026-12-08): the empty slot runs, retries or adds its stage.
  // Before any run, Run analysis (or, before Problem definition has an answer, Go to Problem definition) sits
  // right above, so it is not offered twice (PZ-UX-011).
  const todo = hasOutput(item) ? states.filter((x) => keys.includes(x.key) && needsWork(x)).map((x) => x.key) : []
  const fresh = st.state === 'not-started'
  return (
    <div className="flex flex-col items-start gap-2 rounded-md border border-dashed border-ink-muted p-4">
      <p className="text-body text-ink">
        {isRunning ? 'This stage is being generated…' : fresh ? 'Not generated yet.' : st.state === 'skipped' ? 'Not in your path.' : (STAGE_ERROR_TEXT[st.error] ?? STAGE_ERROR_TEXT.missing)}
      </p>
      <p className="text-caption font-normal text-ink-soft">Expected: {STAGE_EXPECTED[keys.at(-1)]}</p>
      {!isRunning && st.state === 'skipped' && (
        <Button pzId="analyse.slot.edit-path" data-pz-entity-id={st.key} variant="secondary" size="sm" icon={Route} onClick={openEditPath}>Edit path</Button>
      )}
      {!isRunning && st.state !== 'skipped' && todo.length > 0 && (
        <Button pzId="analyse.slot.run" data-pz-entity-id={st.key} variant="agent" size="sm" icon={fresh ? Play : RotateCcw} disabled={!!s.generating}
          onClick={() => s.run({ only: todo })}>
          {`${fresh ? 'Run' : 'Retry'} ${todo.length === 1 ? 'this stage' : 'these stages'}`}
        </Button>
      )}
    </div>
  )
}

const TABS = [
  { id: 'ideation', label: 'Pain points & solutions', icon: Lightbulb },
  { id: 'feasibility', label: 'Feasibility', icon: Scale },
  { id: 'report', label: 'Report', icon: ScrollText },
  { id: 'competitors', label: 'Competitors', icon: Swords },
]

/** The page's shape while it loads: title, actions, switcher and the two panels. */
function AnalyseSkeleton() {
  return (
    <div className="flex min-w-0 flex-col gap-4" aria-busy="true" aria-label="Loading the analysis">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2"><Skeleton className="h-8 w-64" /><Skeleton className="h-5 w-[28rem] max-w-full" /></div>
        <div className="flex gap-2"><Skeleton className="h-10 w-44" /><Skeleton className="h-10 w-56" /></div>
      </div>
      <Skeleton className="mx-auto h-12 w-[36rem] max-w-full" />
      <div className="flex flex-col gap-5 md:flex-row">
        <div className="grid w-full grid-cols-2 gap-3 rounded-xs bg-page p-5 shadow-card md:w-[40%]">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-36" />)}
        </div>
        <div className="flex w-full flex-col gap-3 rounded-xs bg-page p-5 shadow-card md:w-[60%]">
          {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-40" />)}
        </div>
      </div>
    </div>
  )
}

export default function AnalysePhase({ s, next }) {
  const { id: projectId } = useParams()
  const [team] = useTeam(projectId)
  const { item } = s
  // ?tab= opens a result directly (Problem definition's "no competitive research" note links to Competitors).
  const [params] = useSearchParams()
  const [tab, setTab] = useState(() => (TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'ideation'))
  // A short skeleton while the page settles; none in tests or with reduced motion.
  const [settled, setSettled] = useState(() => import.meta.env.MODE === 'test' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    if (settled) return
    const t = setTimeout(() => setSettled(true), 380)
    return () => clearTimeout(t)
  }, [settled])

  async function addTo(key, entry) {
    const base = s.latest.current
    await s.save({ ...markEdited(base, key), [key]: [...(Array.isArray(base[key]) ? base[key] : []), entry], updatedAt: new Date().toISOString() })
  }
  // An edited pain point or solution replaces the one with its id (user, 2026-12-03).
  async function replaceIn(key, entry) {
    const base = s.latest.current
    const list = Array.isArray(base[key]) ? base[key] : []
    await s.save({ ...markEdited(base, key), [key]: list.map((x) => (x?.id === entry.id ? entry : x)), updatedAt: new Date().toISOString() })
  }

  if (!settled) return <AnalyseSkeleton />
  const rise = (i) => ({ className: 'pz-cascade', style: { animationDelay: `${i * 70}ms` } })
  return (
    // One column: Run analysis and the progress above the results; the stages open in a dialog.
    <div className="flex min-w-0 flex-col gap-4">
      <div className={`flex flex-wrap items-start justify-between gap-4 ${rise(0).className}`} style={rise(0).style}>
        <div className="flex flex-col gap-1">
          <h2 className="text-h2 text-heading">Analysis results</h2>
          <p className="max-w-[120ch] text-body text-ink">What PointZero found. Choose a result to read; Stages shows how each stage went.</p>
        </div>
        <RunBar s={s} tab={tab} onView={setTab} next={next} part="buttons" />
      </div>
      <RunBar s={s} tab={tab} onView={setTab} next={next} part="status" />

      <div className="flex min-w-0 flex-col gap-4">
        <div role="tablist" aria-label="Analysis results" className={`sticky top-[calc(var(--pz-sprint-top,8rem)-0.5rem)] z-[15] mx-auto flex max-w-full flex-wrap gap-1 rounded-xs bg-bar p-1 shadow-raised ${rise(1).className}`} style={rise(1).style}>
          {TABS.map((t) => {
            const Icon = t.icon
            const on = tab === t.id
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={on}
                data-pz-id="analyse.results.tab"
                data-pz-entity-id={t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex h-10 min-w-[9.5rem] items-center justify-center gap-1.5 rounded-xs px-7 text-body transition-[background-color,color] duration-200 ease-out-soft ${on ? 'bg-title font-semibold text-page' : 'text-page hover:bg-page/10'}`}
              >
                <Icon size={16} strokeWidth={1.5} aria-hidden="true" />{t.label}
                <PhaseTeam members={team} phase="analyse" tab={t.id} firstTab={TABS[0].id} />
              </button>
            )
          })}
        </div>

        <div role="tabpanel" className={rise(2).className} style={rise(2).style} data-pz-review-target={{ ideation: 'stage2', feasibility: 'stage4', report: 'stage6' }[tab]}>
          {tab === 'ideation' && (
            <StageSlot s={s} keys={['stage2', 'stage3']}>
              {(chip) => (
                <>
                  {/* No section box: the two panels are the boxes (user, 2026-12-05, mockup). */}
                  <h3 className="sr-only">Pain points and solutions</h3>
                  <PainSolutionMap stage2={item.stage2} stage3={item.stage3} onAddPain={(p) => addTo('stage2', p)} onAddSolution={(x) => addTo('stage3', x)}
                    onEditPain={(p) => replaceIn('stage2', p)} onEditSolution={(x) => replaceIn('stage3', x)} badge={chip} />
                </>
              )}
            </StageSlot>
          )}
          {tab === 'feasibility' && (
            <StageSlot s={s} keys={['stage4']}>
              {/* On a white panel, like the pain points and solutions (user, 2026-12-05). */}
              <div className="rounded-xs bg-page p-6 shadow-card">
                <Section title="Feasibility" icon={Scale}>
                  <FeasibilityTable factors={item.stage4} item={item} onChange={(f) => s.editField('stage4', f)}
                    onRetry={() => s.run({ only: ['stage4'] })} retryDisabled={s.running || !!s.generating} />
                </Section>
              </div>
            </StageSlot>
          )}
          {tab === 'report' && (
            <StageSlot s={s} keys={['stage6']}>
              {/* Its own panels, Executive summary and Supporting detail (user, 2026-12-06 mockup). */}
              <ExecutiveSummary item={item} onRerun={() => s.run({ only: ['stage6'] })} rerunDisabled={s.running || !!s.generating} />
            </StageSlot>
          )}
          {tab === 'competitors' && (
            <GeneratedField
              pzId="analyse.competitors.generate"
              origin={originOf(item, 'competitiveResearch')}
              title="Competitive research"
              icon={Swords}
              description="Searches the web through your search service, then maps who else solves this, with [n] citations. Anything from the model's memory is labelled unverified. These are notes, not confirmed evidence; confirm sources in Decide."
              value={item.competitiveResearch ?? ''}
              onChange={(v) => s.editField('competitiveResearch', v)}
              onGenerate={s.generateCompetitors}
              onStop={s.stopGenerating}
              generating={s.generating === 'competitiveResearch'}
              busyText={item.competitiveResearch ? 'Writing…' : 'Searching, then loading the model…'}
              generateLabel="Research competitors"
              placeholder="Research competitors, or paste your own notes."
              disabled={!!s.generating && s.generating !== 'competitiveResearch'}
              rows={14}
              // Once Agent .0 has written it, only the formatted result shows (user, 2026-12-07); Edit opens the text box.
              formatted
              previewColumns   // two columns (user, 2026-12-07)
            />
          )}
        </div>
      </div>
    </div>
  )
}
