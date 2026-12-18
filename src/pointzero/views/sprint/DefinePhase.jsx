// src/pointzero/views/sprint/DefinePhase.jsx — phase 1: the problem, made clear
// and pressure-tested (PRD §6.1): problem statement, follow-up questions, the
// discovery interview, and intent-driven discovery.

import { PointIcon } from '../../design/components/Logo.jsx'
import { OriginChip } from '../../design/components/Origin.jsx'
import { originOf, isAI } from '../../core/provenance.js'
import { needsRewrite } from '../../core/questionRewrite.js'
import { markEdited } from '../../core/provenance.js'
import ReviewBadge from '../review/ReviewBadge.jsx'
import FilesPage from './FilesPage.jsx'
import { showsFiles } from './filesTab.js'
import InterviewAnswers from './InterviewAnswers.jsx'
import SprintPersonas from './SprintPersonas.jsx'
import ProblemFraming from './ProblemFraming.jsx'
import ProblemFirst from './ProblemFirst.jsx'
import { EDIT_PROBLEM_EVENT, takeProblemEdit } from './problemEditor.js'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { X, CircleHelp, FileText, HelpCircle, MessageSquare, Compass, Pencil, Download, Archive, Mic, Bot, Target, Users, Crosshair, Cog, Flag, Info, ShieldCheck, Check, Trash2, Plus, AlertTriangle, ArrowRight, Play } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import SourceDocs from '../client/SourceDocs.jsx'
import { fileNotes } from '../../core/fileKnowledge.js'
import CopyButton from '../../ui/CopyButton.jsx'
import { TextArea, TextField } from '../../design/components/Field.jsx'
import ChatMessage from '../../ui/Markdown.jsx'
import { SectionLook } from './sectionLook.js'
import { TrayCard } from '../../design/components/TrayPanel.jsx'
import { Section, GeneratedField, GeneratedActions, SubBlock } from './parts.jsx'
import { Card, Segmented, EmptyState } from '../../design/components/Misc.jsx'
import { TabList } from '../../design/components/Tabs.jsx'
import { interviewView } from '../../core/interviewAnswers.js'
import { DiscoveryExercise, DiscoveryFraming } from '../IntentDiscoveryView.jsx'
import { DISCOVERY_STAGES, parseIntentDiscovery, hasResearchContext, discoverySections, discoveryPreamble, parseIntents, formatIntents, withIntents, withSectionBody, intentSources, INTENT_SOURCE_KINDS } from '../../core/intentDiscovery.js'
import { downloadDiscoveryHtml } from '../../core/intentDiscoveryExport.js'
import { downloadDiscoverySvg } from '../../core/intentDiscoverySvg.js'
import { buildProblemDiscoveryBatches, mdText } from '../../core/sprintDocs.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { validateNewSprint, problemLength } from '../../core/newSprint.js'
import { hasOutput } from '../../core/sprintFlow.js'
import { isClientProject } from '../../core/clientDiscovery.js'
import { outputsInUse } from '../../core/outputState.js'
import { partsFor } from '../../core/navigation.js'
import PhaseParts from './PhaseParts.jsx'
import { StagePains, Competitors } from './AnalysePhase.jsx'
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
        A long statement leaves the analysis little room, and stages stop part-way. Keep the full document as an uploaded file, where .0 still reads it, and write three to five sentences here.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button pzId="define.problem.too-long.edit" variant="secondary" size="sm" icon={Pencil} onClick={onEdit}>Shorten the statement</Button>
        <Button pzId="define.problem.too-long.improve" variant="agent" size="sm" icon={PointIcon} onClick={() => askCopilot('/improve')}>Ask .0 to shorten it</Button>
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
            <Button pzId="define.problem.improve" variant="agent" size="sm" icon={PointIcon} onClick={() => askCopilot('/improve')}>Improve with .0</Button>
            <Button pzId="define.problem.edit" variant="tertiary" size="sm" icon={Pencil} onClick={startEdit}>
              Edit
            </Button>
          </>
        )}
      </>
    )
    return (
      <Section id="define-problem" title={heading} icon={Target} actions={actions} cards>
        <ProblemTooLong text={item.problemStatement} onEdit={startEdit} />
        {/* No statement yet: the step that writes it (user, 2026-12-09: no dead ends). */}
        {!blocks.length && (
          <TrayCard data-pz-review-target="problemStatement">
            <EmptyState icon={FileText} title="No problem statement yet"
              action={!s.running && <Button pzId="define.problem.empty.write" variant="secondary" size="sm" icon={Pencil} onClick={startEdit}>Add the problem statement</Button>}>
              Say what is broken and for whom. The analysis, the questions and .0 all start from it.
            </EmptyState>
          </TrayCard>
        )}
        {/* Two columns on wide screens (user, 2026-12-06); a lone card spans both. */}
        {blocks.length > 0 && <div className="grid grid-cols-1 items-stretch gap-3 pg-xl:grid-cols-2" data-pz-review-target="problemStatement">
          {blocks.map((b, i, all) => {
            const [head, ...rest] = b.split('\n')
            const titled = i > 0 && rest.length > 0
            return (
              <TrayCard key={i} className={all.length === 1 || (all.length % 2 === 1 && i === all.length - 1) ? 'pg-xl:col-span-2' : ''}>
                {titled && <h3 className="text-h2 text-title">{head.replace(/:\s*$/, '')}</h3>}
                <Formatted text={titled ? rest.join('\n').trim() : b} />
              </TrayCard>
            )
          })}
        </div>}
      </Section>
    )
  }

  return (
    <Section
      id="define-problem"
      title="Problem"
      icon={FileText}
    >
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
    </Section>
  )
}

const DISCOVERY_ABOUT = 'Treats the idea as a proposed solution, not a confirmed problem: finds the intent beneath it, the boundaries that must hold, and what the solution sets in motion over 6 to 18 months. The analysis reads its reframed request and guardrails.'

function IntentDiscovery({ s, onInterview }) {
  const { item } = s
  const busy = s.generating === 'intentDiscovery'
  const [wholeEdit, setWholeEdit] = useState(false)
  const md = item.intentDiscovery ?? ''
  const downloads = md.trim() && !busy && (
    <>
      <Button pzId="define.intent.download-html" variant="tertiary" size="sm" icon={Download} onClick={() => downloadDiscoveryHtml(item, md)}>HTML</Button>
      <Button pzId="define.intent.download-svg" variant="tertiary" size="sm" icon={Download} onClick={() => downloadDiscoverySvg(item, md)}>SVG</Button>
    </>
  )
  // Once written, the discovery and its results are one section (user,
  // 2026-12-10: "can we combine these"): its buttons in the header, then the
  // tabs. The full text opens in the text box only when you ask for it.
  const laidOut = md.trim() && !busy && !wholeEdit && (discoverySections(md).length > 0 || discoveryPreamble(md).length > 0)
  if (laidOut) {
    return (
      <DiscoveryResults md={md} s={s} title="Intent-driven discovery" description={DISCOVERY_ABOUT}
        actions={
          <GeneratedActions pzId="define.intent.generate" value={md} origin={originOf(item, 'intentDiscovery')} generating={false}
            disabled={!!s.generating} onGenerate={s.generateIntentDiscovery} generateLabel={`Run discovery (${DISCOVERY_STAGES.length} steps)`}
            readFirst editLabel="Edit full text" editing={false} onEditing={() => setWholeEdit(true)} extraActions={downloads} />
        } />
    )
  }
  return (
    <>
      <GeneratedField
        pzId="define.intent.generate"
        origin={originOf(item, 'intentDiscovery')}
        title="Intent-driven discovery"
        icon={Compass}
        description={DISCOVERY_ABOUT}
        value={md}
        editing={wholeEdit || undefined} onEditing={setWholeEdit}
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
        extraActions={downloads}
      />
      {!hasResearchContext(item) && !item.intentDiscovery && (
        // Each with the place that adds it (user, 2026-12-08: never a dead end).
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-park-accent bg-park-tint px-3 py-2">
          <p className="text-caption font-normal text-ink-soft">
            No competitive research or interview on file yet. Discovery will run on the problem alone; both make it sharper.
          </p>
          <Button pzId="define.intent.go-interview" variant="tertiary" size="sm" iconRight={ArrowRight} onClick={onInterview}>Go to User interview</Button>
          <Button pzId="define.intent.go-competitors" variant="tertiary" size="sm" iconRight={ArrowRight} to={`/sprints/${item.id}?phase=research&part=competitors`}>Go to Competitors</Button>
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
function DiscoveryResults({ md, s, title = 'Discovery results', description = null, actions = null }) {
  const parsed = parseIntentDiscovery(md)
  const framing = discoveryPreamble(md)
  const exercises = discoverySections(md)
  const reads = !!parsed && !!(parsed.coreIntent || parsed.antiGoalPairs.length || parsed.reframedRequest)
  // The intents are in Research, Intent map (user, 2026-12-08), with the people they serve.
  const tabs = [
    reads && { id: 'reads', label: 'What the analysis reads' },
    framing.length > 0 && { id: 'framing', label: 'Request and assumptions' },
    ...exercises.map((e) => ({ id: e.id, label: `${e.n}. ${e.title}` })),
  ].filter(Boolean)
  const [tab, setTab] = useState(null)
  const [editing, setEditing] = useState(null)
  if (!tabs.length) return null
  const cur = tabs.some((t) => t.id === tab) ? tab : tabs[0].id
  const exercise = exercises.find((e) => e.id === cur)
  // Each tab edits its own sections of the document (user, 2026-12-10:
  // "users should be able to edit each tab separately"). The summary tab is
  // built from the others, so it points at them instead.
  const editParts = cur === 'framing' ? framing : exercise ? [exercise] : []
  const busy = !!s.generating
  const saveParts = (draft) => {
    const next = editParts.reduce((doc, p) => withSectionBody(doc, p.heading, draft[p.id]), md)
    s.editField('intentDiscovery', next)
    setEditing(null)
  }
  const label = tabs.find((t) => t.id === cur)?.label ?? ''
  return (
    <Section title={title} icon={Compass} id="define-discovery-results" description={description} actions={actions}>
      {/* A left nav that stays in view while the content scrolls (user, 2026-12-10:
          "make this a left side fixed nav"); above the content on narrow screens. */}
      <div className="grid gap-6 pg-lg:grid-cols-[15rem_minmax(0,1fr)] pg-lg:items-start">
      <nav aria-label="Discovery results" className="pg-lg:sticky pg-lg:top-[calc(var(--pz-sprint-top,8rem)+0.5rem)]">
        <TabList pzId="define.intent.tab" label="Discovery results" look="side" tabs={tabs} value={cur} onChange={setTab}
          idFor={(id) => `discovery-tab-${id}`} panelFor={() => 'discovery-tabpanel'} />
      </nav>
      {/* The content in its own container beside the nav (user, 2026-12-10). */}
      <Card radius="card" className="flex min-w-0 flex-col gap-4 border border-line p-5 pg-sm:p-6">
      {/* What the tab holds, then its Edit, on one line (user, 2026-12-10: redesign). */}
      <div data-pz-id="define.discovery.edit-row" className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
        <p className="mr-auto max-w-[80ch] text-body font-normal text-ink-soft">
          {cur === 'reads' ? 'These become the starting constraints for ideation, feasibility and the report. Built from the anti-goals and the verdict.'
            : cur === 'framing' ? 'The request as it was given, what .0 inferred from it, and what is still unknown.'
            : exercise?.caption}
        </p>
        {editParts.length > 0
          ? <Button pzId="define.discovery.edit" variant="tertiary" size="sm" icon={Pencil} disabled={busy} onClick={() => setEditing(cur)}>Edit {label.replace(/^\d+\.\s*/, '')}</Button>
          : cur === 'reads' && (
            <>
              {exercises.some((e) => e.id === 'antigoals') && <Button pzId="define.discovery.goto" variant="tertiary" size="sm" icon={Pencil} onClick={() => setTab('antigoals')}>Edit anti-goals</Button>}
              {exercises.some((e) => e.id === 'verdict') && <Button pzId="define.discovery.goto" variant="tertiary" size="sm" icon={Pencil} onClick={() => setTab('verdict')}>Edit verdict</Button>}
            </>
          )}
      </div>
      {editing === cur && editParts.length > 0 && (
        <DiscoveryEditDialog key={cur} title={`Edit ${label.replace(/^\d+\.\s*/, '')}`} parts={editParts} close={() => setEditing(null)} onSave={saveParts} />
      )}
      <div id="discovery-tabpanel" role="tabpanel" aria-labelledby={`discovery-tab-${cur}`} tabIndex={0} className="flex flex-col gap-4 pt-2 outline-none focus-visible:ring-2 focus-visible:ring-focus">
        {cur === 'reads' && <DiscoveryReads parsed={parsed} />}
        {cur === 'framing' && <DiscoveryFraming sections={framing} />}
        {exercise && <DiscoveryExercise section={exercise} onRegenerate={s.generateIntentDiscovery} regenerateDisabled={!!s.generating} />}
      </div>
      </Card>
      </div>
    </Section>
  )
}

/** One tab's sections as written, in a modal with Save in its footer. */
function DiscoveryEditDialog({ title, parts, close, onSave }) {
  const fields = parts.map((p) => ({ key: p.id, label: p.title, value: p.body }))
  const { draft, set } = useDraft(fields)
  const footer = (
    <>
      <Button pzId="define.discovery.edit.cancel" variant="tertiary" size="sm" onClick={close}>Cancel</Button>
      <Button pzId="define.discovery.edit.save" variant="primary" size="sm" icon={Check} onClick={() => onSave(draft)}>Save</Button>
    </>
  )
  return (
    <Dialog open onClose={close} pzId="define.discovery.edit.dialog" width="max-w-[860px]" footer={footer} title={title}
      description="Saved as your edit. A redraft by .0 will not write over it."
      close={<Button pzId="define.discovery.edit.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={close} />}>
      <div className="flex flex-col gap-4">
        <DraftFields fields={fields} draft={draft} set={set} pzId="define.discovery.edit.text" rows={parts.length > 1 ? 8 : 18} />
      </div>
    </Dialog>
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
function useDraft(fields) {
  const [draft, setDraft] = useState(() => Object.fromEntries(fields.map((f) => [f.key, f.value ?? ''])))
  const set = (key) => (e) => setDraft((d) => ({ ...d, [key]: e.target.value }))
  const empty = fields.every((f) => !String(draft[f.key]).trim())
  return { draft, set, empty }
}

function DraftFields({ fields, draft, set, pzId = 'define.intent.edit.text', rows = 3 }) {
  return fields.map((f) => (f.short
    ? <TextField key={f.key} pzId="define.intent.edit.name" label={f.label} value={draft[f.key]} onChange={set(f.key)} autoFocus={f === fields[0]} />
    : <TextArea key={f.key} pzId={pzId} label={f.label} rows={rows} value={draft[f.key]} onChange={set(f.key)} autoFocus={f === fields[0]} />))
}

function IntentEditor({ fields, onSave, onCancel, onRemove, removeLabel = 'Remove' }) {
  const { draft, set, empty } = useDraft(fields)
  return (
    <div data-pz-id="define.intent.edit" className="flex flex-col gap-4" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel() } }}>
      <DraftFields fields={fields} draft={draft} set={set} />
      <div className="flex flex-wrap items-center gap-2">
        <Button pzId="define.intent.edit.save" variant="secondary" size="sm" icon={Check} disabled={empty} onClick={() => onSave(draft)}>Save</Button>
        <Button pzId="define.intent.edit.cancel" variant="tertiary" size="sm" onClick={onCancel}>Cancel</Button>
        {onRemove && <Button pzId="define.intent.edit.remove" variant="tertiary" size="sm" icon={Trash2} className="ml-auto" onClick={onRemove}>{removeLabel}</Button>}
      </div>
    </div>
  )
}

/**
 * Where .0 got an intent from (user, 2026-12-10: "show where .0 got the
 * information from. Tag the document and flag what is an hypothesis."). Files
 * open as written; an intent no file, brief, interview or research backs is
 * flagged Hypothesis. Sources are only what was recorded when .0 drafted it.
 */
function IntentSourceRow({ it, item }) {
  const src = intentSources(it)
  if (!src.recorded) {
    return <p data-pz-id="define.intent.sources" className="pb-4 text-caption font-normal text-ink-soft">Sources not recorded. Redraft the intents with .0 to record them.</p>
  }
  const known = fileNotes(item?.id)
  const files = src.files.map((f) => {
    const hit = known.find((k) => k.name.toLowerCase() === f.name.toLowerCase())
    return { id: hit?.id ?? null, name: f.name, n: null }
  })
  return (
    <div data-pz-id="define.intent.sources" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pb-4">
      {src.hypothesis && (
        <Chip tone="provisional" icon={CircleHelp} className="font-normal"
          title="No file, brief, interview or research says this. .0 inferred it. Check it before relying on it.">Hypothesis</Chip>
      )}
      <SourceDocs item={item} files={files} pzId="define.intent.source" label="From" />
      {src.kinds.length > 0 && (
        <span className="text-source-link font-normal text-ink-soft">
          {files.length ? '' : 'From '}{src.kinds.join(', ')}
        </span>
      )}
      {!files.length && !src.kinds.length && <span className="text-source-link font-normal text-ink-soft">From no document: .0&apos;s inference</span>}
    </div>
  )
}

/** Editing or adding an intent opens in a modal (user, 2026-12-10: "the edit should launch a modal"). */
function IntentDialog({ editing, list, close, onSave, onRemove }) {
  const key = typeof editing === 'string' && editing.startsWith('intent:') ? editing.slice(7) : null
  if (key == null) return null
  const i = key === 'new' ? null : Number(key)
  const it = i == null ? {} : list[i]
  if (!it) return null
  return <IntentDialogBody key={key} i={i} it={it} n={i == null ? list.length + 1 : i + 1} close={close} onSave={onSave} onRemove={onRemove} />
}

/** Its buttons sit in the modal's footer, Save as the main action (user, 2026-12-10). */
function IntentDialogBody({ i, it, n, close, onSave, onRemove }) {
  const fields = [{ key: 'name', label: 'Name', value: it.name ?? '', short: true }, ...INTENT_FIELDS.map(([k, label]) => ({ key: k, label, value: it[k] ?? '' }))]
  const { draft, set, empty } = useDraft(fields)
  const footer = (
    <>
      {i != null && <Button pzId="define.intent.edit.remove" variant="tertiary" size="sm" icon={Trash2} className="mr-auto" onClick={() => onRemove(i)}>Remove intent</Button>}
      <Button pzId="define.intent.edit.cancel" variant="tertiary" size="sm" onClick={close}>Cancel</Button>
      <Button pzId="define.intent.edit.save" variant="primary" size="sm" icon={Check} disabled={empty} onClick={() => onSave(i, draft)}>
        {i == null ? 'Add intent' : 'Save'}
      </Button>
    </>
  )
  return (
    <Dialog open onClose={close} pzId="define.intent.dialog" width="max-w-[720px]" footer={footer}
      title={i == null ? `New intent ${n}` : `Edit intent ${n}`}
      description="Saved to this project's intents and marked as your edit."
      close={<Button pzId="define.intent.dialog.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={close} />}>
      <div data-pz-id="define.intent.edit" className="flex flex-col gap-4">
        <DraftFields fields={fields} draft={draft} set={set} />
      </div>
    </Dialog>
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
      {intents ? 'Redraft intents' : 'Draft intents with .0'}
    </Button>
  )
  if (!intents) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="max-w-[80ch] text-body text-ink">This discovery was written before the intents step. .0 can draft them from the analysis above: the business problem, the target users, and what the system should do for each intent.</p>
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
          {/* Add target user first in the list (user, 2026-12-10). */}
          {editing === 'user:new' ? (
            <li className="flex flex-col gap-2 rounded-md border border-primary bg-page px-5 py-4">
              <IntentEditor fields={[{ key: 'name', label: 'User group', value: '', short: true }, { key: 'text', label: 'Their situation', value: '' }]}
                onSave={(d) => save({ ...base, users: [...users, { name: d.name.trim(), text: d.text.trim() }] })} onCancel={() => setEditing(null)} />
            </li>
          ) : (
            <li className="flex">
              <Button pzId="define.intent.user.add" variant="add" icon={Plus} className="min-h-24 flex-1 px-5 py-4"
                disabled={locked} onClick={() => open('user:new')}>Add target user</Button>
            </li>
          )}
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
        </ul>
      </div>

      {(
        <div className="flex flex-col gap-4">
          <h3 className="flex items-center gap-2 text-h3 text-heading"><Crosshair size={20} strokeWidth={1.5} className="text-primary" aria-hidden="true" />Intents ({list.length})</h3>
          <ol className="grid gap-6 pg-lg:grid-cols-2 pg-2xl:grid-cols-3">
            {/* Add intent (user, 2026-12-04), first and top left (user, 2026-12-10). A compact
                tile at the top of its row, not the height of the tallest card. */}
            <li className="flex self-start">
              <Button pzId="define.intent.card.add" variant="add" icon={Plus} className="h-24 flex-1 px-6 py-5"
                disabled={locked} onClick={() => open('intent:new')}>Add intent</Button>
            </li>
            {list.map((it, i) => {
              const fields = INTENT_FIELDS.filter(([key]) => it[key])
              const title = `Intent ${i + 1}${it.name ? `: ${it.name}` : ''}`
              return (
                <Card as="li" radius="md" key={i} data-pz-copy onDoubleClick={() => open(`intent:${i}`)}
                  className={`flex flex-col border border-line px-6 py-5 ${HOVER} hover:border-ink-muted`}>
                  <div className="flex items-center justify-between gap-3 pb-4">
                    <h4 className="text-lead text-heading">{title}</h4>
                    <div className="flex shrink-0 items-center gap-1">
                      <EditIcon pzId="define.intent.card.edit" label={`Edit intent ${i + 1}`} disabled={locked} onClick={() => open(`intent:${i}`)} />
                      <CopyButton pzId="define.intent.copy" label={`Copy intent ${i + 1}`}
                        text={[title, ...fields.map(([key, label]) => `${label}: ${it[key]}`)].join('\n')} />
                    </div>
                  </div>
                  <IntentSourceRow it={it} item={s.item} />
                  {fields.map(([key, label, Icon]) => (
                    <div key={key} className="flex flex-col gap-2 border-t border-line py-4 last:pb-0">
                      <div className="flex items-center gap-2 text-caption text-ink-soft"><Icon size={16} strokeWidth={1.5} aria-hidden="true" />{label}</div>
                      <IntentText text={it[key]} />
                    </div>
                  ))}
                </Card>
              )
            })}
          </ol>
          <IntentDialog editing={editing} list={list} close={() => setEditing(null)}
            onSave={(i, d) => save({ ...base, intents: i == null ? [...list, { ...d, sources: INTENT_SOURCE_KINDS.YOU }] : replace(list, i, { ...list[i], ...d }) })}
            onRemove={(i) => save({ ...base, intents: replace(list, i, null) })} />
        </div>
      )}
      {!thin && <div>{action}</div>}
    </div>
  )
}

/** What the analysis takes from discovery: the reframed request and the guardrails. */
// Redesigned (user, 2026-12-10: "recreate these designs", replacing the older
// layout): open rows on hairlines instead of tinted half-boxes, ids as tags,
// and each open question with who can answer it.
const READS_ID = 'shrink-0 rounded-pill bg-subtle px-2 py-0.5 text-chip font-normal tabular-nums text-ink'

/** "G-1: Ensure …" → { id: 'G-1', text: 'Ensure …' }; text without an id keeps the fallback. */
function splitId(raw, fallback) {
  const t = mdText(raw)
  const m = /^\s*((?:AG|G)-\d+)\s*[:.)-]\s*/i.exec(t)
  return m ? { id: m[1].toUpperCase(), text: t.slice(m[0].length) } : { id: fallback, text: t }
}

/** "What is …? — IT Department" → the question and who can answer it. */
function splitOwner(raw) {
  const t = mdText(raw)
  const m = /^(.*\S)\s+[—–-]\s+([^?—–]{2,40})$/.exec(t)
  return m ? { q: m[1], owner: m[2].trim() } : { q: t, owner: null }
}

function DiscoveryReads({ parsed }) {
  const pairs = parsed.antiGoalPairs
  return (
    <div className="flex flex-col gap-8">
      {(parsed.coreIntent || parsed.reframedRequest) && (
        <div className="grid gap-6 pg-md:grid-cols-2">
          {parsed.coreIntent && <div className="flex flex-col gap-1"><h3 className="text-card-label font-semibold uppercase text-ink-soft">Core intent</h3><p className="text-body text-ink">{mdText(parsed.coreIntent)}</p></div>}
          {parsed.reframedRequest && <div className="flex flex-col gap-1"><h3 className="text-card-label font-semibold uppercase text-ink-soft">Reframed request</h3><p className="text-body text-ink">{mdText(parsed.reframedRequest)}</p></div>}
        </div>
      )}
      {pairs.length > 0 && (
        <section aria-labelledby="reads-guardrails" className="flex flex-col">
          <h3 id="reads-guardrails" className="flex items-baseline gap-2 pb-3 text-lead text-heading">
            Guardrails the analysis must hold <span className="text-body text-ink-soft">{pairs.length}</span>
          </h3>
          <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1fr)_2rem_minmax(0,1fr)] pb-2 text-caption font-normal text-ink-soft pg-md:grid">
            <span className="flex items-center gap-1.5"><X size={14} strokeWidth={1.5} className="text-drop-accent" />Must not happen</span>
            <span />
            <span className="flex items-center gap-1.5"><ShieldCheck size={14} strokeWidth={1.5} className="text-build-accent" />Guardrail</span>
          </div>
          <ol className="flex flex-col">
            {pairs.map((a, i) => {
              const ag = splitId(a.n && /^AG-/i.test(a.n) ? `${a.n}: ${a.antiGoal}` : a.antiGoal, `AG-${i + 1}`)
              const g = splitId(a.guardrail, `G-${i + 1}`)
              return (
                <li key={i} data-pz-copy className="grid gap-2 border-t border-line py-3.5 pg-md:grid-cols-[minmax(0,1fr)_2rem_minmax(0,1fr)] pg-md:gap-0">
                  <p className="flex items-start gap-2.5 text-body text-ink"><span className={READS_ID}>{ag.id}</span><span><span className="sr-only">Must not happen: </span>{ag.text}</span></p>
                  <ArrowRight size={16} strokeWidth={1.5} className="mt-1 hidden text-ink-muted pg-md:block" aria-hidden="true" />
                  <p className="flex items-start gap-2.5 text-body text-ink"><span className={READS_ID}>{g.id}</span><span><span className="sr-only">Guardrail: </span>{g.text}</span></p>
                </li>
              )
            })}
          </ol>
        </section>
      )}
      {parsed.openQuestions.length > 0 && (
        <section aria-labelledby="reads-open" className="flex flex-col">
          <h3 id="reads-open" className="flex items-baseline gap-2 pb-3 text-lead text-heading">
            Still unanswered <span className="text-body text-ink-soft">{parsed.openQuestions.length}</span>
          </h3>
          <ul className="flex flex-col">
            {parsed.openQuestions.map((raw, i) => {
              const { q, owner } = splitOwner(raw)
              return (
                <li key={i} className="flex items-start gap-3 border-t border-line py-3 text-body text-ink">
                  <HelpCircle size={16} strokeWidth={1.5} className="mt-1 shrink-0 text-validate" aria-hidden="true" />
                  <span className="min-w-0 flex-1">{q}</span>
                  {owner && <Chip className="shrink-0" title={`Who can answer it: ${owner}`}>{owner}</Chip>}
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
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
  // Shorter (user, 2026-12-10: "Streamline to reduce the height"): once the
  // answers list the questions, the count joins the description and the
  // questions' own line and the divider go.
  // Only when each answer card carries its question (numbered Q1, Q2); free
  // notes do not repeat the questions, so those stay shown.
  const listedBelow = !!questionsBelow && mode !== 'live' && !editingQuestions && s.generating !== 'followUpQuestions'
    && /^\s*\**\s*Q\d+\s*[:.)]/im.test(item.problemDiscovery ?? '')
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
            generateLabel="Generate questions" editLabel="Add or edit" readFirst editing={editingQuestions} onEditing={setEditingQuestions}
            // Listed below with a badge on each question, so none in the title bar (user, 2026-12-09).
            // Only where each question really shows its own badge: the live list, or simulated answers numbered Q1, Q2.
            showOrigin={!(live.rows.length && (mode === 'live' || /^\s*\**\s*Q\d+\s*[:.)]/im.test(item.problemDiscovery ?? '')))} />
          {questions.trim() && <span aria-hidden="true" className="mx-1 h-6 w-px bg-line" />}
          {questions.trim() && switcher}
        </>
      )}
      icon={HelpCircle}
      description={listedBelow
        ? `${n} to answer before designing anything, each with its answer. These are what PointZero infers the target user would say; live interview answers outweigh them, and the analysis reads both.`
        : 'The questions to answer before designing anything, then the answers: what a real person told you in an interview, or what PointZero infers the target user would say.'}
    >
      {/* Generate questions waits for the problem: say so, with the control that writes it (user, 2026-12-08). */}
      {!item.problemStatement && <ProblemFirst />}
      {!listedBelow && <GeneratedField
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
        placeholder={'One question per line, for example:\nWhat do you do when a machine breaks down?\nWho approves a change to the schedule?'}
        hint="One question per line: press Enter after each question to start the next."
        disabled={questionsDisabled}
        rows={6}
        reviewTarget="followUpQuestions"
        readFirst            // formatted, Edit opens the text (user, 2026-12-03)
        editLabel="Add or edit"   // the questions can be added to as well (user, 2026-12-03)
        summary={questionsBelow}
        previewColumns       // two columns (user, 2026-12-02)
        badge={<ReviewBadge item={item} target="followUpQuestions" />}
      />}

      <div className={listedBelow ? '' : 'border-t border-line pt-5'}>
        {/* Never a dead end (user, 2026-12-09): each empty case offers the step that fills it. */}
        {!questions.trim() ? (
          <SubBlock title="Answers" icon={MessageSquare}>
            <EmptyState icon={MessageSquare} title="No questions to answer yet"
              action={(
                <div className="flex flex-wrap gap-2">
                  <Button pzId="define.answers.empty.generate" variant="agent" size="sm" icon={PointIcon} disabled={questionsDisabled} onClick={generateQuestions}>Generate the questions</Button>
                  <Button pzId="define.answers.empty.write" variant="tertiary" size="sm" icon={Pencil} onClick={() => setEditingQuestions(true)}>Write them yourself</Button>
                </div>
              )}>
              Write or generate the questions first; the answers go under them.
            </EmptyState>
          </SubBlock>
        ) : mode === 'live' ? (
          live.rows.length ? <InterviewAnswers s={s} /> : (
            <SubBlock title="Answers" icon={MessageSquare}>
              <EmptyState icon={MessageSquare} title="No numbered questions"
                action={<Button pzId="define.answers.empty.number" variant="secondary" size="sm" icon={Pencil} onClick={() => setEditingQuestions(true)}>Number the questions</Button>}>
                Number the questions (1., 2., …) to get an answer box under each one.
              </EmptyState>
            </SubBlock>
          )
        ) : (
          <GeneratedField
            bare
            pzId="define.interview.generate"
            origin={originOf(item, 'problemDiscovery')}
            title="Answers"
            icon={MessageSquare}
            // The switch sits beside the card title (user, 2026-12-03).
            description={listedBelow ? null : 'The answers as the target user would give them: PointZero\'s inference, not evidence. Live answers outweigh these; the analysis reads both.'}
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
            questionsOrigin={originOf(item, 'followUpQuestions')}
            reviewTarget="problemDiscovery"
            badge={<ReviewBadge item={item} target="problemDiscovery" />}
          />
        )}
      </div>
    </Section>
  )
}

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
      {/* Full width (user, 2026-12-09): the statement uses the whole card. */}
      <div className={columns ? 'gap-x-12 pg-xl:columns-2 [&>*]:mb-3 [&>h4]:break-after-avoid' : 'flex flex-col gap-3'}>
        {shown.map((p, i) => {
          if (!p.includes('\n') && /:\s*$/.test(p)) return <h4 key={i} className="mt-2 text-lead text-heading">{p.replace(/:\s*$/, '')}</h4>
          const m = !p.includes('\n') && p.match(/^([^:]{2,40}):\s+(.+)$/)
          if (m) return <p key={i} className="text-body text-ink/80"><span className="font-semibold text-heading">{m[1]}:</span> {m[2]}</p>
          return <p key={i} className="whitespace-pre-wrap text-body text-ink/80">{p}</p>
        })}
      </div>
      {long && (
        <Button pzId="define.problem.more" variant="inline" aria-expanded={all} onClick={() => setAll((v) => !v)} className="self-start">
          {all ? 'Show less' : `Show the rest (${paras.length - FIRST_PARAS} more paragraphs)`}
        </Button>
      )}
    </div>
  )
}

/**
 * Define, the first tab of an idea project (user, 2026-12-08): what you want
 * to do and the files that help. A client project's Define is the intake
 * (FramePhase): each project type gets its own.
 */
export function DefineStart({ s }) {
  const [params] = useSearchParams()
  if (showsFiles(params)) return <FilesPage s={s} />
  return (
    <SectionLook.Provider value="panel">
      <div className="flex flex-col gap-4">
        <h2 className="text-h2 text-heading">Define</h2>
        <p className="max-w-[80ch] text-body text-ink">Say what you want to do. Files that help, such as briefs, notes or research, go in Upload documents. Problem definition, the analysis and .0 read both.</p>
        <ProblemCard s={s} heading="What you want to do" />
      </div>
    </SectionLook.Provider>
  )
}

/**
 * The intents, in Research (user, 2026-12-08: an Intent map in both project
 * types): what each user is trying to do, from intent discovery.
 */
function IdeaIntentMap({ s }) {
  const { item } = s
  const [, setParams] = useSearchParams()
  const md = item.intentDiscovery ?? ''
  if (!md.trim()) {
    return (
      <Section title="Intent map" icon={Crosshair} description="What each user is trying to do, the outcome they expect and the guardrails that must hold. Intent discovery drafts them from the problem and the interview.">
        {/* Never a dead end (user, 2026-12-08): intent discovery is one click away. */}
        <EmptyState icon={Crosshair} title="No intents yet"
          action={<Button pzId="research.intents.go-discovery" variant="secondary" size="sm" iconRight={ArrowRight}
            onClick={() => setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', 'define'); n.set('part', 'intent'); return n })}>Go to Intent discovery</Button>}>
          Run intent discovery in Problem definition; it reads your interview answers.
        </EmptyState>
      </Section>
    )
  }
  return (
    <Section title="Intent map" icon={Crosshair} id="research-intents" description="What each user is trying to do, the outcome they expect and the guardrails that must hold. Edit any of them; the analysis reads them.">
      <DiscoveryIntents intents={parseIntents(md)} s={s} />
    </Section>
  )
}

/**
 * Research, in an idea project (user, 2026-12-08): the discover step. The
 * interview, the personas with their empathy maps, the intent map and the
 * competitors, each its own sub-tab, curated to the project's path.
 */
export function ResearchStart({ s }) {
  const { item } = s
  const node = {
    interview: <QuestionsAndAnswers s={s} />,
    // Personas with their empathy maps (user, 2026-12-03).
    personas: <SprintPersonas s={s} />,
    intents: <IdeaIntentMap s={s} />,
    competitors: <Competitors s={s} asPage />,
  }
  const parts = partsFor('research', { inUse: outputsInUse(item), client: false }).map((p) => ({ ...p, node: node[p.id] }))
  return (
    <SectionLook.Provider value="panel">
      <PhaseParts phase="research" title="CX research" parts={parts}
        description="Hear from the people who have the problem, and see what already exists. The analysis reads your interview answers." />
    </SectionLook.Provider>
  )
}

/**
 * Problem definition (user, 2026-12-08: the define step): narrow down to the
 * problem worth solving. Problem framing, the pain points (the analysis's
 * pain point map, and a client's journey maps, passed in as `pains`), and an
 * idea's intent discovery. Curated to the path.
 */
export default function DefinePhase({ s, journeys = null, pains = null }) {
  const { item } = s
  const client = isClientProject(item)
  const [, setParams] = useSearchParams()
  const inUse = outputsInUse(item)
  const node = {
    problem: (
      <>
        {/* An idea's statement is in Define (user, 2026-12-08); a client's stays here. */}
        {client && <ProblemCard s={s} />}
        {/* The framing, moved from Analyse to sit with the earlier steps (user, 2026-12-03). */}
        <ProblemFraming s={s} />
      </>
    ),
    journeys,
    pains: (
      <>
        {pains}
        {(!client || inUse.has('painMap')) && <StagePains s={s} />}
      </>
    ),
    intent: <IntentDiscovery s={s} onInterview={() => setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', 'research'); n.set('part', 'interview'); return n })} />,
  }
  const parts = partsFor('define', { inUse, client }).map((p) => ({ ...p, node: node[p.id] }))
  // "Write the problem statement" opens Problem framing; its card opens the editor.
  useEffect(() => {
    const open = () => setParams((cur) => { const n = new URLSearchParams(cur); n.set('part', 'problem'); return n }, { replace: true })
    window.addEventListener(EDIT_PROBLEM_EVENT, open)
    return () => window.removeEventListener(EDIT_PROBLEM_EVENT, open)
  }, [setParams])
  return (
    <SectionLook.Provider value="panel">
      <PhaseParts phase="define" title="Problem definition" parts={parts}
        description="Narrow down to the problem worth solving: how it is framed, the pains that matter, and the intent behind the request.">
        {item.legacy && (
          <Section title="Imported from the previous release" icon={Archive} description="This project was run before the six-stage analysis. Run the analysis to rebuild every stage.">
            {/* The rebuild, here (user, 2026-12-08: never a dead end). */}
            <Button pzId="define.legacy.run" variant="agent" size="sm" icon={Play} className="self-start" disabled={s.running || !!s.generating} onClick={() => s.run()}>
              Run analysis
            </Button>
            {item.legacy.markdownOutput && <div className="rounded-md border border-line p-4 bg-page"><ChatMessage content={item.legacy.markdownOutput} /></div>}
          </Section>
        )}
      </PhaseParts>
    </SectionLook.Provider>
  )
}
