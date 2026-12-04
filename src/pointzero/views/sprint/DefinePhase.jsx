// src/pointzero/views/sprint/DefinePhase.jsx — phase 1: the problem, made clear
// and pressure-tested (PRD §6.1): problem statement, follow-up questions, the
// discovery interview, and intent-driven discovery.

import { PointIcon } from '../../design/components/Logo.jsx'
import { OriginChip, AIContent } from '../../design/components/Origin.jsx'
import { originOf } from '../../core/provenance.js'
import { markEdited } from '../../core/provenance.js'
import ReviewBadge from '../review/ReviewBadge.jsx'
import AttachmentsPanel from './AttachmentsPanel.jsx'
import InterviewAnswers from './InterviewAnswers.jsx'
import SprintPersonas from './SprintPersonas.jsx'
import ProblemFraming from './ProblemFraming.jsx'
import { useState } from 'react'
import { FileText, HelpCircle, MessageSquare, Compass, Pencil, Download, Archive, Mic, Bot } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextArea, TextField } from '../../design/components/Field.jsx'
import ChatMessage from '../../ui/Markdown.jsx'
import { Section, GeneratedField, GeneratedActions, SubBlock } from './parts.jsx'
import { Segmented } from '../../design/components/Misc.jsx'
import { interviewView } from '../../core/interviewAnswers.js'
import { DiscoveryExercise, DiscoveryFraming } from '../IntentDiscoveryView.jsx'
import { DISCOVERY_STAGES, parseIntentDiscovery, hasResearchContext, discoverySections, discoveryPreamble } from '../../core/intentDiscovery.js'
import { downloadDiscoveryHtml } from '../../core/intentDiscoveryExport.js'
import { downloadDiscoverySvg } from '../../core/intentDiscoverySvg.js'
import { buildProblemDiscoveryPayload, mdText } from '../../core/sprintDocs.js'
import { validateNewSprint } from '../../core/newSprint.js'
import { hasOutput } from '../../core/sprintFlow.js'
import { askCopilot } from '../../core/copilot/host.js'

function ProblemCard({ s }) {
  const { item } = s
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState('')
  const [statement, setStatement] = useState('')
  const check = validateNewSprint({ title, statement })

  async function saveEdit(andRun) {
    if (!check.ok) return
    const changed = [title.trim() !== (item.title ?? '') && 'title', statement.trim() !== (item.problemStatement ?? '') && 'problemStatement'].filter(Boolean)
    const next = { ...markEdited(item, changed), title: title.trim(), problemStatement: statement.trim(), updatedAt: new Date().toISOString() }
    await s.save(next)
    setEditing(false)
    if (andRun) s.run()
  }

  // Compact (user, 2026-12-03): by now the problem is set, so it is a short
  // strip: the label, the statement, its marks, and Improve and Edit beside it.
  if (!editing) {
    return (
      <section id="define-problem" aria-labelledby="define-problem-h"
        className="flex flex-wrap items-start gap-x-4 gap-y-2 rounded-md border border-line px-5 py-3">
        <h2 id="define-problem-h" className="flex shrink-0 items-center gap-2 pt-0.5 text-body font-semibold text-heading">
          <FileText size={16} strokeWidth={1.5} className="text-primary" aria-hidden="true" />Problem
        </h2>
        <p className="min-w-[16rem] flex-1 whitespace-pre-wrap text-body text-ink" data-pz-review-target="problemStatement">
          {item.problemStatement || 'No problem statement yet. Select Edit to add one.'}
        </p>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <ReviewBadge item={item} target="problemStatement" />
          <OriginChip origin={originOf(item, 'problemStatement')} />
          {!s.running && (
            <>
              <Button pzId="define.problem.improve" variant="tertiary" size="sm" icon={PointIcon} onClick={() => askCopilot('/improve')}>Improve with Agent .0</Button>
              <Button pzId="define.problem.edit" variant="tertiary" size="sm" icon={Pencil} onClick={() => { setTitle(item.title ?? ''); setStatement(item.problemStatement ?? ''); setEditing(true) }}>
                Edit
              </Button>
            </>
          )}
        </div>
      </section>
    )
  }

  return (
    <Section
      id="define-problem"
      title="Problem"
      icon={FileText}
    >
      {editing ? (
        <div className="flex flex-col gap-3">
          <TextField pzId="define.problem.title" label="Title" required value={title} onChange={(e) => setTitle(e.target.value)} error={check.errors.title} />
          <TextArea pzId="define.problem.statement" label="Problem statement" required rows={6} value={statement} onChange={(e) => setStatement(e.target.value)} error={check.errors.statement} />
          <div className="flex flex-wrap items-center gap-2">
            <Button pzId="define.problem.save" variant="secondary" size="sm" disabled={!check.ok} onClick={() => saveEdit(false)}>Save</Button>
            {hasOutput(item) && <Button pzId="define.problem.save-run" variant="tertiary" size="sm" disabled={!check.ok || s.running} onClick={() => saveEdit(true)}>Save and re-run the analysis</Button>}
            <Button pzId="define.problem.cancel" variant="tertiary" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <>
          <ReviewBadge item={item} target="problemStatement" />
          <OriginChip origin={originOf(item, 'problemStatement')} />
          <AIContent origin={originOf(item, 'problemStatement')}>
            <p className="whitespace-pre-wrap text-body text-ink" data-pz-review-target="problemStatement">{item.problemStatement || 'No problem statement yet. Select Edit to add one.'}</p>
          </AIContent>
        </>
      )}
    </Section>
  )
}

function IntentDiscovery({ s }) {
  const { item } = s
  const busy = s.generating === 'intentDiscovery'
  return (
    <>
      <GeneratedField
        pzId="define.intent.generate"
        origin={originOf(item, 'intentDiscovery')}
        title="Intent-driven discovery"
        icon={Compass}
        description="Treats the idea as a proposed solution, not a confirmed problem: finds the intent beneath it, the boundaries that must hold, and what the solution sets in motion over 6 to 18 months. The analysis reads its reframed request and guardrails."
        value={item.intentDiscovery ?? ''}
        onChange={(v) => s.editField('intentDiscovery', v)}
        onGenerate={s.generateIntentDiscovery}
        onStop={s.stopGenerating}
        generating={busy}
        busyText={s.discoveryStep ? `Step ${s.discoveryStep.n} of ${s.discoveryStep.of}: ${s.discoveryStep.label}…` : 'Loading the model; the first words can take about 30 seconds…'}
        generateLabel={`Run discovery (${DISCOVERY_STAGES.length} steps)`}
        placeholder="Run discovery, or paste your own analysis."
        disabled={!!s.generating && !busy}
        rows={14}
        // Once it is written the raw text is hidden (user, 2026-12-03): the
        // formatted result shows, with an edit icon that opens the text box.
        readFirst
        readAsDocument
        summary="Discovery is done. The results are laid out below."
        extraActions={item.intentDiscovery?.trim() && !busy && (
          <>
            <Button pzId="define.intent.download-html" variant="tertiary" size="sm" icon={Download} onClick={() => downloadDiscoveryHtml(item, item.intentDiscovery)}>HTML</Button>
            <Button pzId="define.intent.download-svg" variant="tertiary" size="sm" icon={Download} onClick={() => downloadDiscoverySvg(item, item.intentDiscovery)}>SVG</Button>
          </>
        )}
      />
      {!hasResearchContext(item) && !item.intentDiscovery && (
        <p className="rounded-md border border-park-accent bg-park-tint px-3 py-2 text-caption font-normal text-ink-soft">
          No competitive research or interview on file yet. Discovery will run on the problem alone; both make it sharper.
        </p>
      )}
      {!busy && <DiscoveryResults md={item.intentDiscovery ?? ''} />}
    </>
  )
}

/**
 * The discovery results in tabs (user, 2026-12-04: "make sure that the intent
 * discovery results are tabbed"): what the analysis reads, the request and
 * assumptions, then each exercise. One card, one tab open at a time.
 */
function DiscoveryResults({ md }) {
  const parsed = parseIntentDiscovery(md)
  const framing = discoveryPreamble(md)
  const exercises = discoverySections(md)
  const reads = !!parsed && !!(parsed.coreIntent || parsed.antiGoalPairs.length || parsed.reframedRequest)
  const tabs = [
    reads && { id: 'reads', label: 'What the analysis reads' },
    framing.length > 0 && { id: 'framing', label: 'Request and assumptions' },
    ...exercises.map((e) => ({ id: e.id, label: `${e.n}. ${e.title}` })),
  ].filter(Boolean)
  const [tab, setTab] = useState(null)
  if (!tabs.length) return null
  const cur = tabs.some((t) => t.id === tab) ? tab : tabs[0].id
  const move = (e, i) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = tabs[(i + step + tabs.length) % tabs.length].id
    setTab(next)
    document.getElementById(`discovery-tab-${next}`)?.focus()
  }
  const exercise = exercises.find((e) => e.id === cur)
  return (
    <Section title="Discovery results" icon={Compass} id="define-discovery-results">
      <div role="tablist" aria-label="Discovery results" className="flex flex-wrap gap-1 border-b border-line">
        {tabs.map((t, i) => {
          const on = t.id === cur
          return (
            <button key={t.id} id={`discovery-tab-${t.id}`} type="button" role="tab" aria-selected={on} aria-controls="discovery-tabpanel"
              tabIndex={on ? 0 : -1} data-pz-id="define.intent.tab" data-pz-entity-id={t.id}
              onClick={() => setTab(t.id)} onKeyDown={(e) => move(e, i)}
              className={`-mb-px inline-flex h-10 items-center rounded-t-sm border-b-2 px-3 text-body transition-[background-color,border-color,color] duration-150 ease-out-soft ${on ? 'border-primary bg-page font-medium text-ink' : 'border-transparent text-ink hover:border-ink-muted hover:bg-canvas'}`}>
              {t.label}
            </button>
          )
        })}
      </div>
      <div id="discovery-tabpanel" role="tabpanel" aria-labelledby={`discovery-tab-${cur}`} tabIndex={0} className="flex flex-col gap-4 pt-2 outline-none focus-visible:ring-2 focus-visible:ring-focus">
        {cur === 'reads' && <DiscoveryReads parsed={parsed} />}
        {cur === 'framing' && <DiscoveryFraming sections={framing} />}
        {exercise && <DiscoveryExercise section={exercise} />}
      </div>
    </Section>
  )
}

/** What the analysis takes from discovery: the reframed request and the guardrails. */
function DiscoveryReads({ parsed }) {
  return (
    <>
      <p className="max-w-[80ch] text-body text-ink">The reframed request and the guardrails become the starting constraints for ideation, feasibility and the report.</p>
          {parsed.coreIntent && <div><h3 className="text-caption text-ink-soft">Core intent</h3><p className="text-body text-ink">{mdText(parsed.coreIntent)}</p></div>}
          {parsed.reframedRequest && <div><h3 className="text-caption text-ink-soft">Reframed request</h3><p className="text-body text-ink">{mdText(parsed.reframedRequest)}</p></div>}
          {parsed.antiGoalPairs.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="text-caption text-ink-soft">Anti-goals and their guardrails ({parsed.antiGoalPairs.length})</h3>
              {parsed.antiGoalPairs.map((a, i) => (
                <div key={i} className="grid overflow-hidden rounded-md border border-line md:grid-cols-2">
                  <div className="border-b border-line bg-drop-tint/35 px-3 py-2 md:border-b-0 md:border-r">
                    <div className="text-caption text-ink-soft">{a.n && /^AG-/i.test(a.n) ? a.n : `AG-${i + 1}`}: must not happen</div>
                    <p className="text-body text-ink">{mdText(a.antiGoal)}</p>
                  </div>
                  <div className="px-3 py-2">
                    <div className="text-caption text-ink-soft">Guardrail</div>
                    <p className="text-body text-ink">{mdText(a.guardrail)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
          {parsed.openQuestions.length > 0 && (
            <div><h3 className="text-caption text-ink-soft">Still unanswered</h3>
              <ul className="list-disc pl-5 text-body text-ink">{parsed.openQuestions.map((q, i) => <li key={i}>{mdText(q)}</li>)}</ul>
            </div>
          )}
    </>
  )
}

/**
 * Follow-up questions, the live interview answers and the simulated answers
 * in one card (user, 2026-12-02): the questions first, then the answers, with
 * a switch between what a real person said and what PointZero infers.
 */
function QuestionsAndAnswers({ s }) {
  const { item } = s
  const questions = item.followUpQuestions ?? ''
  const live = interviewView(item)
  const [mode, setMode] = useState(() => (live.answered > 0 || !String(item.problemDiscovery ?? '').trim() ? 'live' : 'simulated'))
  const simulate = () => s.generate('problemDiscovery', buildProblemDiscoveryPayload({ ...item, followUpQuestions: questions }))
  const [editingQuestions, setEditingQuestions] = useState(false)
  // The framing first when there is none yet (user, 2026-12-04).
  const generateQuestions = () => s.generateQuestions()
  const questionsDisabled = !item.problemStatement || s.running || (!!s.generating && s.generating !== 'followUpQuestions')
  // Each question is shown once (user, 2026-12-03): when the answers below
  // already list them, the questions block is a line with Edit, not the list again.
  const count = live.rows.length || questions.split('\n').filter((l) => /^\s*\d+[.)]\s/.test(l)).length
  const n = `${count} ${count === 1 ? 'question' : 'questions'}`
  const questionsBelow = mode === 'live' ? (live.rows.length ? `${n}. Each is listed below with its answer box.` : null)
    : String(item.problemDiscovery ?? '').trim() ? `${n}. Each is shown below with its answer. Add or edit to change the questions.` : null
  // One order in both modes (user, 2026-12-03: "Why is the layout changing?"):
  // the Live interview / Simulated switch first, then the action, then the status.
  const switcher = (
    <>
      <Segmented pzId="define.answers.mode" label="Whose answers" value={mode} onChange={setMode}
        options={[{ value: 'live', label: 'Live interview', icon: Mic }, { value: 'simulated', label: 'Simulated', icon: Bot }]} />
      {/* In Live interview too (user, 2026-12-02): the simulated answers are one click away. */}
      {mode === 'live' && (
        <Button pzId="define.answers.simulate" variant="primary" size="sm" icon={PointIcon}
          disabled={!questions.trim() || !!s.generating}
          onClick={() => { setMode('simulated'); simulate() }}>
          Answer as the target user
        </Button>
      )}
    </>
  )
  return (
    <Section
      id="define-interview"
      title="Target user questionnaire"
      // One title bar (user, 2026-12-03: "move this to the title bar"): the
      // questions' own controls first (who wrote them, Add or edit, Regenerate),
      // a divider, then whose answers and Answer as the target user.
      actions={(
        <>
          <GeneratedActions pzId="define.questions.generate" value={questions} origin={originOf(item, 'followUpQuestions')}
            generating={s.generating === 'followUpQuestions'} disabled={questionsDisabled} onGenerate={generateQuestions}
            generateLabel="Generate questions" editLabel="Add or edit" readFirst editing={editingQuestions} onEditing={setEditingQuestions} />
          {questions.trim() && <span aria-hidden="true" className="mx-1 h-6 w-px bg-line" />}
          {questions.trim() && switcher}
        </>
      )}
      icon={HelpCircle}
      description="The questions to answer before designing anything, then the answers: what a real person told you in an interview, or what PointZero infers the target user would say."
    >
      <GeneratedField
        bare
        pzId="define.questions.generate"
        origin={originOf(item, 'followUpQuestions')}
        title="Follow-up questions"
        headless             // its buttons are in the card's title bar; no heading of its own (user, 2026-12-03)
        editing={editingQuestions}
        onEditing={setEditingQuestions}
        value={questions}
        onChange={(v) => s.editField('followUpQuestions', v)}
        onGenerate={generateQuestions}
        onStop={s.stopGenerating}
        generating={s.generating === 'followUpQuestions'}
        busyText={questions ? 'Writing…' : 'Loading the model; the first words can take about 30 seconds…'}
        generateLabel="Generate questions"
        placeholder="Write your own questions, or generate them."
        disabled={questionsDisabled}
        rows={6}
        reviewTarget="followUpQuestions"
        readFirst            // formatted, Edit opens the text (user, 2026-12-03)
        editLabel="Add or edit"   // the questions can be added to as well (user, 2026-12-03)
        summary={questionsBelow}
        previewColumns       // two columns (user, 2026-12-02)
        badge={<ReviewBadge item={item} target="followUpQuestions" />}
      />

      <div className="border-t border-line pt-5">
        {!questions.trim() ? (
          <SubBlock title="Answers" icon={MessageSquare} description="Write or generate the questions first; the answers go under them." />
        ) : mode === 'live' ? (
          live.rows.length ? <InterviewAnswers s={s} />
            : <SubBlock title="Answers" icon={MessageSquare} description="Number the questions (1., 2., …) to get an answer box under each one." />
        ) : (
          <GeneratedField
            bare
            pzId="define.interview.generate"
            origin={originOf(item, 'problemDiscovery')}
            title="Answers"
            icon={MessageSquare}
            // The switch sits beside the card title (user, 2026-12-03).
            description="The answers as the target user would give them. PointZero answers in the user's voice, so they are its inference, not evidence; write them from real interviews if you have them. The analysis unlocks once there are answers, live or simulated, and reads both; live answers outweigh these."
            value={item.problemDiscovery ?? ''}
            onChange={(v) => s.editField('problemDiscovery', v)}
            onGenerate={simulate}
            onStop={s.stopGenerating}
            generating={s.generating === 'problemDiscovery'}
            busyText="Interviewing…"
            generateLabel="Answer as the target user"
            regenerateLabel="Answer again"
            placeholder="Write the answers here, question by question."
            disabled={!questions.trim() || (!!s.generating && s.generating !== 'problemDiscovery')}
            rows={10}
            readFirst            // two columns, Edit opens the text box (user, 2026-12-03)
            reviewTarget="problemDiscovery"
            badge={<ReviewBadge item={item} target="problemDiscovery" />}
          />
        )}
      </div>
    </Section>
  )
}

export default function DefinePhase({ s }) {
  const { item } = s
  return (
    <div className="flex flex-col gap-8">
      {item.legacy && (
        <Section title="Imported from the previous release" icon={Archive} description="This project was run before the six-stage analysis. Run the analysis to rebuild every stage.">
          {item.legacy.markdownOutput && <div className="rounded-md border border-line p-4"><ChatMessage content={item.legacy.markdownOutput} /></div>}
        </Section>
      )}

      <ProblemCard s={s} />

      {/* The framing, moved from Analyse to sit with the earlier steps (user, 2026-12-03). */}
      <ProblemFraming s={s} />

      <QuestionsAndAnswers s={s} />

      {/* Intent-driven discovery before Upload documents (user, 2026-12-03). */}
      <IntentDiscovery s={s} />

      {/* Personas with their empathy maps (user, 2026-12-03). */}
      <SprintPersonas s={s} />

      <AttachmentsPanel s={s} />
    </div>
  )
}
