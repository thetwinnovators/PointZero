// src/pointzero/views/sprint/AnalysePhase.jsx — the six-stage analysis.
//
// The analysis is no longer a tab (user, 2026-12-08: the navigation follows the
// discovery and ideation process). Running it, its progress, Cancel and the
// per-stage retry (FR-4) are in the header's Analysis menu; each stage's result
// is shown in the tab of its step (core/navigation.js): the pain points in
// Problem definition, the concepts in Ideate, feasibility in Decide, the report
// in Build. A failed stage never hides the others, and says so where its result
// would be (FR-17, FR-19).

import { StepNumber } from '../../design/components/StepNumber.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { OriginChip, AIContent } from '../../design/components/Origin.jsx'
import { combinedOrigin, originOf, markEdited } from '../../core/provenance.js'
import { useEffect, useState } from 'react'
import {
  Play, RotateCcw, Square, CheckCircle2, Loader2, AlertTriangle, CircleSlash, Circle, CircleDashed,
  ListChecks, Scale, Swords, X, ArrowRight, Route,
} from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { PointIcon } from '../../design/components/Logo.jsx'
import { markMine } from '../../core/keepMine.js'
import { EmptyState } from '../../design/components/Misc.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { Section, GeneratedField } from './parts.jsx'
import PainSolutionMap from '../components/PainSolutionMap.jsx'
import FeasibilityTable from '../components/FeasibilityTable.jsx'
import ExecutiveSummary from './ExecutiveSummary.jsx'
import { stageStates, needsWork, nextBestAction, discoveryDone, hasOutput } from '../../core/sprintFlow.js'
import { STAGE_EXPECTED, STAGE_ERROR_TEXT } from '../../core/stageMeta.js'
import { outputOf } from '../../core/outputs.js'
import { isClientProject } from '../../core/clientDiscovery.js'
import { STAGE_HOME, PARTS } from '../../core/navigation.js'
import { openEditPath } from '../path/editPath.js'
import { OPEN_ANALYSIS_EVENT, openAnalysis } from './reveal.js'
import { useRequirementDocs } from '../components/useRequirementDocs.js'

// Where the discovery answers are: Problem definition for a client (its problem is enough), Research for an idea.
const answersName = (item) => (isClientProject(item) ? 'Define' : 'Research')
const answersPhase = (item) => (isClientProject(item) ? 'frame' : 'research')
const partLabel = (phase, part) => PARTS[phase]?.find((p) => p.id === part)?.label ?? null

const STATE = {
  done: { icon: CheckCircle2, word: 'Done', cls: 'text-build' },
  running: { icon: Loader2, word: 'Running', cls: 'text-primary animate-spin' },
  failed: { icon: AlertTriangle, word: 'Failed', cls: 'text-drop-accent' },
  empty: { icon: CircleSlash, word: 'Empty response', cls: 'text-drop-accent' },
  'not-started': { icon: Circle, word: 'Not started', cls: 'text-ink' },
  skipped: { icon: CircleDashed, word: 'Not in your path', cls: 'text-ink' },
}

/**
 * The header's Analysis menu: how far the analysis is, and a dialog with Run
 * (or Cancel), the progress and each stage, which opens where its result is
 * shown. `phases` are the project's tabs ({ id, label }); `goTo(phase, part)`.
 */
export default function AnalysisMenu({ s, phases, goTo }) {
  const { item } = s
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const show = () => setOpen(true)
    window.addEventListener(OPEN_ANALYSIS_EVENT, show)
    return () => window.removeEventListener(OPEN_ANALYSIS_EVENT, show)
  }, [])
  const isRunning = s.running || item.status === 'running'
  const stages = stageStates(item, { running: isRunning })
  const ready = discoveryDone(item) || hasOutput(item)
  const lastLog = s.progress || (Array.isArray(item.runLogs) ? item.runLogs.at(-1) : '')
  const inPath = stages.filter((st) => st.state !== 'skipped')
  const done = inPath.filter((st) => st.state === 'done').length
  const failed = stages.filter((st) => st.state === 'failed' || st.state === 'empty').length
  // A path with no analysis stage and nothing from one has no Analysis menu.
  if (!inPath.length && !hasOutput(item)) return null
  // Path steps that are not analysis stages, so the counts add up (usability test, 2026-12-03).
  const elsewhere = (Array.isArray(item.desiredOutputs) ? item.desiredOutputs : [])
    .map((o) => outputOf(typeof o === 'string' ? o : o?.key)).filter((o) => o && o.makes.kind !== 'stage').map((o) => o.name)
  const tabOf = (id) => phases.find((p) => p.id === id)
  const retry = !isRunning && failed ? nextBestAction(item) : null
  const view = (key) => { const [ph, part] = STAGE_HOME[key]; setOpen(false); goTo(ph, part) }
  const label = isRunning ? 'Analysis: running' : `Analysis: ${done} of ${inPath.length}${failed ? `, ${failed} failed` : ''}`

  return (
    <>
      <Button pzId="analyse.stages.open" variant="secondary" size="sm" icon={isRunning ? Loader2 : ListChecks} aria-haspopup="dialog" onClick={() => setOpen(true)}
        title="The analysis: run it, follow it, and open each stage's result">
        {label}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} pzId="analyse.stages.dialog" width="max-w-[1040px]" title="Analysis"
        description={`PointZero runs ${inPath.length === stages.length ? 'six stages' : `the ${inPath.length} ${inPath.length === 1 ? 'stage' : 'stages'} your path needs`}, in order, each reading the one before. Each result is shown in the tab of its step.${elsewhere.length ? ` Your path's other ${elsewhere.length === 1 ? 'step' : `${elsewhere.length} steps`} (${elsewhere.join(', ')}) ${elsewhere.length === 1 ? 'is' : 'are'} made outside the analysis.` : ''}`}
        close={<Button pzId="analyse.stages.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={() => setOpen(false)} />}
        // Run, retry or cancel is the footer's action (user, 2026-12-10).
        footer={isRunning ? (
          <Button pzId="analyse.run.cancel" variant="destructive" size="sm" icon={Square} onClick={s.cancelRun} title={s.running ? 'Stop the analysis' : 'The run stopped when the page reloaded; release it so you can run it again'}>Cancel</Button>
        ) : retry?.id === 'retry-failed' ? (
          <Button pzId="analyse.run.retry" variant="agent" size="sm" icon={RotateCcw} disabled={!ready || !!s.generating}
            onClick={() => s.run({ only: stageStates(item).filter(needsWork).map((x) => x.key) })}>{retry.label}</Button>
        ) : (
          <Button pzId="analyse.run.start" variant="agent" size="sm" icon={hasOutput(item) ? RotateCcw : Play} onClick={() => s.run()} disabled={!ready || !!s.generating || !inPath.length}>
            {!hasOutput(item) ? 'Run analysis' : inPath.length === stages.length ? 'Re-run all stages' : `Re-run your path's ${inPath.length} ${inPath.length === 1 ? 'stage' : 'stages'}`}
          </Button>
        )}>
        <div className="flex flex-col gap-3">
          {!ready && (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-body text-ink">Answer the discovery questions in {answersName(item)} first; the analysis reads them.</p>
              <Button pzId="analyse.stages.define" variant="secondary" size="sm" iconRight={ArrowRight}
                onClick={() => { setOpen(false); goTo(answersPhase(item), isClientProject(item) ? null : 'interview') }}>Go to {answersName(item)}</Button>
            </div>
          )}
          {isRunning && <Generating label={lastLog || 'Starting…'} follow={lastLog} since={s.runStartedAt} lines={0} className="p-3" />}
          {!isRunning && item.status === 'failed' && item.error && (
            <p role="alert" className="rounded-xs border border-drop-accent bg-drop-tint px-3 py-2 text-body text-ink">{item.error}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span className="ml-auto font-data text-caption font-normal text-ink-soft">{done}/{inPath.length} done</span>
          </div>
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
            const [ph, part] = STAGE_HOME[st.key]
            const tab = tabOf(ph)
            const where = tab ? [tab.label, partLabel(ph, part)].filter(Boolean).join(', ') : null
            const num = <StepNumber n={st.n} size="md" className="mr-1" />
            return (
              <li key={st.key} className="flex flex-col gap-1.5 border-t border-line px-6 py-3 first:border-t-0" data-pz-entity="stage" data-pz-entity-id={st.key}>
                <div className="flex items-start gap-2">
                  <Icon size={16} strokeWidth={1.5} className={`mt-0.5 flex-shrink-0 ${m.cls}`} aria-hidden="true" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    {tab && st.state !== 'skipped' ? (
                      <button type="button" data-pz-id="analyse.run.view" data-pz-entity-id={st.key} onClick={() => view(st.key)}
                        className="text-left text-body font-medium text-ink underline-offset-2 hover:text-primary hover:underline">
                        {num} {st.label}
                      </button>
                    ) : (
                      <span className="text-body font-medium text-ink">{num} {st.label}</span>
                    )}
                    <span className="text-caption font-normal text-ink-soft">{m.word}{st.state !== 'skipped' && where ? `. Shown in ${where}` : ''}</span>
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
                  <Button pzId="analyse.stages.shorten" data-pz-entity-id={st.key} variant="tertiary" size="sm" iconRight={ArrowRight} className="ml-6 self-start"
                    onClick={() => { setOpen(false); goTo(isClientProject(item) ? 'define' : 'frame') }}>Shorten the problem</Button>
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
    </>
  )
}

/**
 * A stage that failed says so above whatever it left behind (UX review F1,
 * 2026-12-07). Retry runs that one stage; when the prompt overflowed the
 * model, Shorten the problem goes to where the statement is written.
 */
function StageFailure({ s, st }) {
  const { item } = s
  const isRunning = s.running || item.status === 'running'
  const orphan = item.status === 'running' && !s.running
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
      {/* Never a disabled button without a reason or a way out (user, 2026-12-09: "button doesnt work"). */}
      {orphan && (
        <p className="text-body text-ink">
          Retry waits while the project is marked as running. No run is going in this tab: it was interrupted, or it is running in another tab. Stop that run to retry here.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button pzId="analyse.stage.failed.retry" data-pz-entity-id={st.key} variant="secondary" size="sm" icon={RotateCcw}
          onClick={() => s.run({ only: [st.key] })} disabled={isRunning || !!s.generating}
          title={s.running ? 'The analysis is running; wait for it to finish.' : s.generating ? 'Wait for the draft being written to finish.' : orphan ? 'Stop the run first.' : undefined}>Retry this stage</Button>
        {orphan && <Button pzId="analyse.stage.failed.release" variant="secondary" size="sm" icon={Square} onClick={s.cancelRun}>Stop that run</Button>}
        {s.generating && !isRunning && <span className="text-caption font-normal text-ink-soft">Waiting for the draft being written to finish.</span>}
        {ctx && <Button pzId="analyse.stage.failed.shorten" variant="tertiary" size="sm" to={`/sprints/${item.id}?phase=${isClientProject(item) ? 'define' : 'frame'}`}>Shorten the problem</Button>}
      </div>
    </div>
  )
}

/** A stage's slot: its content, or why it is empty and the step that fills it (never a dead end, user 2026-12-08). */
function StageSlot({ s, keys, children }) {
  const { item } = s
  const has = keys.some((k) => item[k] != null)
  const isRunning = s.running || item.status === 'running'
  const states = stageStates(item, { running: isRunning })
  const broken = states.find((x) => keys.includes(x.key) && (x.state === 'failed' || x.state === 'empty'))
  if (has) {
    const origin = combinedOrigin(item, keys)
    // The pill sits inside the panels it labels (user, 2026-12-06).
    const body = <AIContent origin={origin}>{typeof children === 'function' ? children(<OriginChip origin={origin} />) : (<div className="flex flex-col gap-2"><OriginChip origin={origin} />{children}</div>)}</AIContent>
    return broken ? <div className="flex flex-col gap-4"><StageFailure s={s} st={broken} />{body}</div> : body
  }
  const st = states.find((x) => x.key === keys.at(-1))
  const todo = hasOutput(item) ? states.filter((x) => keys.includes(x.key) && needsWork(x)).map((x) => x.key) : []
  const fresh = st.state === 'not-started'
  // While it runs there is nothing to do but wait: the library's animated
  // progress, not an empty state (user, 2026-12-09: "show a animated progress").
  if (isRunning) {
    return <Generating label={`Generating: ${STAGE_EXPECTED[keys.at(-1)]}`} lines={3} />
  }
  const skipped = st.state === 'skipped'
  const run = !skipped && todo.length > 0
  return (
    <EmptyState icon={skipped ? Route : CircleDashed} title={fresh ? 'Not generated yet' : skipped ? 'Not in your path' : 'Nothing to show for this stage'}
      action={(
        <div className="flex flex-wrap gap-2">
          {skipped && (
            <Button pzId="analyse.slot.edit-path" data-pz-entity-id={st.key} variant="secondary" size="sm" icon={Route} onClick={openEditPath}>Edit path</Button>
          )}
          {run && (
            <Button pzId="analyse.slot.run" data-pz-entity-id={st.key} variant="agent" size="sm" icon={fresh ? Play : RotateCcw} disabled={!!s.generating}
              onClick={() => s.run({ only: todo })}>
              {`${fresh ? 'Run' : 'Retry'} ${todo.length === 1 ? 'this stage' : 'these stages'}`}
            </Button>
          )}
          {/* Before the first run, the analysis runs as a whole: its menu says what it needs. With nothing to retry here, it is the way on. */}
          {!skipped && (!hasOutput(item) || !run) && (
            <Button pzId="analyse.slot.open" data-pz-entity-id={st.key} variant="secondary" size="sm" icon={ListChecks} onClick={openAnalysis}>Open Analysis</Button>
          )}
        </div>
      )}>
      {fresh ? 'The analysis writes it.' : skipped ? 'This stage is not on your path, so the analysis does not write it.' : (STAGE_ERROR_TEXT[st.error] ?? STAGE_ERROR_TEXT.missing)}
      {` Expected: ${STAGE_EXPECTED[keys.at(-1)]}`}
    </EmptyState>
  )
}

/** Adding to or editing a stage's list (user, 2026-12-03: the AI's pain points and solutions can be changed). */
function useStageEdits(s) {
  async function addTo(key, entry) {
    const base = s.latest.current
    // Each item you add or edit is marked yours, so a regenerate keeps it (keepMine.js).
    await s.save({ ...markEdited(base, key), [key]: [...(Array.isArray(base[key]) ? base[key] : []), markMine(entry)], updatedAt: new Date().toISOString() })
  }
  async function replaceIn(key, entry) {
    const base = s.latest.current
    const list = Array.isArray(base[key]) ? base[key] : []
    await s.save({ ...markEdited(base, key), [key]: list.map((x) => (x?.id === entry.id ? markMine(entry, x) : x)), updatedAt: new Date().toISOString() })
  }
  return { addTo, replaceIn }
}

/** The pain point map (stage 2), in Problem definition. */
export function StagePains({ s }) {
  const { item } = s
  const { addTo, replaceIn } = useStageEdits(s)
  const reqDocs = useRequirementDocs(item.id)
  return (
    <div data-pz-review-target="stage2">
      <StageSlot s={s} keys={['stage2']}>
        {(chip) => (
          <>
            <h3 className="sr-only">Pain point map</h3>
            <PainSolutionMap show="pains" stage2={item.stage2} stage3={item.stage3} onAddPain={(p) => addTo('stage2', p)} onEditPain={(p) => replaceIn('stage2', p)} badge={chip} item={item} reqDocs={reqDocs} />
          </>
        )}
      </StageSlot>
    </div>
  )
}

/** The solution concepts (stage 3), in Ideate: each names the pains it answers. */
export function StageSolutions({ s }) {
  const { item } = s
  const { addTo, replaceIn } = useStageEdits(s)
  const reqDocs = useRequirementDocs(item.id)
  // Regenerate (user, 2026-12-10: "I don't see a regenerate solutions button
  // here"): on the page's .0 button. .0's concepts are replaced; any you
  // added or edited are kept (core/keepMine.js).
  const has = Array.isArray(item.stage3) && item.stage3.length > 0
  const noPains = !(Array.isArray(item.stage2) && item.stage2.length)
  return (
    <div data-pz-review-target="stage3">
      <Button pzId="ideate.concepts.regenerate" variant="agent" icon={PointIcon}
        disabled={s.running || !!s.generating || noPains}
        title={noPains ? 'Add or draft the pain points first: concepts answer them.' : "Replaces .0's concepts. Anything you added or edited is kept as it is."}
        onClick={() => s.run({ only: ['stage3'], keepMine: true })}>
        {has ? 'Regenerate solution concepts' : 'Draft solution concepts'}
      </Button>
      <StageSlot s={s} keys={['stage3']}>
        {(chip) => (
          <>
            <h3 className="sr-only">Solution concepts</h3>
            {/* The pain points each concept answers, beside it with their arrows, as before (user, 2026-12-09); pains are edited in Problem definition. */}
            <PainSolutionMap show="both" stage2={item.stage2} stage3={item.stage3} onAddSolution={(x) => addTo('stage3', x)} onEditSolution={(x) => replaceIn('stage3', x)} badge={chip} item={item} reqDocs={reqDocs} />
          </>
        )}
      </StageSlot>
    </div>
  )
}

/** The feasibility matrix (stage 4), in Decide. */
export function StageFeasibility({ s }) {
  const { item } = s
  return (
    <div data-pz-review-target="stage4">
      <StageSlot s={s} keys={['stage4']}>
        <Section title="Priority matrix" icon={Scale}>
          <FeasibilityTable factors={item.stage4} item={item} onChange={(f) => s.editField('stage4', f)}
            onRetry={() => s.run({ only: ['stage4'] })} retryDisabled={s.running || !!s.generating} />
        </Section>
      </StageSlot>
    </div>
  )
}

/** The project report (stage 6), in Build. */
export function StageReport({ s }) {
  const { item } = s
  return (
    <div data-pz-review-target="stage6">
      <StageSlot s={s} keys={['stage6']}>
        <ExecutiveSummary item={item} onRerun={() => s.run({ only: ['stage6'] })} rerunDisabled={s.running || !!s.generating} />
      </StageSlot>
    </div>
  )
}

/** Competitors & market, in Research: who else solves this. */
export function Competitors({ s, asPage = false }) {
  const { item } = s
  return (
    <GeneratedField
      pzId="analyse.competitors.generate"
      asPage={asPage}
      origin={originOf(item, 'competitiveResearch')}
      // As a page, the name in the stage rail (user, 2026-12-09: "All of the title needs to make the navigation").
      title={asPage ? 'Competitors & market' : 'Competitive research'}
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
      // Once .0 has written it, only the formatted result shows (user, 2026-12-07); Edit opens the text box.
      formatted
      previewColumns   // two columns (user, 2026-12-07)
    />
  )
}
