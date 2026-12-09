// src/pointzero/views/sprint/DefinePhase.jsx — phase 1: the problem, made clear
// and pressure-tested (PRD §6.1): problem statement, follow-up questions, the
// discovery interview, and intent-driven discovery.

import { PointIcon } from '../../design/components/Logo.jsx'
import { OriginChip, AIContent } from '../../design/components/Origin.jsx'
import { originOf, isAI } from '../../core/provenance.js'
import { needsRewrite } from '../../core/questionRewrite.js'
import { markEdited } from '../../core/provenance.js'
import ReviewBadge from '../review/ReviewBadge.jsx'
import AttachmentsPanel from './AttachmentsPanel.jsx'
import InterviewAnswers from './InterviewAnswers.jsx'
import SprintPersonas from './SprintPersonas.jsx'
import ProblemFraming from './ProblemFraming.jsx'
import ProblemFirst from './ProblemFirst.jsx'
import { EDIT_PROBLEM_EVENT, takeProblemEdit } from './problemEditor.js'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FileText, HelpCircle, MessageSquare, Compass, Pencil, Download, Archive, Mic, Bot, Target, Users, Crosshair, Cog, Flag, Info, ShieldCheck, Check, Trash2, Plus, AlertTriangle, ArrowRight, Play } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import CopyButton from '../../ui/CopyButton.jsx'
import { TextArea, TextField } from '../../design/components/Field.jsx'
import ChatMessage from '../../ui/Markdown.jsx'
import { SectionLook } from './sectionLook.js'
import { TrayCard } from '../../design/components/TrayPanel.jsx'
import { Section, GeneratedField, GeneratedActions, SubBlock } from './parts.jsx'
import { Segmented } from '../../design/components/Misc.jsx'
import { interviewView } from '../../core/interviewAnswers.js'
import { DiscoveryExercise, DiscoveryFraming } from '../IntentDiscoveryView.jsx'
import { DISCOVERY_STAGES, parseIntentDiscovery, hasResearchContext, discoverySections, discoveryPreamble, parseIntents, formatIntents, withIntents } from '../../core/intentDiscovery.js'
import { downloadDiscoveryHtml } from '../../core/intentDiscoveryExport.js'
import { downloadDiscoverySvg } from '../../core/intentDiscoverySvg.js'
import { buildProblemDiscoveryBatches, mdText } from '../../core/sprintDocs.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { validateNewSprint, problemLength } from '../../core/newSprint.js'
import { hasOutput, discoveryDone } from '../../core/sprintFlow.js'
import { isClientProject } from '../../core/clientDiscovery.js'
import { askCopilot } from '../../core/copilot/host.js'

/** The word count under the statement box, with the model's comfortable limit. */
function lengthHint(text) {
  const { words, limit, tooLong } = problemLength(text)
  return tooLong ? `${words.toLocaleString()} words. Aim for under ${limit}: the local model reads a short statement well.` : `${words.toLocaleString()} of about ${limit} words.`
}

/**
 * A pasted document is not a problem statement (UX review F2, 2026-12-07):
 * past the limit the analysis crowds out its own answer and stages fail.
 */
function ProblemTooLong({ text, onEdit }) {
  const { words, limit, tooLong } = problemLength(text)
  if (!tooLong) return null
  return (
    <div role="status" data-pz-id="define.problem.too-long" className="mb-3 flex flex-col gap-3 rounded-md border border-park-accent bg-park-tint p-4">
      <p className="flex items-start gap-2 text-body font-semibold text-heading">
        <AlertTriangle size={18} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-park-accent" aria-hidden="true" />
        This problem statement is {words.toLocaleString()} words, more than the model reads well (about {limit}).
      </p>
      <p className="text-body text-ink">
        A long statement leaves the analysis little room, and stages stop part-way. Keep the full document as an uploaded file, where Agent .0 still reads it, and write three to five sentences here.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button pzId="define.problem.too-long.edit" variant="secondary" size="sm" icon={Pencil} onClick={onEdit}>Shorten the statement</Button>
        <Button pzId="define.problem.too-long.improve" variant="agent" size="sm" icon={PointIcon} onClick={() => askCopilot('/improve')}>Ask Agent .0 to shorten it</Button>
      </div>
    </div>
  )
}

function ProblemCard({ s, heading = 'Problem discovery' }) {
  const { item } = s
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState('')
  const [statement, setStatement] = useState('')
  const check = validateNewSprint({ title, statement })
  const startEdit = () => { setTitle(item.title ?? ''); setStatement(item.problemStatement ?? ''); setEditing(true) }
  // "Write the problem statement" elsewhere in Problem definition opens the editor here (problemEditor.js).
  useEffect(() => {
    const open = () => {
      takeProblemEdit()
      setTitle(item.title ?? ''); setStatement(item.problemStatement ?? ''); setEditing(true)
      setTimeout(() => document.getElementById('define-problem')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 50)
    }
    // Asked for from another page (Write the problem statement): open on arrival.
    if (takeProblemEdit()) open()
    window.addEventListener(EDIT_PROBLEM_EVENT, open)
    return () => window.removeEventListener(EDIT_PROBLEM_EVENT, open)
  }, [item.title, item.problemStatement])

  async function saveEdit(andRun) {
    if (!check.ok) return
    const changed = [title.trim() !== (item.title ?? '') && 'title', statement.trim() !== (item.problemStatement ?? '') && 'problemStatement'].filter(Boolean)
    const next = { ...markEdited(item, changed), title: title.trim(), problemStatement: statement.trim(), updatedAt: new Date().toISOString() }
    await s.save(next)
    setEditing(false)
    if (andRun) s.run()
  }

  // A panel (user, 2026-12-06 mockup): the marks, Improve and Edit on its
  // header; one white card per block of the statement, split where the writer
  // drew a dashed line, a later block's first line its heading.
  if (!editing) {
    const blocks = (item.problemStatement || '').split(/\n\s*-{3,}\s*\n/).map((b) => b.trim()).filter(Boolean)
    const actions = (
      <>
        <ReviewBadge item={item} target="problemStatement" />
        <OriginChip origin={originOf(item, 'problemStatement')} />
        {!s.running && (
          <>
            <Button pzId="define.problem.improve" variant="agent" size="sm" icon={PointIcon} onClick={() => askCopilot('/improve')}>Improve with Agent .0</Button>
            <Button pzId="define.problem.edit" variant="tertiary" size="sm" icon={Pencil} onClick={startEdit}>
              Edit
            </Button>
          </>
        )}
      </>
    )
    return (
      <Section id="define-problem" title={heading} actions={actions} cards>
        <ProblemTooLong text={item.problemStatement} onEdit={startEdit} />
        {/* Two columns on wide screens (user, 2026-12-06); a lone card spans both. */}
        <div className="grid grid-cols-1 items-stretch gap-3 xl:grid-cols-2" data-pz-review-target="problemStatement">
          {(blocks.length ? blocks : ['No problem statement yet. Select Edit to add one.']).map((b, i, all) => {
            const [head, ...rest] = b.split('\n')
            const titled = i > 0 && rest.length > 0
            return (
              <TrayCard key={i} className={all.length === 1 || (all.length % 2 === 1 && i === all.length - 1) ? 'xl:col-span-2' : ''}>
                {titled && <h3 className="text-h2 text-title">{head.replace(/:\s*$/, '')}</h3>}
                <Formatted text={titled ? rest.join('\n').trim() : b} />
              </TrayCard>
            )
          })}
        </div>
      </Section>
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
          <TextArea pzId="define.problem.statement" label="Problem statement" required rows={6} value={statement} onChange={(e) => setStatement(e.target.value)} error={check.errors.statement}
            hint={lengthHint(statement)} />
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

function IntentDiscovery({ s, onInterview }) {
  const { item } = s
  const busy = s.generating === 'intentDiscovery'
  // Competitors is a result tab in Analyze, so it opens once Analyze does.
  const analyseOpen = discoveryDone(item) || hasOutput(item)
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
        // Each with the place that adds it (user, 2026-12-08: never a dead end).
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-park-accent bg-park-tint px-3 py-2">
          <p className="text-caption font-normal text-ink-soft">
            No competitive research or interview on file yet. Discovery will run on the problem alone; both make it sharper.
          </p>
          <Button pzId="define.intent.go-interview" variant="tertiary" size="sm" iconRight={ArrowRight} onClick={onInterview}>Go to User interview</Button>
          {analyseOpen && (
            <Button pzId="define.intent.go-competitors" variant="tertiary" size="sm" iconRight={ArrowRight} to={`/sprints/${item.id}?phase=analyse&tab=competitors`}>Go to Competitors</Button>
          )}
        </div>
      )}
      {!busy && <DiscoveryResults md={item.intentDiscovery ?? ''} s={s} />}
    </>
  )
}

/**
 * The discovery results in tabs (user, 2026-12-04: "make sure that the intent
 * discovery results are tabbed"): what the analysis reads, the request and
 * assumptions, then each exercise. One card, one tab open at a time.
 */
function DiscoveryResults({ md, s }) {
  const parsed = parseIntentDiscovery(md)
  const framing = discoveryPreamble(md)
  const exercises = discoverySections(md)
  const intents = parseIntents(md)
  const reads = !!parsed && !!(parsed.coreIntent || parsed.antiGoalPairs.length || parsed.reframedRequest)
  const any = reads || framing.length > 0 || exercises.length > 0 || !!intents
  const tabs = [
    // Intents (user, 2026-12-04): first, and shown whenever there is a
    // discovery, with a way to draft them when this one was written before
    // the step existed.
    any && { id: 'intents', label: 'Intents' },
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
        {exercise && <DiscoveryExercise section={exercise} onRegenerate={s.generateIntentDiscovery} regenerateDisabled={!!s.generating} />}
        {cur === 'intents' && <DiscoveryIntents intents={intents} s={s} />}
      </div>
    </Section>
  )
}

/** The parts of one intent, in reading order (user, 2026-12-04: "elaborate the intent and provide additional context"). */
const INTENT_FIELDS = [
  ['statement', 'Intent statement', MessageSquare],
  ['context', 'Context', Info],
  ['who', 'Who it serves', Users],
  ['does', 'What the system should do', Cog],
  ['outcome', 'Expected outcome', Flag],
  ['guardrail', 'Guardrail', ShieldCheck],
]

/** Hover on a card you can edit (user, 2026-12-04: "add hover state"). */
const HOVER = 'transition-[border-color,box-shadow] duration-150 ease-out-soft hover:shadow-pop'

/** "a; b; c" as a list, one behaviour a line; a single sentence stays a paragraph. */
function IntentText({ text }) {
  const parts = String(text).split(/\s*;\s*/).map((t) => t.trim()).filter(Boolean)
  if (parts.length < 2) return <p className="text-body text-ink">{mdText(text)}</p>
  return <ul className="flex list-disc flex-col gap-2 pl-5 text-body text-ink">{parts.map((t, i) => <li key={i}>{mdText(t)}</li>)}</ul>
}

/**
 * An inline form for one part of the Intents tab: `fields` is
 * [{ key, label, value, short }]; short fields are one line. Save hands back
 * { key: value }; Escape cancels.
 */
function IntentEditor({ fields, onSave, onCancel, onRemove, removeLabel = 'Remove' }) {
  const [draft, setDraft] = useState(() => Object.fromEntries(fields.map((f) => [f.key, f.value ?? ''])))
  const set = (key) => (e) => setDraft((d) => ({ ...d, [key]: e.target.value }))
  const empty = fields.every((f) => !String(draft[f.key]).trim())
  return (
    <div data-pz-id="define.intent.edit" className="flex flex-col gap-4" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel() } }}>
      {fields.map((f) => (f.short
        ? <TextField key={f.key} pzId="define.intent.edit.name" label={f.label} value={draft[f.key]} onChange={set(f.key)} autoFocus={f === fields[0]} />
        : <TextArea key={f.key} pzId="define.intent.edit.text" label={f.label} rows={3} value={draft[f.key]} onChange={set(f.key)} autoFocus={f === fields[0]} />))}
      <div className="flex flex-wrap items-center gap-2">
        <Button pzId="define.intent.edit.save" variant="secondary" size="sm" icon={Check} disabled={empty} onClick={() => onSave(draft)}>Save</Button>
        <Button pzId="define.intent.edit.cancel" variant="tertiary" size="sm" onClick={onCancel}>Cancel</Button>
        {onRemove && <Button pzId="define.intent.edit.remove" variant="tertiary" size="sm" icon={Trash2} className="ml-auto" onClick={onRemove}>{removeLabel}</Button>}
      </div>
    </div>
  )
}

/** The pencil that opens an editor; double-clicking the card does the same. */
function EditIcon({ pzId, label, onClick, disabled }) {
  return <Button pzId={pzId} variant="tertiary" size="icon" icon={Pencil} aria-label={label} title={label} disabled={disabled} onClick={onClick} />
}

/**
 * The Intents tab (user, 2026-12-04): the business problem, the target users,
 * then each intent with its statement, context, who it serves, what the
 * system should do, the expected outcome and its guardrail. Roomy: each part
 * of a card is set apart by space and a rule. Every part can be edited on the
 * page, and target users added (user, 2026-12-04); edits are saved into the
 * discovery's "## Intents" section and marked as yours.
 */
function DiscoveryIntents({ intents, s }) {
  // What is open for editing: 'problem', 'user:3', 'user:new' or 'intent:2'.
  const [editing, setEditing] = useState(null)
  const locked = !!s.generating || s.running
  const open = (key) => { if (!locked) setEditing(key) }
  const save = async (next) => {
    const item = s.latest.current
    const md = withIntents(item.intentDiscovery ?? '', formatIntents(next))
    await s.save({ ...markEdited(item, ['intentDiscovery']), intentDiscovery: md, updatedAt: new Date().toISOString() })
    setEditing(null)
  }
  const users = intents?.users ?? []
  const list = intents?.intents ?? []
  const base = { problem: intents?.problem ?? '', users, intents: list }
  const replace = (arr, i, v) => (v == null ? arr.filter((_, j) => j !== i) : arr.map((x, j) => (j === i ? v : x)))
  // Intents drafted before the fuller format have no context; offer to redraft them.
  const thin = !!list.length && list.every((it) => !it.context && !it.who && !it.guardrail)
  // Failures show in the discovery field's own error line (useSprint sets it).
  const action = (
    <Button pzId="define.intent.draft-intents" variant="agent" size="sm" icon={PointIcon}
      disabled={locked} onClick={() => s.generateDiscoveryIntents()}>
      {intents ? 'Redraft intents' : 'Draft intents with Agent .0'}
    </Button>
  )
  if (!intents) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="max-w-[80ch] text-body text-ink">This discovery was written before the intents step. Agent .0 can draft them from the analysis above: the business problem, the target users, and what the system should do for each intent.</p>
        {action}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-10 pt-2">
      {thin && (
        <div className="flex flex-wrap items-center gap-4 rounded-md border border-line bg-canvas px-5 py-4">
          <p className="min-w-[16rem] flex-1 text-body text-ink">These intents were drafted before they carried context. Redraft them to add why each matters, who it serves and the guardrail it must keep.</p>
          {action}
        </div>
      )}

      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <h3 className="flex items-center gap-2 text-h3 text-heading"><Target size={20} strokeWidth={1.5} className="text-primary" aria-hidden="true" />Business problem</h3>
          {editing !== 'problem' && <EditIcon pzId="define.intent.problem.edit" label="Edit the business problem" disabled={locked} onClick={() => open('problem')} />}
        </div>
        {editing === 'problem'
          ? <div className="max-w-[80ch]"><IntentEditor fields={[{ key: 'problem', label: 'Business problem', value: base.problem }]}
              onSave={(d) => save({ ...base, problem: d.problem })} onCancel={() => setEditing(null)} /></div>
          : <p className="max-w-[80ch] text-body text-ink" onDoubleClick={() => open('problem')}>{base.problem ? mdText(base.problem) : 'No business problem yet. Select the pencil to write one.'}</p>}
      </div>

      <div className="flex flex-col gap-4">
        <h3 className="flex items-center gap-2 text-h3 text-heading"><Users size={20} strokeWidth={1.5} className="text-primary" aria-hidden="true" />Target users ({users.length})</h3>
        <ul className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(280px,1fr))]">
          {users.map((u, i) => (
            <li key={i} className={`flex flex-col gap-2 rounded-md border border-line bg-page px-5 py-4 ${editing === `user:${i}` ? '' : `${HOVER} hover:border-ink-muted`}`}
              onDoubleClick={() => editing !== `user:${i}` && open(`user:${i}`)}>
              {editing === `user:${i}` ? (
                <IntentEditor fields={[{ key: 'name', label: 'User group', value: u.name, short: true }, { key: 'text', label: 'Their situation', value: u.text }]}
                  onSave={(d) => save({ ...base, users: replace(users, i, { name: d.name.trim(), text: d.text.trim() }) })}
                  onCancel={() => setEditing(null)} onRemove={() => save({ ...base, users: replace(users, i, null) })} removeLabel="Remove user" />
              ) : (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div className="pt-1 text-body font-semibold text-ink">{u.name || 'Target user'}</div>
                    <EditIcon pzId="define.intent.user.edit" label={`Edit ${u.name || 'this user'}`} disabled={locked} onClick={() => open(`user:${i}`)} />
                  </div>
                  {u.text && <p className="text-body text-ink">{mdText(u.text)}</p>}
                </>
              )}
            </li>
          ))}
          {editing === 'user:new' ? (
            <li className="flex flex-col gap-2 rounded-md border border-primary bg-page px-5 py-4">
              <IntentEditor fields={[{ key: 'name', label: 'User group', value: '', short: true }, { key: 'text', label: 'Their situation', value: '' }]}
                onSave={(d) => save({ ...base, users: [...users, { name: d.name.trim(), text: d.text.trim() }] })} onCancel={() => setEditing(null)} />
            </li>
          ) : (
            <li className="flex">
              <button type="button" data-pz-id="define.intent.user.add" disabled={locked} onClick={() => open('user:new')}
                className="flex min-h-24 flex-1 items-center justify-center gap-2 rounded-md border border-dashed border-primary px-5 py-4 text-body font-semibold text-primary transition-[border-color,background-color] duration-150 ease-out-soft hover:border-primary hover:bg-primary-tint disabled:cursor-not-allowed disabled:text-ink-muted disabled:border-line disabled:hover:border-line disabled:hover:bg-transparent">
                <Plus size={18} strokeWidth={1.5} aria-hidden="true" />Add target user
              </button>
            </li>
          )}
        </ul>
      </div>

      {(
        <div className="flex flex-col gap-4">
          <h3 className="flex items-center gap-2 text-h3 text-heading"><Crosshair size={20} strokeWidth={1.5} className="text-primary" aria-hidden="true" />Intents ({list.length})</h3>
          <ol className="grid gap-6 lg:grid-cols-2 2xl:grid-cols-3">
            {list.map((it, i) => {
              const fields = INTENT_FIELDS.filter(([key]) => it[key])
              const title = `Intent ${i + 1}${it.name ? `: ${it.name}` : ''}`
              if (editing === `intent:${i}`) {
                return (
                  <li key={i} className="flex flex-col gap-4 rounded-md border border-t-2 border-primary bg-page px-6 py-5">
                    <h4 className="text-lead text-heading">Edit intent {i + 1}</h4>
                    <IntentEditor
                      fields={[{ key: 'name', label: 'Name', value: it.name, short: true }, ...INTENT_FIELDS.map(([key, label]) => ({ key, label, value: it[key] }))]}
                      onSave={(d) => save({ ...base, intents: replace(list, i, { ...it, ...d }) })}
                      onCancel={() => setEditing(null)} onRemove={() => save({ ...base, intents: replace(list, i, null) })} removeLabel="Remove intent" />
                  </li>
                )
              }
              return (
                <li key={i} data-pz-copy onDoubleClick={() => open(`intent:${i}`)}
                  className={`flex flex-col rounded-md border border-t-2 border-line border-t-primary bg-page px-6 py-5 ${HOVER} hover:border-x-ink-muted hover:border-b-ink-muted`}>
                  <div className="flex items-center justify-between gap-3 pb-4">
                    <h4 className="text-lead text-heading">{title}</h4>
                    <div className="flex shrink-0 items-center gap-1">
                      <EditIcon pzId="define.intent.card.edit" label={`Edit intent ${i + 1}`} disabled={locked} onClick={() => open(`intent:${i}`)} />
                      <CopyButton pzId="define.intent.copy" label={`Copy intent ${i + 1}`}
                        text={[title, ...fields.map(([key, label]) => `${label}: ${it[key]}`)].join('\n')} />
                    </div>
                  </div>
                  {fields.map(([key, label, Icon]) => (
                    <div key={key} className="flex flex-col gap-2 border-t border-line py-4 last:pb-0">
                      <div className="flex items-center gap-2 text-caption text-ink-soft"><Icon size={16} strokeWidth={1.5} aria-hidden="true" />{label}</div>
                      <IntentText text={it[key]} />
                    </div>
                  ))}
                </li>
              )
            })}
            {/* Add intent (user, 2026-12-04: "allow users to add additional intents"). */}
            {editing === 'intent:new' ? (
              <li className="flex flex-col gap-4 rounded-md border border-t-2 border-primary bg-page px-6 py-5">
                <h4 className="text-lead text-heading">New intent {list.length + 1}</h4>
                <IntentEditor
                  fields={[{ key: 'name', label: 'Name', value: '', short: true }, ...INTENT_FIELDS.map(([key, label]) => ({ key, label, value: '' }))]}
                  onSave={(d) => save({ ...base, intents: [...list, { ...d }] })} onCancel={() => setEditing(null)} />
              </li>
            ) : (
              <li className="flex self-start">
                {/* A compact tile at the top of its row, not the height of the tallest card (user, 2026-12-04). */}
                <button type="button" data-pz-id="define.intent.card.add" disabled={locked} onClick={() => open('intent:new')}
                  className="flex h-24 flex-1 items-center justify-center gap-2 rounded-md border border-dashed border-primary px-6 py-5 text-body font-semibold text-primary transition-[border-color,background-color] duration-150 ease-out-soft hover:border-primary hover:bg-primary-tint disabled:cursor-not-allowed disabled:text-ink-muted disabled:border-line disabled:hover:border-line disabled:hover:bg-transparent">
                  <Plus size={18} strokeWidth={1.5} aria-hidden="true" />Add intent
                </button>
              </li>
            )}
          </ol>
        </div>
      )}
      {!thin && <div>{action}</div>}
    </div>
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
                <div key={i} className="grid overflow-hidden rounded-md border border-line md:grid-cols-2 bg-page">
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
// Also the User interview tab of CX & UX research in a client project (user, 2026-12-08).
export function QuestionsAndAnswers({ s }) {
  const { item } = s
  const questions = item.followUpQuestions ?? ''
  const live = interviewView(item)
  const [mode, setMode] = useState(() => (live.answered > 0 || !String(item.problemDiscovery ?? '').trim() ? 'live' : 'simulated'))
  // Every item a question first, then every question answered, 20 per call (user, 2026-12-07).
  const simulate = async () => {
    await s.rewriteQuestions()
    const now = s.latest.current
    return s.generate('problemDiscovery', buildProblemDiscoveryBatches(now, { numCtx: OLLAMA_CONFIG.numCtx }))
  }
  // AI-written questions with labels or statements among them are rewritten
  // as questions once, when the interview is open (user, 2026-12-07).
  const tried = useRef('')
  useEffect(() => {
    if (s.generating || s.running || !isAI(originOf(item, 'followUpQuestions')) || tried.current === questions || !needsRewrite(questions)) return
    tried.current = questions
    s.rewriteQuestions()
  }, [questions, s.generating, s.running]) // eslint-disable-line react-hooks/exhaustive-deps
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
        <Button pzId="define.answers.simulate" variant="agent" size="inner" icon={PointIcon}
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
      {/* Generate questions waits for the problem: say so, with the control that writes it (user, 2026-12-08). */}
      {!item.problemStatement && <ProblemFirst />}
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
            questions={live.rows}  // each card opens with its question (user, 2026-12-07)
            reviewTarget="problemDiscovery"
            badge={<ReviewBadge item={item} target="problemDiscovery" />}
          />
        )}
      </div>
    </Section>
  )
}

/*
 * Problem definition in the concept's format (user, 2026-12-06): the page title, a
 * centred switcher, and each part as its own page (not anchors on one long
 * page): the part's title, then its content as white cards on a grey tray.
 */
const DEFINE_PARTS = [
  { id: 'problem', label: 'Problem framing' },
  { id: 'intent', label: 'Intent discovery' },
]

/**
 * The problem statement laid out like a slide (user, 2026-12-06): a line on
 * its own that ends in a colon is a subheader; "Label: text" lines put the
 * label in bold; the rest is body text, 16 px at 80%.
 */
// A long statement (a pasted document, say) flows into two columns on wide
// screens and shows its first paragraphs, with the rest one click away
// (user, 2026-12-08: "perhaps 2 column to reduce the scroll").
const FIRST_PARAS = 12
function Formatted({ text }) {
  const [all, setAll] = useState(false)
  const paras = String(text).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  const long = paras.length > FIRST_PARAS + 3
  const shown = long && !all ? paras.slice(0, FIRST_PARAS) : paras
  const columns = paras.length > 4
  return (
    <div className="flex flex-col gap-3">
      <div className={columns ? 'gap-x-12 xl:columns-2 [&>*]:mb-3 [&>h4]:break-after-avoid' : 'flex max-w-[110ch] flex-col gap-3'}>
        {shown.map((p, i) => {
          if (!p.includes('\n') && /:\s*$/.test(p)) return <h4 key={i} className="mt-2 text-lead text-heading">{p.replace(/:\s*$/, '')}</h4>
          const m = !p.includes('\n') && p.match(/^([^:]{2,40}):\s+(.+)$/)
          if (m) return <p key={i} className="text-body text-ink/80"><span className="font-semibold text-heading">{m[1]}:</span> {m[2]}</p>
          return <p key={i} className="whitespace-pre-wrap text-body text-ink/80">{p}</p>
        })}
      </div>
      {long && (
        <button type="button" data-pz-id="define.problem.more" aria-expanded={all} onClick={() => setAll((v) => !v)}
          className="self-start text-body font-semibold text-primary hover:underline">
          {all ? 'Show less' : `Show the rest (${paras.length - FIRST_PARAS} more paragraphs)`}
        </button>
      )}
    </div>
  )
}

/** One part's page: its sections, each a white panel. Hidden unless chosen. */
function Page({ id, part, children }) {
  const on = id === part
  return (
    <div id={`define-part-${id}`} data-define-part={id} role="tabpanel" aria-labelledby={`define-tab-${id}`} hidden={!on}
      className={on ? 'pz-cascade flex flex-col gap-4' : undefined}>
      {children}
    </div>
  )
}

/**
 * Define, the first tab of an idea project (user, 2026-12-08): what you want
 * to do and the files that help. A client project's Define is the intake
 * (FramePhase): each project type gets its own.
 */
export function DefineStart({ s }) {
  return (
    <SectionLook.Provider value="panel">
      <div className="flex flex-col gap-4">
        <h2 className="text-h2 text-heading">Define</h2>
        <p className="max-w-[80ch] text-body text-ink">Say what you want to do, and add any files that help, such as briefs, notes or research. Problem definition, the analysis and Agent .0 read both.</p>
        <ProblemCard s={s} heading="What you want to do" />
        <AttachmentsPanel s={s} />
      </div>
    </SectionLook.Provider>
  )
}

/**
 * Research, in an idea project (user, 2026-12-08: "if CX & UX research isn't
 * part of the project but the user wants user interviews, place it under a
 * tab called Research"): the interview, with the personas and their empathy maps.
 */
export function ResearchStart({ s }) {
  return (
    <SectionLook.Provider value="panel">
      <div className="flex flex-col gap-4">
        <h2 className="text-h2 text-heading">Research</h2>
        <QuestionsAndAnswers s={s} />
        {/* Personas with their empathy maps (user, 2026-12-03). */}
        <SprintPersonas s={s} />
      </div>
    </SectionLook.Provider>
  )
}

export default function DefinePhase({ s }) {
  const { item } = s
  // In a client project (user, 2026-12-07: "Problem definition" tab) only the
  // problem and the interview, and of those only what the path uses
  // ("customize the sub tabs to the user's intentions"): personas, intents
  // and files have their own tabs there.
  const client = isClientProject(item)
  const parts = client
    // The interview is in CX & UX research there (user, 2026-12-08).
    ? DEFINE_PARTS.filter((p) => p.id === 'problem')
    : DEFINE_PARTS
  const [params, setParams] = useSearchParams()
  const [part, setPart] = useState(() => parts.some((p) => p.id === params.get('part')) ? params.get('part') : parts[0].id)
  const root = useRef(null)
  // The guide or Agent .0 reached a control on another part: open that part.
  useEffect(() => {
    const el = root.current
    if (!el) return
    const onReveal = (e) => { const id = e.target.closest?.('[data-define-part]')?.dataset.definePart; if (id) setPart(id) }
    el.addEventListener('pz:reveal', onReveal)
    return () => el.removeEventListener('pz:reveal', onReveal)
  }, [])
  // "Write the problem statement" opens the Problem discovery part; its card opens the editor.
  useEffect(() => {
    const open = () => setPart('problem')
    window.addEventListener(EDIT_PROBLEM_EVENT, open)
    return () => window.removeEventListener(EDIT_PROBLEM_EVENT, open)
  }, [])
  const choose = (id) => {
    setPart(id)
    // A new page starts at its top.
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    window.scrollTo?.({ top: 0, behavior: reduce ? 'auto' : 'smooth' })
  }
  return (
    <SectionLook.Provider value="panel">
    <div className="flex flex-col gap-4">
      <h2 className="text-h2 text-heading">Problem definition</h2>
      {parts.length > 1 && <div role="tablist" aria-label="Parts of Problem definition" className="sticky top-[calc(var(--pz-sprint-top,8rem)-0.5rem)] z-[15] mx-auto flex max-w-full flex-wrap gap-1 rounded-xs bg-bar p-1 shadow-raised">
        {parts.map((p) => {
          const on = part === p.id
          return (
            <button key={p.id} type="button" role="tab" id={`define-tab-${p.id}`} aria-selected={on} aria-controls={`define-part-${p.id}`}
              data-pz-id="define.part.tab" data-pz-entity-id={p.id} onClick={() => choose(p.id)}
              className={`inline-flex h-10 min-w-[9.5rem] items-center justify-center rounded-xs px-6 text-body transition-[background-color,color] duration-200 ease-out-soft ${on ? 'bg-title font-semibold text-page' : 'text-page hover:bg-page/10'}`}>
              {p.label}
            </button>
          )
        })}
      </div>}
      {item.legacy && (
        <Section title="Imported from the previous release" icon={Archive} description="This project was run before the six-stage analysis. Run the analysis to rebuild every stage.">
          {/* The rebuild, here (user, 2026-12-08: never a dead end). */}
          <Button pzId="define.legacy.run" variant="agent" size="sm" icon={Play} className="self-start" disabled={s.running || !!s.generating}
            onClick={() => { setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', 'analyse'); n.delete('view'); n.delete('item'); return n }); s.run() }}>
            Run analysis
          </Button>
          {item.legacy.markdownOutput && <div className="rounded-md border border-line p-4 bg-page"><ChatMessage content={item.legacy.markdownOutput} /></div>}
        </Section>
      )}

      {/* Every part stays mounted, the others hidden, so the guide, Show me and
          Agent .0 still reach their controls; reaching one opens its page. */}
      <div ref={root} className="contents">
        <Page id="problem" part={part}>
          {/* An idea's statement is in Define (user, 2026-12-08); a client's stays here. */}
          {client && <ProblemCard s={s} />}
          {/* The framing, moved from Analyse to sit with the earlier steps (user, 2026-12-03). */}
          <ProblemFraming s={s} />
        </Page>
        {!client && <Page id="intent" part={part}><IntentDiscovery s={s} onInterview={() => setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', 'research'); n.delete('part'); return n })} /></Page>}
      </div>
    </div>
    </SectionLook.Provider>
  )
}
