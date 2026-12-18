// src/pointzero/views/copilot/DoItPanel.jsx — Do it for me inside the Copilot
// panel: the clarifying questions (CF-2, CF-3), the plan (DF-1, CF-7), the
// progress list (DF-9), decision cards (DF-5), the pause card for interrupts,
// errors and limits (DF-7, DF-10, DF-16), and the summary with Undo and
// Resume (DF-6, DF-11, DF-13). Everything here is marked data-pz-control-ui,
// so it keeps working while Copilot blocks input to the page.

import { useEffect, useRef, useState } from 'react'
import {
  Cpu, Hand, User, CheckCircle2, CircleDot, Circle, SkipForward, AlertTriangle, PauseCircle, ChevronDown, ChevronRight, ChevronLeft, Play, PlayCircle, Square, RotateCcw, Inbox, Ban, Moon,
} from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { TextField, TextArea, Checkbox, SelectField } from '../../design/components/Field.jsx'
import { TextLink } from '../../design/components/TextLink.jsx'
import { RadioGroup } from '../../design/components/RadioGroup.jsx'
import { Card as LibCard } from '../../design/components/Misc.jsx'
import {
  subscribeDoIt, answerQuestions, approvePlan, cancelPlan, setExcluded, gateDecision, resumeDoIt, retryStep, skipStep,
  takeOver, extendLimit, skipTailoring, stopDoIt, closeSummary, undoStep, setSpeed, recheckHealth, gateInfo, resumeStored, SPEEDS, setPreauth, continueWatched, replayRun, startDoIt, startContinue, changeOutcomes, createProject, setRunMode,
} from './doitStore.js'
import { CATALOG, outputOf } from '../../core/outputs.js'
import { formatDuration, summarize, IN_CONTROL, replayTour } from '../../core/copilot/doit.js'
import { analysisLabel } from '../../core/copilot/doitPath.js'
import { manifest } from '../../manifest/index.js'
import { CONTINUE_TASK } from '../../core/copilot/doitContinue.js'
import { getCopilotHost } from '../../core/copilot/host.js'

const STATUS = {
  done: { icon: CheckCircle2, word: 'Done' },
  running: { icon: CircleDot, word: 'Running' },
  waiting: { icon: Hand, word: 'Waiting for you' },
  skipped: { icon: SkipForward, word: 'Skipped' },
  failed: { icon: AlertTriangle, word: 'Failed' },
  pending: { icon: Circle, word: 'To do' },
  queued: { icon: Inbox, word: 'Waiting for you in Review' },
  blocked: { icon: Ban, word: 'Waits for a decision' },
}
const GATE_WORD = { hard: 'Always asks you', soft: 'Asks you to approve or edit', human: 'Your turn' }

function useNow(active) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return undefined
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [active])
  return now
}

const secs = (a, b) => (a ? Math.max(0, Math.round(((b ? Date.parse(b) : Date.now()) - Date.parse(a)) / 1000)) : 0)
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** roomy: more space inside, for the questions (user, 2026-12-02: "the content feels too tight"). */
function Card({ children, title, tone = 'copilot', roomy = false }) {
  return (
    <LibCard as="section" radius="md" aria-label={title} className={`flex flex-col border ${tone !== 'copilot' ? 'border-drop-accent' : roomy ? 'border-ink-muted' : 'border-line'} ${roomy ? 'gap-5 px-5 py-5' : 'gap-2 px-3 py-3'}`}>
      {title && <h3 className="text-body font-medium text-ink">{title}</h3>}
      {children}
    </LibCard>
  )
}

/**
 * The questions, one at a time (user, 2026-12-02), with where you are
 * ("Question 2 of 4"). Picking an answer moves on after a short pause; Back
 * changes one. Just start is there throughout.
 */
function Questions({ s, questions, prefill }) {
  const [answers, setAnswers] = useState({})
  const [i, setI] = useState(0)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  // Answers filled in from outside the card (fillAnswers): shown here to read and change.
  const [filled, setFilled] = useState(null)
  if (prefill?.answers && prefill.at !== filled) {
    setFilled(prefill.at)
    setAnswers((cur) => ({ ...cur, ...prefill.answers }))
  }
  const q = questions[Math.min(i, questions.length - 1)]
  const last = i >= questions.length - 1
  const a = answers[q?.id]
  const put = (id, value) => setAnswers((cur) => ({ ...cur, [id]: value }))
  const finish = (justStart = false) => answerQuestions(answers, { justStart })
  // A choice moves on by itself, after a moment to see it selected.
  const choose = (value, { advance = true } = {}) => {
    put(q.id, value)
    clearTimeout(timer.current)
    if (advance && !last) timer.current = setTimeout(() => setI((n) => Math.min(n + 1, questions.length - 1)), 320)
  }
  if (!q) return null
  return (
    <Card roomy title={s.round > 1 ? 'A few more details' : 'A few questions before I plan this'}>
      <div className="flex flex-col gap-2">
        <p className="text-caption font-normal text-ink-soft">{questions.some((x) => x.tailored || x.probe) ? 'Fitted to your request. I only ask what it does not already say.' : 'I only ask what your request does not already say.'}</p>
        <p className="font-data text-caption font-normal text-ink-soft">Question {i + 1} of {questions.length}</p>
        <div className="flex gap-1" aria-hidden="true">
          {questions.map((x, n) => (
            <span key={x.id} className={`h-1 flex-1 rounded-xs transition-colors duration-300 ease-out-soft ${n < i || answers[x.id] ? 'bg-copilot' : n === i ? 'bg-copilot-tint' : 'bg-line'}`} />
          ))}
        </div>
      </div>
      <fieldset key={q.id} className="pz-page flex flex-col gap-4">
        <legend className="mb-1.5 text-h3 font-semibold text-primary">{q.question}</legend>
        <p className="-mt-2 text-caption font-normal text-ink-soft">{q.why}</p>
        {q.options.length > 0 && (
          <div className="flex flex-col gap-2">
            {q.options.map((o) => (
              <button key={o} type="button" data-pz-id="doit.answer.option" data-pz-entity-id={q.id} aria-pressed={a?.value === o}
                onClick={() => choose({ value: o })}
                className={`flex min-h-10 items-center rounded-sm border px-3 py-2 text-left text-body transition-colors duration-150 ${a?.value === o ? 'border-copilot bg-copilot-tint text-ink' : 'border-ink-muted bg-page text-ink hover:border-copilot hover:bg-copilot-tint'}`}>{o}</button>
            ))}
          </div>
        )}
        {q.freeText && (
          <TextField pzId="doit.answer.text" data-pz-entity-id={q.id} label={q.options.length ? 'Or in your words' : 'Your answer'}
            value={a?.value && !q.options.includes(a.value) ? a.value : ''} onChange={(e) => choose({ value: e.target.value }, { advance: false })}
            onKeyDown={(e) => { if (e.key === 'Enter' && a?.value) { e.preventDefault(); if (last) finish(); else setI(i + 1) } }} />
        )}
        {!q.mustAnswer && (
          <div className="flex gap-1">
            {!q.probe && <Button pzId="doit.answer.assume" data-pz-entity-id={q.id} variant="tertiary" size="sm" aria-pressed={!!a?.assume} onClick={() => choose({ assume: true })}>Let .0 assume</Button>}
            <Button pzId="doit.answer.skip" data-pz-entity-id={q.id} variant="tertiary" size="sm" aria-pressed={!!a?.skip} onClick={() => choose({ skip: true })}>Skip</Button>
          </div>
        )}
        {(a?.assume || a?.skip) && <p className="text-caption font-normal text-ink-soft">{a.assume ? '.0 will assume a sensible answer and list it for review.' : 'Skipped; listed as an assumption for review.'}</p>}
      </fieldset>
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        {i > 0 && <Button pzId="doit.answer.back" variant="tertiary" size="sm" icon={ChevronLeft} onClick={() => { clearTimeout(timer.current); setI(i - 1) }}>Back</Button>}
        {/* A new project: the last question creates it and opens its overview (user, 2026-12-18). */}
        {last
          ? <Button pzId="doit.answer.continue" variant="primary" size="sm" onClick={() => finish()} disabled={q.mustAnswer && !a?.value}>{s.task === CONTINUE_TASK ? 'Continue' : 'Create project & continue'}</Button>
          : <Button pzId="doit.answer.next" variant="primary" size="sm" iconRight={ChevronRight} onClick={() => { clearTimeout(timer.current); setI(i + 1) }} disabled={q.mustAnswer && !a?.value}>Next</Button>}
        <Button pzId="doit.answer.just-start" variant="secondary" size="sm" onClick={() => finish(true)} disabled={questions.some((x) => x.mustAnswer && !answers[x.id]?.value)}>Just start</Button>
        <Button pzId="doit.plan.cancel" variant="tertiary" size="sm" onClick={cancelPlan} className="ml-auto">Cancel</Button>
      </div>
    </Card>
  )
}

function StepKind({ step }) {
  const Icon = step.gate ? (step.gate.class === 'human' ? User : Hand) : Cpu
  const word = step.provisionalByTrust ? 'Goes ahead as a provisional draft; waits for you in Review'
    : step.gate ? GATE_WORD[step.gate.class] : step.approval ? 'Automatic, after you say Continue' : 'Automatic'
  return <span className="inline-flex items-center gap-1 text-caption font-normal text-ink-soft"><Icon size={12} strokeWidth={1.5} aria-hidden="true" className={step.gate ? 'text-copilot' : ''} />{word}</span>
}

/** The pre-authorization screen for an unattended run (UA-1, §2.2). */
function Preauth({ s, pre }) {
  const p = s.plan
  // Only the steps still to do: at the resume point, the project and its path exist already.
  const gate = (id) => (s.sprintId ? s.steps.filter((x) => x.status === 'pending') : p.steps).find((x) => x.gate?.id === id)
  const toggle = (key, id, on) => setPreauth({ [key]: on ? [...new Set([...(pre[key] ?? []), id])] : (pre[key] ?? []).filter((x) => x !== id) })
  const limit = (key, label, options, unit) => (
    <div className="inline-flex items-center gap-1 text-caption font-normal text-ink-soft"><span>{label}</span>
      <div className="w-40">
        <SelectField pzId="doit.preauth.limit" data-pz-entity-id={key} size="sm" aria-label={label} value={pre[key]} onChange={(e) => setPreauth({ [key]: Number(e.target.value) })}
          options={options.map((o) => ({ value: o, label: `${o} ${unit}` }))} />
      </div>
    </div>
  )
  return (
    <div className="flex flex-col gap-2 rounded-md border border-line bg-subtle px-3 py-2">
      <p className="text-body font-medium text-ink">What .0 may do without asking</p>
      <p className="text-caption font-normal text-ink-soft">Anything you do not allow here waits for you in Review. Everything the run makes is marked Pending review, and the verdict stays Provisional until you review it.</p>
      {gate('approve-path') && p.path && <Checkbox pzId="doit.preauth.allow" data-pz-entity-id="approve-path" label={`Use this path: ${p.path.steps.map((x) => x.name).join(', ')}`} description="Without it, the run stops before the project is created." checked={pre.allow.includes('approve-path')} onChange={(e) => toggle('allow', 'approve-path', e.target.checked)} />}
      {gate('start-run') && <Checkbox pzId="doit.preauth.allow" data-pz-entity-id="start-run" label={`Run the analysis (${analysisLabel(p.path).n} ${analysisLabel(p.path).n === 1 ? 'stage' : 'stages'}) with ${pre.model}`} checked={pre.allow.includes('start-run')} onChange={(e) => toggle('allow', 'start-run', e.target.checked)} />}
      {gate('problem-statement') && <Checkbox pzId="doit.preauth.provisional" data-pz-entity-id="problem-statement" label="Use .0's draft of the problem statement, marked provisional" description="Without it, the run stops before the project is created." checked={pre.provisional.includes('problem-statement')} onChange={(e) => toggle('provisional', 'problem-statement', e.target.checked)} />}
      {gate('discovery-answers') && <Checkbox pzId="doit.preauth.provisional" data-pz-entity-id="discovery-answers" label="Use .0's drafted discovery answers, marked provisional" description="Without them, the analysis cannot run." checked={pre.provisional.includes('discovery-answers')} onChange={(e) => toggle('provisional', 'discovery-answers', e.target.checked)} />}
      {pre.researchOffered && <Checkbox pzId="doit.preauth.research" label="Search the web for recent sources" description="Queries leave this computer and go to your search service. Results arrive as drafts; only you can confirm them." checked={pre.research} onChange={(e) => setPreauth({ research: e.target.checked })} />}
      <div className="flex flex-wrap gap-3">
        {limit('maxMinutes', 'At most', [30, 60, 120], 'minutes')}
        {limit('maxSteps', 'and', [20, 40, 80], 'steps')}
        {limit('maxModelCalls', 'and', [15, 30, 60], 'model calls')}
      </div>
      <p className="text-caption font-normal text-ink-soft">Always waits for you: confirming sources, and making the report. .0 never confirms evidence, records your decision or changes the model.</p>
      <p className="flex items-start gap-1.5 text-caption font-normal text-ink-soft" role="note"><Moon size={14} strokeWidth={1.5} className="mt-0.5 flex-shrink-0" aria-hidden="true" />Keep this window open and your computer awake until it finishes. In this version the run stops if the window is closed or the computer sleeps.</p>
    </div>
  )
}

/**
 * Before the run starts, .0 asks about the outcomes (user, 2026-12-18: ".0 should
 * ask if you would like to add or remove an outcome"): its proposal, ticked; untick
 * one to remove it (and what needs it), or add one from the rest.
 */
function Outcomes({ s }) {
  const [add, setAdd] = useState('')
  const path = s.plan.path
  const chosen = path.outputs
  const extra = path.steps.filter((x) => x.autoAdded && !chosen.includes(x.key)).map((x) => x.name)
  const rest = CATALOG.filter((o) => !chosen.includes(o.key))
  return (
    <section data-pz-id="doit.plan.outcomes" aria-label="Outcomes" className="flex flex-col gap-2 rounded-md border border-copilot bg-copilot-tint px-3 py-2">
      <p className="text-body text-ink">Would you like to add or remove an outcome? I will make these:</p>
      <div className="flex flex-col gap-1.5">
        {chosen.map((k) => (
          <Checkbox key={k} pzId="doit.plan.outcome" data-pz-entity-id={k} size="sm" label={outputOf(k)?.name ?? k} description={outputOf(k)?.description}
            checked onChange={() => changeOutcomes({ remove: k })} />
        ))}
      </div>
      {extra.length > 0 && <p className="text-caption font-normal text-ink-soft">Also made, because an outcome needs it: {extra.join(', ')}.</p>}
      {s.outcomeNote && <p role="status" className="text-caption font-normal text-ink-soft">{s.outcomeNote}</p>}
      {rest.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <SelectField pzId="doit.plan.outcome-pick" label="Add an outcome" size="sm" className="min-w-56" value={add} onChange={(e) => setAdd(e.target.value)}
            options={[{ value: '', label: 'Pick an outcome' }, ...rest.map((o) => ({ value: o.key, label: o.name }))]} />
          <Button pzId="doit.plan.outcome-add" variant="secondary" size="sm" disabled={!add} onClick={() => { changeOutcomes({ add }); setAdd('') }}>Add</Button>
        </div>
      )}
    </section>
  )
}

function Plan({ s, health, exclude, pre, mode = 'unattended' }) {
  const [editing, setEditing] = useState(false)
  const setMode = setRunMode
  const p = s.plan
  const ok = health?.state === 'ok'
  const going = s.task === CONTINUE_TASK
  // A new project not created yet: Create project & continue runs up to its overview, where
  // the outcomes open; .0 then waits here again (`resuming`), for Watch me or Run unattended.
  const creating = !going && !s.sprintId
  const resuming = !going && !!s.sprintId
  const list = resuming ? s.steps.filter((x) => x.status === 'pending') : p.steps
  return (
    <Card title={going ? 'Plan: finish this project' : resuming ? 'Resume: what .0 does next' : 'Plan: start a research project'}>
      {s.clear && (
        <p data-pz-id="doit.plan.clear" role="note" className="rounded-md border border-copilot bg-copilot-tint px-3 py-2 text-caption font-normal text-ink-soft">
          Your request already says who has the problem and why it matters, so I did not ask any questions. What I read from it is listed under Assumptions for you to check.
        </p>
      )}
      <p className="text-body text-ink">{going
        ? 'I will take over this project from where it is: only the steps still to do on your path are below. I stop at every decision for you, and you can stop me with Esc at any time.'
        : resuming
          ? 'The project is created, and Path: Select an outcome shows every outcome and artifact you can get. Change them there and save, then resume. Run unattended carries on and leaves each decision for you in Review; Watch me stops at each one.'
          : 'Create project & continue: I set up the project and open its overview, where you choose the outcomes; then you resume me, watched or unattended. My cursor clicks, types and opens each page as I go. Esc stops me at any time.'}</p>
      {creating && p.path && <Outcomes s={s} />}
      <ol className="flex flex-col gap-1.5">
        {list.map((st, i) => (
          <li key={st.id} className="flex flex-col gap-0.5 border-t border-line pt-1.5">
            <span className="text-body text-ink"><span className="tabular-nums">{i + 1}.</span> {st.label}</span>
            <span className="text-caption font-normal text-ink-soft">{st.why}</span>
            <StepKind step={st} />
          </li>
        ))}
      </ol>
      {editing && p.optional.length > 0 && (
        <div className="flex flex-col gap-1 rounded-md bg-subtle px-2 py-2">
          <p className="text-caption text-ink-soft">Optional steps (steps that depend on one you leave out go too):</p>
          {p.optional.map((o) => (
            <Checkbox key={o.id} pzId="doit.plan.optional" data-pz-entity-id={o.id} label={o.label} checked={!exclude.includes(o.id)}
              onChange={(e) => setExcluded(e.target.checked ? exclude.filter((x) => x !== o.id) : [...exclude, o.id])} />
          ))}
        </div>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-caption font-normal text-ink-soft">
        {p.path && (<><dt className="font-medium">Path</dt><dd data-pz-id="doit.plan.path">{p.path.steps.map((x) => x.name).join(', ')}. {p.path.text}{p.path.saved ? '' : resuming ? ' Change it under Path: Select an outcome on the overview, then save.' : ' Create project & continue uses it for now; you change it on the overview.'}</dd></>)}
        <dt className="font-medium">Time</dt><dd>{formatDuration(resuming ? list.reduce((n, x) => n + x.seconds, 0) : p.estimateSeconds)}{p.steps.some((x) => x.id === 'run-analysis') ? ', most of it the analysis' : ''}</dd>
        {!resuming && p.creates.length > 0 && (<><dt className="font-medium">Creates</dt><dd>{p.creates.join(', ')}</dd></>)}
        {p.changes.length > 0 && (<><dt className="font-medium">Writes</dt><dd>{p.changes.join('; ')}</dd></>)}
        {p.irreversible.length > 0 && (<><dt className="font-medium">Cannot be undone</dt><dd>{p.irreversible.join('; ')}</dd></>)}
        <dt className="font-medium">Model</dt>
        <dd>{p.model}{health?.state === 'checking' || !health ? ': checking…' : ok ? ': ready' : `: ${health.message}`}</dd>
        <dt className="font-medium">Approvals</dt>
        <dd>{APPROVALS_TEXT(p)} You can change this in Settings.</dd>
      </dl>
      {p.notes?.length > 0 && (
        <div data-pz-id="doit.plan.left" className="flex flex-col gap-0.5">
          <p className="text-caption text-ink-soft">Left for you:</p>
          <ul className="list-disc pl-5 text-caption font-normal text-ink-soft">{p.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </div>
      )}
      {p.assumptions.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <p className="text-caption text-ink-soft">Assumptions (listed on the project for you to review; until then the verdict is Provisional):</p>
          <ul className="list-disc pl-5 text-caption font-normal text-ink-soft">{p.assumptions.map((a) => <li key={a.id}>{a.text}</li>)}</ul>
        </div>
      )}
      {health && !ok && health.state !== 'checking' && (
        <p className="text-caption font-normal text-ink-soft" role="alert">
          I cannot start until the model answers. <TextLink pzId="doit.settings-link" href="/settings" data-pz-control-ui="">Open Settings</TextLink>, then{' '}
          <Button pzId="doit.health.recheck" variant="inline" onClick={recheckHealth}>check again</Button>.
        </p>
      )}
      {/* Run unattended is the default (user, 2026-12-18); Watch me is still offered. */}
      {!creating && (
        <RadioGroup pzId="doit.plan.mode" legend="How to run it" hideLegend inline value={mode} onChange={setMode} options={[
          { value: 'unattended', label: 'Run unattended', description: '.0 works on its own; decisions wait for you.' },
          { value: 'watch', label: 'Watch me', description: 'You watch and approve each decision.' },
        ]} />
      )}
      {!creating && mode === 'unattended' && pre && <Preauth s={s} pre={pre} />}
      <div className="flex flex-wrap gap-2 pt-1">
        {creating
          ? <Button pzId="doit.plan.create" variant="primary" size="sm" icon={Play} onClick={createProject} disabled={!ok} title={ok ? undefined : 'The model has to answer first.'}>Create project & continue</Button>
          : mode === 'unattended'
            ? <Button pzId="doit.plan.start-unattended" variant="primary" size="sm" icon={Play} onClick={() => approvePlan({ mode: 'unattended' })} disabled={!ok} title={ok ? undefined : 'The model has to answer first.'}>{resuming ? 'Resume unattended' : 'Start unattended run'}</Button>
            : <Button pzId="doit.plan.start" variant="primary" size="sm" icon={Play} onClick={() => approvePlan({ mode: 'watch' })} disabled={!ok} title={ok ? undefined : 'The model has to answer first.'}>{resuming ? 'Resume, watched' : 'Start'}</Button>}
        {!resuming && <Button pzId="doit.plan.dry-run" variant="secondary" size="sm" onClick={() => approvePlan({ mode: 'dry' })}>Walk me through it</Button>}
        {!resuming && <Button pzId="doit.plan.edit" variant="tertiary" size="sm" aria-expanded={editing} onClick={() => setEditing((v) => !v)}>Edit plan</Button>}
        <Button pzId="doit.plan.cancel" variant="tertiary" size="sm" onClick={cancelPlan}>Cancel</Button>
      </div>
    </Card>
  )
}

function Progress({ s }) {
  const [open, setOpen] = useState(null)
  const now = useNow(s.state === 'running')
  return (
    <section aria-label="Do it for me progress" className="flex flex-col gap-1">
      <p className="text-caption font-normal text-ink-soft">
        {s.mode === 'dry' ? 'Walk-through' : 'Working'}: {s.steps.filter((x) => x.status === 'done').length} of {s.steps.length} steps · {clock(secs(s.startedAt, s.endedAt ?? new Date(now).toISOString()))}
      </p>
      <ol className="flex flex-col">
        {s.steps.map((st, i) => {
          const S = STATUS[st.status] ?? STATUS.pending
          const Icon = S.icon
          const t = st.startedAt ? secs(st.startedAt, st.endedAt) : null
          return (
            <li key={st.id} className={`border-b border-line py-1 last:border-0 ${i === s.cursor && !['completed', 'stopped'].includes(s.state) ? 'bg-copilot-tint' : ''}`}>
              <button type="button" data-pz-id="doit.step.toggle" data-pz-entity-id={st.id} aria-expanded={open === st.id} onClick={() => setOpen(open === st.id ? null : st.id)}
                className="flex w-full items-center gap-2 px-1 text-left text-caption text-ink-soft">
                <Icon size={14} strokeWidth={1.5} aria-hidden="true" className={st.status === 'running' || st.status === 'waiting' ? 'text-copilot' : st.status === 'failed' ? 'text-drop-accent' : ''} />
                <span className="flex-1 font-normal">{st.label}</span>
                <span className="font-normal">{S.word}{t != null && st.status !== 'pending' ? ` · ${clock(t)}` : ''}</span>
                {open === st.id ? <ChevronDown size={12} strokeWidth={1.5} aria-hidden="true" /> : <ChevronRight size={12} strokeWidth={1.5} aria-hidden="true" />}
              </button>
              {open === st.id && (
                <div className="flex flex-col gap-0.5 px-6 pb-1 text-caption font-normal text-ink-soft">
                  <p>{st.does}</p>
                  {st.approvedBy && <p>Approved by you.</p>}
                  {st.result && <p>Result: {st.result}</p>}
                  {st.entered && Object.entries(st.entered).map(([k, v]) => <p key={k} className="whitespace-pre-wrap break-words">Entered ({k}): {String(v).slice(0, 600)}</p>)}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/**
 * A decision point (DF-5), where you and Copilot work together (user,
 * 2026-12-02): besides the decision, it lists everything Copilot has written
 * so far in this session. Change any of it here, or on the page (which is
 * yours while Copilot waits); whatever you decide, your version is saved
 * first and Copilot continues from it.
 */
function Gate({ s }) {
  const info = gateInfo(s)
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(info?.edit?.title ?? '')
  const [text, setText] = useState(info?.edit?.text ?? '')
  const [drafts, setDrafts] = useState({})
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState(null)
  if (!info) return null
  const content = info.content ?? []
  const editable = !!info.edit || content.length > 0
  // Opening Edit reads the page as it is now, so a change you made there is what you edit.
  const toggleEdit = () => {
    if (!editing) {
      const fresh = gateInfo(s)
      if (fresh?.edit) { setTitle(fresh.edit.title ?? ''); setText(fresh.edit.text ?? '') }
      setDrafts(Object.fromEntries((fresh?.content ?? content).map((c) => [c.field, c.value])))
    }
    setEditing((v) => !v)
  }
  const decide = async (decision) => {
    setSaving(true); setProblem(null)
    const own = decision === 'approve' && info.edit && editing ? ('title' in info.edit ? { title, statement: text } : { text }) : null
    const r = await gateDecision(decision, own, editing ? drafts : null)
    setSaving(false)
    if (r && !r.ok) setProblem(r.message)
  }
  const approve = () => decide('approve')
  return (
    <Card title={info.title}>
      <dl className="flex flex-col gap-1 text-caption font-normal text-ink-soft">
        <div><dt className="inline font-medium">Proposes: </dt><dd className="inline">{info.proposes}</dd></div>
        <div><dt className="inline font-medium">Why: </dt><dd className="inline">{info.why}</dd></div>
        <div><dt className="inline font-medium">Instead: </dt><dd className="inline">{info.alternatives}</dd></div>
        <div><dt className="inline font-medium">What happens: </dt><dd className="inline">{info.consequences}</dd></div>
      </dl>
      {info.edit && !editing && (
        <div className="max-h-48 overflow-y-auto rounded-md bg-subtle px-2 py-1.5 text-caption font-normal text-ink-soft">
          {'title' in info.edit && <p className="font-medium">{info.edit.title}</p>}
          <p className="whitespace-pre-wrap">{info.edit.text}</p>
        </div>
      )}
      {info.edit && editing && (
        <div className="flex flex-col gap-2">
          {'title' in info.edit && <TextField pzId="doit.gate.title" label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />}
          <TextArea pzId="doit.gate.text" label={'title' in info.edit ? 'Problem statement' : 'Answers'} rows={8} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
      )}
      {content.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-line pt-2">
          <h4 className="text-caption font-medium text-ink">What .0 has written so far</h4>
          {!editing && content.map((c) => (
            <div key={c.field} className="flex flex-col gap-0.5">
              <p className="text-caption font-medium text-ink">{c.label}</p>
              <p className="max-h-28 overflow-y-auto whitespace-pre-wrap rounded-md bg-subtle px-2 py-1.5 text-caption font-normal text-ink-soft">{c.value}</p>
            </div>
          ))}
          {editing && content.map((c) => (
            <TextArea key={c.field} pzId="doit.gate.content" data-pz-entity-id={c.field} label={c.label} rows={6}
              value={drafts[c.field] ?? c.value} onChange={(e) => setDrafts((d) => ({ ...d, [c.field]: e.target.value }))} />
          ))}
          <p className="text-caption font-normal text-ink-soft">Change anything here, or on the page while .0 waits. .0 continues from your version, marked as its draft edited by you.</p>
        </div>
      )}
      {problem && <p role="alert" className="flex items-start gap-1.5 text-caption text-ink-soft"><AlertTriangle size={14} strokeWidth={1.5} className="mt-px flex-shrink-0 text-drop-accent" aria-hidden="true" />{problem}</p>}
      <div className="flex flex-wrap gap-2 pt-1">
        <Button pzId="doit.gate.approve" variant="primary" size="sm" loading={saving} disabled={saving} onClick={approve}>{info.kind === 'human' ? 'Done' : info.kind === 'step' ? 'Continue' : 'Approve'}</Button>
        {editable && <Button pzId="doit.gate.edit" variant="secondary" size="sm" aria-pressed={editing} disabled={saving} onClick={toggleEdit}>Edit</Button>}
        <Button pzId="doit.gate.skip" variant="tertiary" size="sm" disabled={saving} onClick={() => decide('skip')}>Skip</Button>
        <Button pzId="doit.gate.stop" variant="tertiary" size="sm" icon={Square} onClick={() => stopDoIt('button')}>Stop</Button>
      </div>
    </Card>
  )
}

function Pause({ s }) {
  const p = s.pause
  if (!p) return null
  return (
    <Card title={p.reason === 'error' ? 'A step did not work' : p.reason === 'limit' ? 'Session limit' : '.0 paused'} tone={p.reason === 'error' ? 'error' : 'copilot'}>
      <p className="flex items-start gap-1.5 text-body text-ink" role="alert">
        {p.reason === 'error' ? <AlertTriangle size={16} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-drop-accent" aria-hidden="true" /> : <PauseCircle size={16} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-copilot" aria-hidden="true" />}
        <span>{p.message}</span>
      </p>
      {p.fix && <p className="text-caption font-normal text-ink-soft">What to do: {p.fix}</p>}
      <div className="flex flex-wrap gap-2 pt-1">
        {p.reason === 'interrupt' && <>
          <Button pzId="doit.pause.resume" variant="primary" size="sm" onClick={resumeDoIt}>Resume</Button>
          <Button pzId="doit.pause.take-over" variant="secondary" size="sm" onClick={takeOver}>Take over</Button>
        </>}
        {p.reason === 'error' && <>
          {p.canRetry && <Button pzId="doit.pause.retry" variant="primary" size="sm" icon={RotateCcw} onClick={retryStep}>Retry</Button>}
          <Button pzId="doit.pause.skip" variant="secondary" size="sm" onClick={skipStep}>Skip</Button>
        </>}
        {p.reason === 'limit' && <Button pzId="doit.pause.continue" variant="primary" size="sm" onClick={extendLimit}>Continue</Button>}
        <Button pzId="doit.pause.end" variant="tertiary" size="sm" onClick={() => stopDoIt('button')}>End</Button>
      </div>
    </Card>
  )
}

/** What the plan says about approvals, for the trust level in use (Copilot update §6.2). */
function APPROVALS_TEXT(p) {
  if (p.trust === 'risky') return 'I ask only for risky steps: the problem statement and the drafted answers go ahead as provisional drafts for you to review. Running the model, web research, your sources and the report always ask.'
  if (p.trust === 'strict') return p.trustSetting === 'strict' ? 'I ask before every step (your setting).' : 'I ask before every step in your first three runs; after that, only at decision points.'
  return 'I ask at decision points.'
}

const STOP_WHY = { esc: 'You pressed Esc.', button: 'You selected End.', 'take-over': 'You took over.', stopped: 'You stopped it.', cancelled: 'You cancelled it.' }

/**
 * A failed run, or a stopped one with nothing to resume, starts again from the
 * same request. A run that made a project carries on that project, from its page.
 */
function StartAgain({ s }) {
  const host = getCopilotHost()
  const onProject = !!s.sprintId && host?.kind === 'sprint' && host.latest()?.id === s.sprintId
  if (s.sprintId && !onProject) {
    return <Button pzId="doit.summary.open-project" variant="primary" size="sm" to={`/sprints/${s.sprintId}`}>Open the project</Button>
  }
  const again = () => (s.sprintId || s.task === CONTINUE_TASK ? startContinue({ request: s.request }) : startDoIt({ request: s.request }))
  return <Button pzId="doit.summary.start-again" variant="primary" size="sm" icon={RotateCcw} onClick={again}>Start again</Button>
}

function Summary({ s, notice }) {
  const sum = summarize(s)
  const restartable = s.state === 'failed' || (s.state === 'stopped' && !sum.resumable && sum.notDone.length > 0)
  return (
    <Card title={s.state === 'completed' ? (s.mode === 'dry' ? 'Walk-through finished' : s.mode === 'unattended' ? 'Unattended run finished' : 'Done') : s.state === 'waiting' ? 'Waiting for you' : s.state === 'failed' ? 'Do it for me failed' : 'Do it for me stopped'}>
      {s.mode === 'unattended' && <p className="text-caption font-normal text-ink-soft">Everything this run made is pending your review{s.limitMessage ? `. ${s.limitMessage}` : ''}.</p>}
      {sum.queued.length > 0 && <p className="text-caption font-normal text-ink-soft">Decisions waiting for you: {sum.queued.map((x) => x.label).join('; ')}.</p>}
      {s.state === 'stopped' && <p className="text-caption font-normal text-ink-soft">{STOP_WHY[s.stopReason] ?? 'Stopped.'} .0 finished the step it was on and released control.</p>}
      {s.mode === 'dry' && <p className="text-caption font-normal text-ink-soft">Nothing was changed.</p>}
      <div className="flex flex-col gap-0.5 text-caption font-normal text-ink-soft">
        <p className="font-medium">Done ({sum.done.length})</p>
        <ul className="pl-4">{sum.done.map((x) => (
          <li key={x.id} className="flex items-center gap-2">
            <span className="flex-1">{x.label}</span>
            {x.undo && s.mode !== 'dry' && <Button pzId="doit.summary.undo" data-pz-entity-id={x.id} variant="tertiary" size="sm" onClick={() => undoStep(x.id)}>Undo</Button>}
          </li>
        ))}</ul>
        {sum.skipped.length > 0 && <><p className="font-medium">Skipped ({sum.skipped.length})</p><ul className="pl-4">{sum.skipped.map((x) => <li key={x.id}>{x.label}</li>)}</ul></>}
        {sum.notDone.length > 0 && <><p className="font-medium">Not done ({sum.notDone.length})</p><ul className="pl-4">{sum.notDone.map((x) => <li key={x.id}>{x.label}</li>)}</ul></>}
      </div>
      {notice && <p className="text-caption font-normal text-ink-soft" role="status">{notice}</p>}
      <div className="flex flex-wrap gap-2 pt-1">
        {sum.resumable && s.mode !== 'dry' && <Button pzId="doit.summary.resume" variant="primary" size="sm" onClick={() => resumeStored(s)}>Resume</Button>}
        {restartable && <StartAgain s={s} />}
        {s.state === 'waiting' && s.sprintId && <Button pzId="doit.summary.review" variant="primary" size="sm" to={`/sprints/${s.sprintId}?view=review`}>Open Review</Button>}
        {s.state === 'waiting' && <Button pzId="doit.summary.continue" variant="secondary" size="sm" onClick={continueWatched}>Continue, watched</Button>}
        {s.mode !== 'dry' && replayTour(s, manifest.components) && (
          <Button pzId="doit.summary.replay" variant="secondary" size="sm" icon={PlayCircle} onClick={() => replayRun(s)} title="Step through what .0 did, so you can do it yourself next time">Replay as a guided tour</Button>
        )}
        <Button pzId="doit.summary.close" variant="tertiary" size="sm" onClick={closeSummary}>Close</Button>
      </div>
    </Card>
  )
}

/** A stopped session saved on the open sprint, offered for resuming (DF-11). */
function StoredResume() {
  const host = getCopilotHost()
  const rec = host?.kind === 'sprint' ? [...(host.latest()?.copilotSessions ?? [])].reverse().find((x) => x?.state === 'stopped' && (x.steps ?? []).some((st) => st.status !== 'done' && st.status !== 'skipped')) : null
  if (!rec) return null
  const next = rec.steps.find((st) => st.status !== 'done' && st.status !== 'skipped')
  return (
    <div data-pz-control-ui="" className="flex items-center gap-2 rounded-md border border-copilot bg-copilot-tint px-3 py-2">
      <span className="flex-1 text-caption text-ink-soft">Do it for me stopped at “{next?.label}”.</span>
      <Button pzId="doit.resume" variant="secondary" size="sm" icon={Play} onClick={() => resumeStored(rec)}>Resume</Button>
    </div>
  )
}

export default function DoItPanel() {
  const [st, setSt] = useState(null)
  useEffect(() => subscribeDoIt(setSt), [])
  const s = st?.session
  const here = useRef(null)
  // Inline in the conversation (user, 2026-12-02): each new card scrolls into view.
  const stage = s ? `${s.state}|${s.round}|${st.tailoring}|${st.questions.length}|${s.cursor}` : ''
  useEffect(() => { if (stage) here.current?.scrollIntoView?.({ block: 'end', behavior: 'smooth' }) }, [stage])
  if (!s) return <StoredResume />
  const host = getCopilotHost()
  const waitingOnRun = s.steps[s.cursor]?.id === 'run-analysis' && s.steps[s.cursor]?.status === 'running' && host?.kind === 'sprint' && host.env?.running
  return (
    <div ref={here} data-pz-control-ui="" className="flex flex-col gap-3">
      {s.request && <p className="self-end rounded-md bg-subtle px-3 py-2 text-body text-ink">{s.request}</p>}
      {s.state === 'clarifying' && st.tailoring && (
        <Card title="Reading your request">
          <Generating label="Working out what to ask about this problem…" lines={2}
            action={<Button pzId="doit.tailor.skip" variant="tertiary" size="sm" onClick={skipTailoring}>Ask the usual questions</Button>} />
        </Card>
      )}
      {s.state === 'clarifying' && st.questions.length > 0 && <Questions key={s.round} s={s} questions={st.questions} prefill={st.prefill} />}
      {s.state === 'awaiting-approval' && s.plan && <Plan s={s} health={st.health} exclude={st.exclude} pre={st.preauth} mode={st.runMode} />}
      {(IN_CONTROL.has(s.state) || (st.showSummary && s.startedAt)) && <Progress s={s} />}
      {IN_CONTROL.has(s.state) && (
        <div className="flex flex-wrap items-center gap-2">
          {st.cursor.caption && s.state === 'running' && <p className="flex-1 text-caption font-normal text-ink-soft">{st.cursor.caption}</p>}
          {waitingOnRun && <Button pzId="doit.cancel-run" variant="destructive" size="sm" icon={Square} onClick={() => host.cancelRun()}>Cancel run</Button>}
          <div className="ml-auto inline-flex items-center gap-1 text-caption font-normal text-ink-soft">
            <span>Cursor</span>
            <div className="w-28">
              <SelectField pzId="doit.speed" size="sm" aria-label="Cursor" value={st.speed} onChange={(e) => setSpeed(e.target.value)}
                options={Object.keys(SPEEDS).map((k) => ({ value: k, label: k.charAt(0).toUpperCase() + k.slice(1) }))} />
            </div>
          </div>
        </div>
      )}
      {s.state === 'awaiting-gate' && <Gate key={`${s.cursor}-${s.steps[s.cursor]?.id}`} s={s} />}
      {s.state === 'paused' && <Pause s={s} />}
      {st.showSummary && !IN_CONTROL.has(s.state) && <Summary s={s} notice={st.notice} />}
    </div>
  )
}
