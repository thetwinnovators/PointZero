// src/pointzero/views/path/OutputsPanel.jsx — Outputs (One Start,
// Curated Path update CP-13 and CP-14; phase P4).
//
// Always in the project header: what the path makes and where each output
// stands (not started, in progress, done, needs review, stale), with Show me,
// Regenerate and Keep as it is, and Edit path to add or remove outputs
// mid-project. Changing the path never deletes anything: what an output made
// stays on the project; only new steps start as "not started".
//
// Statuses come from outputState.js (code); this file only shows them.

import { useEffect, useMemo, useState } from 'react'
import { EDIT_PATH_EVENT } from './editPath.js'
import { Layers, CheckCircle2, Circle, Loader2, ClipboardCheck, AlertTriangle, CircleDashed, Play, X } from 'lucide-react'
import { PointIcon } from '../../design/components/Logo.jsx'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import PathScreen from './PathScreen.jsx'
import DownloadArtifact from './DownloadArtifact.jsx'
import { outputRows, outputCounts, planOf, selectionOf, changePath, keepAsIs, derivedSelection, STATUS } from '../../core/outputState.js'
import { recommend } from '../../core/questionnaire.js'
import { isClientProject } from '../../core/clientDiscovery.js'
import { SECTIONS } from '../../core/discovery.js'
import { draftSection } from '../client/draftSection.js'
import { draftFromFrame } from '../client/draftHypotheses.js'
import { showToast } from '../../ui/toastStore.js'

// The client sections a stale card can draft again (user, 2026-12-06: "Add a rerun button to the stale cards").
// A journey needs its persona, so it is drafted again in CX & UX research.
const RERUN = { canvas: 'canvas', operations: 'operations', stakeholders: 'stakeholders', intents: 'intents', valueProp: 'valueProp', personas: 'personas', 'personas.empathy': 'personas', heuristics: 'heuristics', questions: 'questions', hypotheses: 'hypotheses' }

// Each status: an icon, a word, a tinted pill and the card's edge, so done,
// stale and not started tell apart at a glance (user, 2026-12-06), never by
// colour alone.
const MARK = {
  'not-started': { icon: Circle, cls: 'text-ink-soft', pill: 'bg-subtle', edge: 'var(--color-line)' },
  'in-progress': { icon: Loader2, cls: 'text-primary animate-spin', pill: 'bg-primary-tint', edge: 'var(--color-primary)' },
  done: { icon: CheckCircle2, cls: 'text-build', pill: 'bg-build-tint', edge: 'var(--color-build)' },
  'needs-review': { icon: ClipboardCheck, cls: 'text-park-accent', pill: 'bg-park-tint', edge: 'var(--color-park-accent)' },
  stale: { icon: AlertTriangle, cls: 'text-drop-accent', pill: 'bg-drop-tint', edge: 'var(--color-drop-accent)' },
  skipped: { icon: CircleDashed, cls: 'text-ink-soft', pill: 'bg-subtle', edge: 'var(--color-line)' },
}
const ORDER = ['stale', 'needs-review', 'in-progress', 'not-started', 'done']

/** The status as an icon and a word on a tinted pill. */
function StatusMark({ status, label }) {
  const m = MARK[status] ?? MARK['not-started']
  const Icon = m.icon
  return (
    <span className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-pill px-2.5 text-caption font-semibold text-heading ${m.pill}`}>
      <Icon size={14} strokeWidth={2} className={m.cls} aria-hidden="true" />
      {label ?? STATUS[status]?.label ?? status}
    </span>
  )
}

const PHASE_NAME = {
  define: 'Problem definition', analyse: 'Analyze', decide: 'Decide', build: 'Build',
  frame: 'Define', business: 'Business & users', users: 'Intent discovery', research: 'CX & UX research', validate: 'Hypotheses & validation plan',
}

function Row({ item, row, client, busy, onShow, onStart, onRegenerate, onKeep, onRerun, onEditPath }) {
  const stageOut = row.kind === 'stage'
  const canRegenerate = !!onRegenerate && stageOut && row.home && (row.status === 'stale' || row.status === 'done') && !busy
  const mark = row.skip ? 'skipped' : row.status
  const canRerun = !!onRerun && client && row.status === 'stale' && !!RERUN[row.ref]
  return (
    // Its own white card, its top edge in the status colour (user, 2026-12-06).
    <li data-pz-id="outputs.row" data-output={row.key} data-status={mark}
      className="flex flex-col gap-3 rounded-xs border-t-4 bg-page px-5 py-4 shadow-card"
      style={{ borderTopColor: (MARK[mark] ?? MARK['not-started']).edge }}>
      <div className="flex items-start justify-between gap-3">
        <span className="text-body font-semibold text-heading">{row.name}</span>
        {row.skip ? <StatusMark status="skipped" label="Skipped for now" /> : <StatusMark status={row.status} />}
      </div>
      {row.note && <p className="text-caption font-normal text-ink-soft">{row.note}</p>}
      {row.autoAdded && row.reason && <p className="text-caption font-normal text-ink-soft">Added for you: {row.reason}</p>}
      {!row.home && (
        // Never a dead end (user, 2026-12-08): Edit path takes it off the path.
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-caption font-normal text-ink-soft">
            {client ? 'Client projects do not show this output yet; idea projects do.' : 'Idea projects do not show this output yet; client projects do.'}
          </p>
          {onEditPath && <Button pzId="outputs.row.edit-path" data-pz-entity-id={row.key} size="sm" variant="tertiary" onClick={onEditPath}>Edit path</Button>}
        </div>
      )}
      {(row.home || canRegenerate || canRerun || row.status === 'stale') && (
        <div className="flex flex-wrap gap-2">
          {row.home && (
            row.status === 'not-started' && !row.skip ? (
              // Not started: Start opens the phase that makes it (user, 2026-12-06).
              <Button pzId="outputs.start" data-pz-entity-id={row.key} size="sm" variant="secondary" icon={Play} onClick={() => (onStart ? onStart(row) : onShow(row.home))}
                title={`Opens ${PHASE_NAME[row.home] ?? row.home}, where it is made`}>
                Start: {PHASE_NAME[row.home] ?? row.home}
              </Button>
            ) : (
              <Button pzId="outputs.show" data-pz-entity-id={row.key} size="sm" variant="tertiary" onClick={() => onShow(row.home)}>
                Show me: {PHASE_NAME[row.home] ?? row.home}
              </Button>
            )
          )}
          {canRerun && (
            <Button pzId="outputs.rerun" data-pz-entity-id={row.key} size="sm" variant="agent" icon={PointIcon} disabled={busy}
              aria-label={`Draft ${row.name} from Define again`} title="Draft it again from what the project holds now; new drafts wait for your review" onClick={() => onRerun(row)}>
              Draft from Define
            </Button>
          )}
          {canRegenerate && (
            <Button pzId="outputs.regenerate" data-pz-entity-id={row.key} size="sm" variant="agent" aria-label={`Regenerate ${row.name}`} onClick={() => onRegenerate(row.ref)}>
              Regenerate
            </Button>
          )}
          {row.status === 'stale' && (
            <Button pzId="outputs.keep" data-pz-entity-id={row.key} size="sm" variant="tertiary" onClick={() => onKeep(row.key)}>
              Keep it as it is
            </Button>
          )}
        </div>
      )}
      <DownloadArtifact item={item} outputKey={row.key} name={row.name} />
    </li>
  )
}

/** The path editor inside the panel: the same Your path screen as at the start. */
function EditPath({ item, onSave, onCancel }) {
  const plan = planOf(item)
  const [selection, setSelection] = useState(() => selectionOf(item))
  const [order, setOrder] = useState(() => plan.order ?? [])
  const [settings, setSettings] = useState(() => plan.settings ?? {})
  const recommended = useMemo(() => (item.intakeAnswers && Object.keys(item.intakeAnswers).length
    ? recommend(item.intakeAnswers)
    : { outputs: derivedSelection(item), from: 'what this project holds' }), [item])
  return (
    <div>
      <PathScreen selection={selection} onSelection={setSelection} order={order} onOrder={setOrder} settings={settings} onSettings={setSettings}
        recommended={recommended} item={item}
        context={{ statement: item.problemStatement ?? '', answers: item.intakeAnswers ?? {}, item }}
        actions={(
          <>
            <Button pzId="outputs.edit.cancel" variant="secondary" onClick={onCancel}>Cancel</Button>
            <Button pzId="outputs.edit.save" variant="primary" disabled={!selection.length} onClick={() => onSave(selection, { order, settings })}>Save the path</Button>
          </>
        )} />
    </div>
  )
}

/**
 * The header button and the panel. `s` is the project's useSprint; `onShow`
 * opens a phase; `onRegenerate(stageKey)` re-runs one analysis stage (idea
 * projects only).
 */
export default function OutputsPanel({ s, onShow, onStart = null, onRegenerate = null }) {
  const { item } = s
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [said, setSaid] = useState(null)
  const env = { running: s.running, generating: s.generating }
  const rows = outputRows(item, env)
  const counts = outputCounts(item, env)
  const client = isClientProject(item)
  const plan = planOf(item)
  // "Not in your path" elsewhere in the project opens the editor here (editPath.js).
  useEffect(() => {
    const show = () => { setSaid(null); setOpen(true); setEditing(true) }
    window.addEventListener(EDIT_PATH_EVENT, show)
    return () => window.removeEventListener(EDIT_PATH_EVENT, show)
  }, [])

  async function save(selection, opts) {
    const r = changePath(s.latest.current ?? item, selection, opts)
    await s.save(r.item)
    const bits = [
      r.newSteps.length && `Added ${r.newSteps.length === 1 ? 'one step' : `${r.newSteps.length} steps`}, not started yet.`,
      r.kept.length && `Back on the path with what it already made: ${r.kept.length}.`,
      r.removed.length && `Removed ${r.removed.length === 1 ? 'one output' : `${r.removed.length} outputs`} from the path; what ${r.removed.length === 1 ? 'it' : 'they'} made is kept.`,
    ].filter(Boolean)
    setSaid(bits.length ? `Path saved (version ${r.item.pathPlan.version}). ${bits.join(' ')}` : 'Path saved. Nothing changed in the steps.')
    setEditing(false)
  }
  const close = () => { setOpen(false); setEditing(false); setSaid(null) }
  const [rerunning, setRerunning] = useState(null)
  // Draft a stale client output again, in its phase. What you accepted stays; the new drafts wait for review.
  async function rerun(row) {
    const sec = RERUN[row.ref]
    close()
    if (row.home) onShow(row.home)
    setRerunning(row.key)
    showToast({ severity: 'info', title: `Drafting ${row.name} again`, body: 'Agent .0 is drafting it again from what the project holds now.', durationMs: 4000 })
    try {
      const r = sec === 'hypotheses' ? await draftFromFrame(s) : await draftSection(s, sec)
      if (r.stopped) return
      if (r.problem && !r.added?.length && !/nothing usable|nothing new|no new/i.test(r.problem)) showToast({ severity: 'error', title: `Nothing new for ${row.name}`, body: r.problem, durationMs: 8000 })
      // Nothing new from the model: what is there is up to date, so the card is no longer stale (user, 2026-12-07).
      else if (!r.added?.length) {
        await s.save(keepAsIs(s.latest.current, row.key))
        showToast({ severity: 'success', title: `${row.name} is up to date`, body: 'Agent .0 found nothing new to add, so it is no longer marked stale.', durationMs: 6000 })
      }
      else showToast({ severity: 'success', title: `${r.added.length} new ${r.added.length === 1 ? 'draft' : 'drafts'} for ${row.name}`, body: `Review them in ${SECTIONS[sec]?.title ?? 'the register'}. What you accepted before is kept.`, durationMs: 8000 })
    } finally {
      setRerunning(null)
    }
  }

  const summary = `${counts.done} of ${counts.total} done${counts.review ? `, ${counts.review} to review` : ''}`
  return (
    <>
      <Button pzId="sprint.outputs" variant="secondary" size="sm" icon={Layers} aria-haspopup="dialog" onClick={() => setOpen(true)}
        title={counts.stale ? `${counts.stale} ${counts.stale === 1 ? 'output is' : 'outputs are'} stale: made before something it depends on changed` : undefined}>
        {/* "9/14 done" on the button (user, 2026-12-08); screen readers hear "9 of 14 done". */}
        Outputs: <span aria-hidden="true">{counts.done}/{counts.total} done</span><span className="sr-only">{counts.done} of {counts.total} done</span>{counts.review ? `, ${counts.review} to review` : ''}
        {/* A stale output is flagged on the button itself (user, 2026-12-06). */}
        {counts.stale > 0 && (
          <span data-pz-id="sprint.outputs.stale" className="-mr-1 inline-flex items-center gap-1 rounded-pill bg-drop-tint px-2 py-0.5 text-caption font-semibold text-heading">
            <AlertTriangle size={14} strokeWidth={2} className="text-drop-accent" aria-hidden="true" />
            {counts.stale} stale
          </span>
        )}
      </Button>
      <Dialog open={open} onClose={close} pzId="outputs.panel" width={editing ? 'max-w-[760px]' : 'max-w-[1100px]'} surface="bg-canvas" title={editing ? 'Edit your path' : 'Outputs'}
        description={editing
          ? 'Add or remove outputs. What is already made stays on the project; only new steps start from the beginning.'
          : 'What your path makes, and where each output stands. Statuses are worked out by PointZero from the project.'}
        close={<Button pzId="outputs.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={close} />}>
        {editing ? (
          <EditPath item={item} onCancel={() => setEditing(false)} onSave={save} />
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
              {/* A count per status, in the cards' colours. */}
              <ul aria-label="Outputs by status" className="flex flex-wrap gap-2">
                {ORDER.map((st) => {
                  const n = rows.filter((r) => !r.skip && r.status === st).length
                  return n ? <li key={st}><StatusMark status={st} label={`${STATUS[st]?.label ?? st}: ${n}`} /></li> : null
                })}
              </ul>
              {/* No "Draft everything" button (user, 2026-12-07): each output has its tab, and Start opens it. */}
              <Button pzId="outputs.edit" variant="secondary" size="sm" className="ml-auto" onClick={() => { setSaid(null); setEditing(true) }}>Edit path: add or remove outputs</Button>
            </div>
            <p className="text-caption font-normal text-ink-soft">
              {summary}. {plan.derived ? 'This project was started before paths, so PointZero worked this path out from what it holds.' : `Path version ${plan.version}.`}
            </p>
            {said && <p role="status" className="text-caption text-ink-soft">{said}</p>}
            <ol className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {rows.map((r) => (
                <Row key={r.key} item={item} row={r} client={client} busy={s.running || !!s.generating || !!rerunning} onRerun={rerun}
                  onEditPath={() => { setSaid(null); setEditing(true) }}
                  onShow={(phase) => { close(); onShow(phase) }}
                  onStart={onStart ? (row) => { close(); onStart(row) } : null}
                  onRegenerate={onRegenerate ? (ref) => { close(); onRegenerate(ref) } : null}
                  onKeep={(key) => s.save(keepAsIs(s.latest.current ?? item, key))} />
              ))}
            </ol>
          </div>
        )}
      </Dialog>
    </>
  )
}
