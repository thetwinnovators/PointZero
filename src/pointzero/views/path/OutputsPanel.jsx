// src/pointzero/views/path/OutputsPanel.jsx — Your outputs (One Start,
// Curated Path update CP-13 and CP-14; phase P4).
//
// Always in the project header: what the path makes and where each output
// stands (not started, in progress, done, needs review, stale), with Show me,
// Regenerate and Keep as it is, and Edit path to add or remove outputs
// mid-project. Changing the path never deletes anything: what an output made
// stays on the project; only new steps start as "not started".
//
// Statuses come from outputState.js (code); this file only shows them.

import { useMemo, useState } from 'react'
import { Layers, CheckCircle2, Circle, Loader2, ClipboardCheck, AlertTriangle, CircleDashed, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import PathScreen from './PathScreen.jsx'
import DownloadArtifact from './DownloadArtifact.jsx'
import { outputRows, outputCounts, planOf, selectionOf, changePath, keepAsIs, derivedSelection, STATUS } from '../../core/outputState.js'
import { recommend } from '../../core/questionnaire.js'
import { isClientProject } from '../../core/clientDiscovery.js'

const MARK = {
  'not-started': { icon: Circle, cls: 'text-ink' },
  'in-progress': { icon: Loader2, cls: 'text-primary animate-spin' },
  done: { icon: CheckCircle2, cls: 'text-build' },
  'needs-review': { icon: ClipboardCheck, cls: 'text-park-accent' },
  stale: { icon: AlertTriangle, cls: 'text-drop-accent' },
}

/** The status as an icon and a word, never colour alone. */
function StatusMark({ status }) {
  const m = MARK[status] ?? MARK['not-started']
  const Icon = m.icon
  return (
    <span className="inline-flex items-center gap-1.5 text-caption font-medium text-ink">
      <Icon size={14} strokeWidth={1.5} className={m.cls} aria-hidden="true" />
      {STATUS[status]?.label ?? status}
    </span>
  )
}

const PHASE_NAME = {
  define: 'Define', analyse: 'Analyse', decide: 'Decide', build: 'Build',
  frame: 'Frame', business: 'Understand the business', users: 'Understand users and intents', research: 'CX and UX research', validate: 'Hypotheses and validation plan',
}

function Row({ item, row, client, busy, onShow, onRegenerate, onKeep }) {
  const stageOut = row.kind === 'stage'
  const canRegenerate = !!onRegenerate && stageOut && row.home && (row.status === 'stale' || row.status === 'done') && !busy
  return (
    <li data-pz-id="outputs.row" data-output={row.key} className="flex flex-col gap-2 border-b border-line px-6 py-4 last:border-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-body font-medium text-ink">{row.name}</span>
        {row.skip ? <span className="inline-flex items-center gap-1.5 text-caption font-medium text-ink"><CircleDashed size={14} strokeWidth={1.5} aria-hidden="true" />Skipped for now</span> : <StatusMark status={row.status} />}
      </div>
      {row.note && <p className="text-caption font-normal text-ink-soft">{row.note}</p>}
      {row.autoAdded && row.reason && <p className="text-caption font-normal text-ink-soft">Added for you: {row.reason}</p>}
      {!row.home && (
        <p className="text-caption font-normal text-ink-soft">
          {client ? 'Client projects do not show this output yet; idea projects do.' : 'Idea projects do not show this output yet; client projects do.'}
        </p>
      )}
      {(row.home || canRegenerate || row.status === 'stale') && (
        <div className="flex flex-wrap gap-2">
          {row.home && (
            <Button pzId="outputs.show" data-pz-entity-id={row.key} size="sm" variant="secondary" onClick={() => onShow(row.home)}>
              Show me: {PHASE_NAME[row.home] ?? row.home}
            </Button>
          )}
          {canRegenerate && (
            <Button pzId="outputs.regenerate" data-pz-entity-id={row.key} size="sm" variant={row.status === 'stale' ? 'secondary' : 'tertiary'} onClick={() => onRegenerate(row.ref)}>
              Regenerate {row.name}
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
export default function OutputsPanel({ s, onShow, onRegenerate = null }) {
  const { item } = s
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [said, setSaid] = useState(null)
  const env = { running: s.running, generating: s.generating }
  const rows = outputRows(item, env)
  const counts = outputCounts(item, env)
  const client = isClientProject(item)
  const plan = planOf(item)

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

  const summary = `${counts.done} of ${counts.total} done${counts.stale ? `, ${counts.stale} stale` : ''}${counts.review ? `, ${counts.review} to review` : ''}`
  return (
    <>
      <Button pzId="sprint.outputs" variant="secondary" size="sm" icon={Layers} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Your outputs: {summary}
      </Button>
      <Dialog open={open} onClose={close} pzId="outputs.panel" width="max-w-[760px]" title={editing ? 'Edit your path' : 'Your outputs'}
        description={editing
          ? 'Add or remove outputs. What is already made stays on the project; only new steps start from the beginning.'
          : 'What your path makes, and where each output stands. Statuses are worked out by PointZero from the project.'}
        close={<Button pzId="outputs.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={close} />}>
        {editing ? (
          <EditPath item={item} onCancel={() => setEditing(false)} onSave={save} />
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-3">
              <p className="text-body text-ink">
                {summary}. {plan.derived ? 'This project was started before paths, so PointZero worked this path out from what it holds.' : `Path version ${plan.version}.`}
              </p>
              {said && <p role="status" className="text-caption text-ink-soft">{said}</p>}
              <div className="flex flex-wrap gap-2">
                <Button pzId="outputs.edit" variant="secondary" size="sm" onClick={() => { setSaid(null); setEditing(true) }}>Edit path: add or remove outputs</Button>
              </div>
            </div>
            <ol className="-mx-6 flex flex-col border-t border-line">
              {rows.map((r) => (
                <Row key={r.key} item={item} row={r} client={client} busy={s.running || !!s.generating}
                  onShow={(phase) => { close(); onShow(phase) }}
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
