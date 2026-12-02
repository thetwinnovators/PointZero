// src/pointzero/views/sprint/AnalysePhase.jsx — phase 2: the six-stage run
// (PRD §6.2 run view): progress, elapsed time, Cancel, per-stage retry (FR-4),
// specific messages for empty responses (FR-17), raw output (FR-19), and the
// stage results. A failed stage never hides the others.

import { OriginChip, AIContent } from '../../design/components/Origin.jsx'
import { combinedOrigin, originOf } from '../../core/provenance.js'
import { markEdited } from '../../core/provenance.js'
import { useEffect, useState } from 'react'
import {
  Play, RotateCcw, Square, CheckCircle2, Loader2, AlertTriangle, CircleSlash, Circle,
  ListChecks, Lightbulb, Scale, ScrollText, Swords, FileText,
} from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Section, GeneratedField } from './parts.jsx'
import PainSolutionMap from '../components/PainSolutionMap.jsx'
import FeasibilityTable from '../components/FeasibilityTable.jsx'
import { stageStates } from '../../core/sprintFlow.js'
import { STAGE_EXPECTED, STAGE_ERROR_TEXT } from '../../core/stageMeta.js'
import { discoveryDone, hasOutput } from '../../core/sprintFlow.js'

const STATE = {
  done: { icon: CheckCircle2, word: 'Done', cls: 'text-build' },
  running: { icon: Loader2, word: 'Running', cls: 'text-primary animate-spin' },
  failed: { icon: AlertTriangle, word: 'Failed', cls: 'text-drop-accent' },
  empty: { icon: CircleSlash, word: 'Empty response', cls: 'text-drop-accent' },
  'not-started': { icon: Circle, word: 'Not started', cls: 'text-ink' },
}

function Elapsed({ since }) {
  const [t, setT] = useState(() => Date.now())
  useEffect(() => { const h = setInterval(() => setT(Date.now()), 1000); return () => clearInterval(h) }, [])
  const sec = Math.max(0, Math.round((t - since) / 1000))
  return <span className="tabular-nums">{Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}</span>
}

/** Which results tab shows each stage's output (the scorecard, stage 5, is read in Decide). */
const STAGE_TAB = { stage1: 'problem', stage2: 'ideation', stage3: 'ideation', stage4: 'feasibility', stage6: 'report' }

/**
 * The six stages and how each went: a compact column fixed on the right while
 * the results sit on the left (user, 2026-12-02). Each stage name opens its
 * result; the stages shown in the open tab are marked.
 */
function RunPanel({ s, tab, onView, next }) {
  const { item } = s
  const isRunning = s.running || item.status === 'running'
  const stages = stageStates(item, { running: isRunning })
  const ready = discoveryDone(item) || hasOutput(item)
  const lastLog = s.progress || (Array.isArray(item.runLogs) ? item.runLogs.at(-1) : '')
  const done = stages.filter((st) => st.state === 'done').length

  return (
    <Section
      id="analyse-run"
      title="Analysis stages"
      icon={ListChecks}
      actions={isRunning ? (
        <Button pzId="analyse.run.cancel" variant="destructive" size="sm" icon={Square} onClick={s.cancelRun} disabled={!s.running}>Cancel</Button>
      ) : (
        <Button pzId="analyse.run.start" variant={next === 'run' ? 'primary' : 'secondary'} size="sm" icon={hasOutput(item) ? RotateCcw : Play} onClick={() => s.run()} disabled={!ready || !!s.generating}>
          {hasOutput(item) ? 'Re-run all stages' : 'Run analysis'}
        </Button>
      )}
    >
      <div className="flex flex-col gap-1.5">
        <p className="flex items-baseline justify-between gap-2 text-caption font-normal text-ink">
          <span>PointZero runs six stages, in order.</span>
          <span className="font-mono">{done}/{stages.length} done</span>
        </p>
        <div className="h-1.5 overflow-hidden rounded-xs bg-line" aria-hidden="true">
          <div className="h-full bg-primary transition-[width] duration-500 ease-out-soft" style={{ width: `${(done / Math.max(1, stages.length)) * 100}%` }} />
        </div>
      </div>
      {!ready && <p className="text-body text-ink">Answer the discovery questions in Define first; the analysis reads them.</p>}
      {isRunning && (
        <p className="flex flex-wrap items-center gap-2 text-body text-ink" role="status" aria-live="polite">
          <Loader2 size={16} strokeWidth={1.5} className="animate-spin text-primary" aria-hidden="true" />
          {lastLog || 'Starting…'}
          {s.runStartedAt && <span className="ml-auto text-caption font-normal">Elapsed <Elapsed since={s.runStartedAt} /></span>}
        </p>
      )}
      {!isRunning && item.status === 'failed' && item.error && (
        <p role="alert" className="rounded-md border border-drop-accent bg-drop-tint px-3 py-2 text-body text-ink">{item.error}</p>
      )}
      <ol className="-mx-4 flex flex-col">
        {stages.map((st) => {
          const m = STATE[st.state]
          const Icon = m.icon
          const retryable = !isRunning && ready && st.state !== 'done' && st.state !== 'running'
          const raw = item.stageRaw?.[st.key]
          const ctx = item.contextWarnings?.[st.key]
          const target = STAGE_TAB[st.key]
          const shown = !!target && target === tab
          const num = <span className="font-mono text-caption font-normal">{String(st.n).padStart(2, '0')}</span>
          return (
            <li key={st.key} className={`flex flex-col gap-1.5 px-4 py-2.5 transition-colors duration-200 ${shown ? 'bg-primary-tint' : ''}`} data-pz-entity="stage" data-pz-entity-id={st.key} aria-current={shown ? 'true' : undefined}>
              <div className="flex items-start gap-2">
                <Icon size={16} strokeWidth={1.5} className={`mt-0.5 flex-shrink-0 ${m.cls}`} aria-hidden="true" />
                <div className="flex min-w-0 flex-1 flex-col">
                  {target ? (
                    <button type="button" data-pz-id="analyse.run.view" data-pz-entity-id={st.key} onClick={() => onView(target)}
                      className="text-left text-body font-medium text-ink underline-offset-2 hover:text-primary hover:underline">
                      {num} {st.label}
                    </button>
                  ) : (
                    <span className="text-body font-medium text-ink">{num} {st.label}</span>
                  )}
                  <span className="text-caption font-normal text-ink">{m.word}{target ? '' : ' · read it in Decide'}</span>
                </div>
                {(st.state === 'done' && !isRunning) && (
                  <Button pzId="analyse.run.retry-stage" data-pz-entity-id={st.key} variant="tertiary" size="icon" icon={RotateCcw} aria-label={`Re-run ${st.label}`} title="Re-run this stage" onClick={() => s.run({ only: [st.key] })} disabled={!!s.generating} />
                )}
              </div>
              {(st.state === 'failed' || st.state === 'empty') && (
                <p className="pl-6 text-caption font-normal text-ink">{STAGE_ERROR_TEXT[st.error] ?? STAGE_ERROR_TEXT.missing} Expected: {STAGE_EXPECTED[st.key]}</p>
              )}
              {retryable && (
                <Button pzId="analyse.run.retry-stage" data-pz-entity-id={st.key} variant="secondary" size="sm" icon={RotateCcw} onClick={() => s.run({ only: [st.key] })} disabled={!!s.generating} className="ml-6 self-start">
                  Retry this stage
                </Button>
              )}
              {ctx && (
                <p className="flex items-start gap-1.5 pl-6 text-caption font-normal text-ink">
                  <AlertTriangle size={14} strokeWidth={1.5} className="mt-px flex-shrink-0 text-park-accent" aria-hidden="true" />
                  The prompt for this stage used about {ctx.estimatedTokens} of the model's {ctx.numCtx} tokens, leaving little room for the answer; it may have been cut short. A shorter problem statement or discovery leaves more room.
                </p>
              )}
              {raw && (
                <details className="pl-6 text-caption">
                  <summary data-pz-id="analyse.run.raw" data-pz-entity-id={st.key} className="cursor-pointer text-primary">Show the model's raw output</summary>
                  <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-sm bg-subtle p-2 font-mono text-caption font-normal text-ink">{raw}</pre>
                </details>
              )}
            </li>
          )
        })}
      </ol>
    </Section>
  )
}

function Field({ label, children }) {
  return <div><h3 className="text-caption text-ink">{label}</h3><div className="text-body text-ink">{children}</div></div>
}

function ProblemBreakdown({ stage1 }) {
  if (!stage1 || typeof stage1 !== 'object') return null
  const who = stage1.who && typeof stage1.who === 'object' ? stage1.who : {}
  const whyHow = stage1.whyHow && typeof stage1.whyHow === 'object' ? stage1.whyHow : {}
  const whys = Array.isArray(whyHow.fiveWhys) ? whyHow.fiveWhys : (Array.isArray(stage1.fiveWhys) ? stage1.fiveWhys : [])
  const root = whyHow.rootCause ?? stage1.rootCause ?? null
  const evidence = Array.isArray(stage1.evidence) ? stage1.evidence.filter(Boolean) : []
  return (
    <div className="flex flex-col gap-4">
      {stage1.what && <Field label="What is broken">{stage1.what}</Field>}
      <div className="grid gap-4 md:grid-cols-3">
        {who.primary && (
          <Field label="Who (first users)">
            {who.primary}
            {Array.isArray(who.adjacent) && who.adjacent.length > 0 && <p className="text-caption font-normal">Also: {who.adjacent.map(String).join(', ')}</p>}
          </Field>
        )}
        {stage1.when && <Field label="When">{stage1.when}</Field>}
        {stage1.where && <Field label="Where">{stage1.where}</Field>}
      </div>
      {(whys.length > 0 || root) && (
        <div className="rounded-md border border-line bg-subtle p-3">
          {whys.length > 0 && (
            <>
              <h3 className="text-caption text-ink">Five whys</h3>
              <ol className="mt-1 list-decimal pl-5 text-body text-ink">{whys.map((w, i) => <li key={i}>{String(w)}</li>)}</ol>
            </>
          )}
          {root && <div className="mt-2 border-t border-line pt-2"><Field label="Root cause"><span className="font-medium">{root}</span></Field></div>}
        </div>
      )}
      {evidence.length > 0 && (
        <Field label="Evidence the model cites (its own claims, not confirmed sources)">
          <ul className="list-disc pl-5">
            {evidence.map((e, i) => <li key={i}>{typeof e === 'string' ? e : e.claim}{typeof e === 'object' && e.source ? <span className="text-caption font-normal"> ({e.source})</span> : null}</li>)}
          </ul>
        </Field>
      )}
    </div>
  )
}

/** A stage's slot: its content, or why it is empty and a retry. */
function StageSlot({ s, keys, children }) {
  const { item } = s
  const has = keys.some((k) => item[k] != null)
  if (has) {
    const origin = combinedOrigin(item, keys)
    return (
      <div className="flex flex-col gap-2">
        <OriginChip origin={origin} />
        <AIContent origin={origin}>{children}</AIContent>
      </div>
    )
  }
  const isRunning = s.running || item.status === 'running'
  const st = stageStates(item, { running: isRunning }).find((x) => x.key === keys.at(-1))
  return (
    <div className="flex flex-col items-start gap-2 rounded-md border border-dashed border-ink-muted p-4">
      <p className="text-body text-ink">
        {isRunning ? 'This stage is being generated…' : st.state === 'not-started' ? 'Not generated yet.' : (STAGE_ERROR_TEXT[st.error] ?? STAGE_ERROR_TEXT.missing)}
      </p>
      <p className="text-caption font-normal text-ink">Expected: {STAGE_EXPECTED[keys.at(-1)]}</p>
    </div>
  )
}

const TABS = [
  { id: 'problem', label: 'Problem', icon: FileText },
  { id: 'ideation', label: 'Ideation', icon: Lightbulb },
  { id: 'feasibility', label: 'Feasibility', icon: Scale },
  { id: 'report', label: 'Report', icon: ScrollText },
  { id: 'competitors', label: 'Competitors', icon: Swords },
]

export default function AnalysePhase({ s, next }) {
  const { item } = s
  const [tab, setTab] = useState('problem')
  const s6 = item.stage6
  const assumptions = Array.isArray(s6?.assumptions) && s6.assumptions.length ? s6.assumptions : (item.assumptions || [])

  async function addTo(key, entry) {
    const base = s.latest.current
    await s.save({ ...markEdited(base, key), [key]: [...(Array.isArray(base[key]) ? base[key] : []), entry], updatedAt: new Date().toISOString() })
  }

  return (
    // Results on the left, the stages fixed on the right; below 1024 px the
    // stages come first, above the results.
    <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-6">
      <aside aria-label="Analysis stages" className="lg:sticky lg:top-[var(--pz-sprint-top)] lg:order-2 lg:max-h-[calc(100vh-var(--pz-sprint-top)-1rem)] lg:overflow-y-auto">
        <RunPanel s={s} tab={tab} onView={setTab} next={next} />
      </aside>

      <div className="flex min-w-0 flex-col gap-3 lg:order-1">
        <div className="flex flex-col gap-1">
          <h2 className="text-h2 text-ink">Analysis results</h2>
          <p className="text-body text-ink">What PointZero found. Choose a result to read; the stages that made it are marked on the right.</p>
        </div>
        <div role="tablist" aria-label="Analysis results" className="flex flex-wrap gap-1 border-b border-line">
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
                className={`-mb-px inline-flex h-10 items-center gap-1.5 rounded-t-sm border-b-2 px-3 text-body transition-[background-color,border-color,color] duration-150 ease-out-soft ${on ? 'border-primary bg-page font-medium text-ink [&>svg]:text-primary' : 'border-transparent text-ink hover:border-ink-muted hover:bg-page/70'}`}
              >
                <Icon size={16} strokeWidth={1.5} aria-hidden="true" />{t.label}
              </button>
            )
          })}
        </div>

        <div role="tabpanel" data-pz-review-target={{ problem: 'stage1', ideation: 'stage2', feasibility: 'stage4', report: 'stage6' }[tab]}>
          {tab === 'problem' && (
            <StageSlot s={s} keys={['stage1']}>
              <Section title="Problem deconstruction" icon={FileText}><ProblemBreakdown stage1={item.stage1} /></Section>
            </StageSlot>
          )}
          {tab === 'ideation' && (
            <StageSlot s={s} keys={['stage2', 'stage3']}>
              <Section title="Pain points and solutions" icon={Lightbulb}>
                <PainSolutionMap stage2={item.stage2} stage3={item.stage3} onAddPain={(p) => addTo('stage2', p)} onAddSolution={(x) => addTo('stage3', x)} />
              </Section>
            </StageSlot>
          )}
          {tab === 'feasibility' && (
            <StageSlot s={s} keys={['stage4']}>
              <Section title="Feasibility" icon={Scale}>
                <FeasibilityTable factors={item.stage4} item={item} onChange={(f) => s.editField('stage4', f)} />
              </Section>
            </StageSlot>
          )}
          {tab === 'report' && (
            <StageSlot s={s} keys={['stage6']}>
              <Section title="Project report" icon={ScrollText}>
                {item.shortSummary && <Field label="Summary">{item.shortSummary}</Field>}
                {Array.isArray(s6?.next30Days) && s6.next30Days.length > 0 && (
                  <Field label="Next 30 days"><ol className="list-decimal pl-5">{s6.next30Days.map((x, i) => <li key={i}>{x}</li>)}</ol></Field>
                )}
                {assumptions.length > 0 && (
                  <Field label="Assumptions PointZero made"><ul className="list-disc pl-5">{assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul></Field>
                )}
              </Section>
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
            />
          )}
        </div>
      </div>
    </div>
  )
}
