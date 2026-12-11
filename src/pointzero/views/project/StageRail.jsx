// src/pointzero/views/project/StageRail.jsx — the left rail inside a project
// (user, 2026-12-09, project stages mockup): Project overview, the project's
// stages and, under the open one, only its tabs' sub-tabs. No sub-sub tabs:
// the tabs themselves hide their own bar of sub-tabs (railContext.js).

import { CheckCircle2, Lock, Loader2, ArrowLeft, AlertTriangle, FolderOpen, CircleDashed, MessageSquare, ClipboardCheck } from 'lucide-react'
import { setPanelOpen } from '../../core/copilot/host.js'
import { STAGE_ICON, MARK, combinedStatus } from './stageIcons.js'
import { outputRows } from '../../core/outputState.js'
import { OUTPUT_WORD } from '../../core/stages.js'
import Button from '../../design/components/Button.jsx'
import { stageState, stageEntry, railParts } from '../../core/stages.js'
import { useGeneratingTabs } from '../sprint/useGeneratingTabs.js'
import { showToast } from '../../ui/toastStore.js'
import { threadsOf } from '../../core/comments.js'

// A rail row: the library's quiet button, full width and left-aligned, 14 px or more,
// light on the dark rail (user, 2026-12-09). The open row is the bar's control grey.
const ROW = 'h-auto! min-h-9 w-full justify-start! whitespace-normal! text-left text-body! hover:bg-page/10! hover:text-page!'
// The tab or sub-tab you are on: a teal row, the one bright thing in the rail (user, 2026-12-09).
const ON = 'bg-signal! font-semibold! text-page! hover:bg-signal! hover:text-page!'
const WORD = { done: 'Done', locked: 'Locked', attention: 'Needs attention', open: 'To do' }

// The stage's own icon (user, 2026-12-09: "use the icons and not the numbers"), teal where you are;
// its state as a small mark at the row's end: done, needs attention or locked.
function StageIcon({ k, on, state }) {
  const Icon = STAGE_ICON[k] ?? FolderOpen
  return <Icon size={20} strokeWidth={1.75} className={`shrink-0 ${on ? 'text-signal' : state === 'locked' ? 'text-page/50' : 'text-page/80'}`} aria-hidden="true" />
}

function StateMark({ state }) {
  if (state === 'done') return <CheckCircle2 size={16} strokeWidth={2} className="shrink-0 text-signal" aria-hidden="true" />
  if (state === 'locked') return <Lock size={14} strokeWidth={1.75} className="shrink-0 text-page/50" aria-hidden="true" />
  if (state === 'attention') return <AlertTriangle size={16} strokeWidth={1.75} className="shrink-0 text-drop-accent" aria-hidden="true" />
  return null
}

/** A link in the rail: a sub-tab, or a tab with none. */
// Before the name, as on the stage cards; white on the teal row you are on.
function OutputMark({ status, on }) {
  if (!status) return <span className="w-5 shrink-0" aria-hidden="true" />
  if (status === 'in-progress-partial') return <CircleDashed size={16} strokeWidth={2} className={`mx-0.5 mt-0.5 shrink-0 ${on ? 'text-page' : 'text-signal'}`} aria-hidden="true" />
  const m = MARK[status] ?? MARK['not-started']
  const Mark = m.icon
  return <Mark size={m.size ? 20 : 16} strokeWidth={m.stroke ?? 2} className={`shrink-0 ${m.size ? '' : 'mx-0.5 mt-0.5'} ${on ? 'text-page' : m.dark}`} aria-hidden="true" />
}

const STATUS_WORD = (s) => (s === 'in-progress-partial' ? 'Partly done' : OUTPUT_WORD[s] ?? s)

function RailLink({ pzId, entity, on, locked, busy, note, group = false, status = null, onClick, children }) {
  return (
    <Button pzId={pzId} data-pz-entity-id={entity} variant="quiet" size="sm" aria-current={on ? 'page' : undefined} title={locked ? note : undefined}
      onClick={onClick}
      className={`${group ? ROW.replace('text-body!', 'text-card-label!') : ROW} items-start! px-2! py-1.5 ${on ? ON : group ? 'min-h-7! uppercase tracking-[0.05em] font-semibold! text-page/60!' : locked ? 'font-normal! text-page/60!' : 'font-normal! text-page/80!'}`}>
      {busy && <Loader2 size={14} strokeWidth={2} className="shrink-0 animate-spin text-signal motion-reduce:animate-none" aria-hidden="true" />}
      {locked && <Lock size={14} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />}
      {!busy && !locked && !group && <OutputMark status={status} on={on} />}
      <span className="min-w-0 flex-1">{children}</span>
      {!busy && !locked && status && <span className="sr-only">({STATUS_WORD(status)})</span>}
      {busy && <span className="sr-only">(Generating)</span>}
      {locked && <span className="sr-only">(Locked: {note})</span>}
    </Button>
  )
}

export default function StageRail({ item, stages, labels, phaseStates, phase, part, nextPhase, busy = [], onSelect, onOverview }) {
  const generating = useGeneratingTabs()
  const rows = outputRows(item)
  // Open threads, as on the .0 panel's Comments tab (user, 2026-12-10: "show the number of comments").
  const openComments = threadsOf(item).filter((t) => t.status === 'open').length
  // The state of what a tab or sub-tab makes, as on the stage cards (user, 2026-12-09).
  const statusOf = (p, pt) => {
    if (p === 'frame') return pt === 'files' ? null : phaseStates.frame?.state === 'done' ? 'done' : 'not-started'
    return combinedStatus(rows.filter((r) => !r.skip && r.home === p && (pt === undefined || r.part === pt)).map((r) => r.status))
  }
  const select = (p, pt = null) => {
    const st = phaseStates[p]
    if (st?.state === 'locked') {
      showToast({ severity: 'info', title: `${labels[p]} is locked`, body: `${st.note}.`, durationMs: 6000 })
      return
    }
    onSelect(p, pt)
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    window.scrollTo?.({ top: 0, behavior: reduce ? 'auto' : 'smooth' })
  }
  return (
    <nav aria-label="Project stages" data-pz-id="stage.rail" className="flex flex-col gap-4">
      <Button pzId="stage.rail.overview" variant="tertiary" size="sm" icon={ArrowLeft} className="self-start text-page! hover:bg-bar-control!" onClick={onOverview}>Back to project overview</Button>
      <p className="px-3 text-caption font-semibold text-page/70">Stages</p>
      {/* Each stage set apart by a rule; the open one sits in its own lighter panel. */}
      <ol className="-mt-2 flex flex-col divide-y divide-bar-control">
        {stages.map((st) => {
          const s = stageState(st, phaseStates)
          const open = st.phases.includes(phase)
          const spin = st.phases.some((p) => busy.includes(p))
          const entry = stageEntry(st, phaseStates, nextPhase)
          return (
            <li key={st.key} className="py-2">
              <div className={open ? 'flex flex-col rounded-card bg-bar-control p-2' : 'flex flex-col'}>
              <Button pzId="stage.rail.stage" data-pz-entity-id={st.key} variant="quiet" size="sm" aria-current={open ? 'step' : undefined} aria-expanded={open}
                title={s.state === 'locked' ? s.note : st.question}
                onClick={() => (entry ? select(entry) : showToast({ severity: 'info', title: `${st.label} is locked`, body: `${s.note}.`, durationMs: 6000 }))}
                className={`${ROW} items-start! gap-3! px-3! py-2 ${open ? 'font-semibold text-page!' : s.state === 'locked' ? 'font-normal! text-page/60!' : 'font-normal! text-page/70!'}`}>
                {spin ? <Loader2 size={20} strokeWidth={2} className="shrink-0 animate-spin text-signal motion-reduce:animate-none" aria-hidden="true" /> : <StageIcon k={st.key} state={s.state} on={open} />}
                <span className="min-w-0 flex-1">{st.label}</span>
                <StateMark state={s.state} />
                <span className="sr-only">(Stage {st.n}, {WORD[s.state]}{s.note && s.state !== 'done' ? `: ${s.note}` : ''})</span>
              </Button>
              {open && (
                // Three levels, set in from the stage's name (user, 2026-12-09: "not clear what the
                // true navigation structure is"): its question, then its tabs, a tab with sub-tabs
                // heading them on a thin line. Set in only a little, so long names fit (user, 2026-12-09: "reduce the spacing on the left").
                <div className="mt-1 flex flex-col gap-3 pb-1 pl-1">
                  {/* No question here (user, 2026-12-09: "remove the questions"); it shows on hover on the stage's name. */}
                  {st.phases.map((p) => {
                    const parts = railParts(item, p)
                    const locked = phaseStates[p]?.state === 'locked'
                    const activePart = parts.some((x) => x.id === part) ? part : parts[0]?.id
                    // A stage with one tab lists its sub-tabs; with two, each tab heads its own.
                    const head = st.phases.length > 1 || !parts.length
                    return (
                      <div key={p} className="flex flex-col gap-0.5">
                        {head && (
                          <RailLink pzId="stage.rail.tab" entity={p} on={phase === p && !parts.length} locked={locked} note={phaseStates[p]?.note}
                            group={parts.length > 0} status={parts.length ? null : statusOf(p)} busy={!parts.length && phase === p && generating.page} onClick={() => select(p)}>
                            {labels[p]}
                          </RailLink>
                        )}
                        {parts.length > 0 && (
                          <div className={head ? 'ml-2 flex flex-col gap-0.5 border-l border-page/15 pl-1' : 'flex flex-col gap-0.5'}>
                            {parts.map((x) => (
                              <RailLink key={x.id} pzId="stage.rail.part" entity={`${p}:${x.id}`} on={phase === p && activePart === x.id} locked={locked}
                                note={phaseStates[p]?.note} status={statusOf(p, x.id)} busy={generating.parts.has(`${p}:${x.id}`)} onClick={() => select(p, x.id)}>
                                {x.label}
                              </RailLink>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
              </div>
            </li>
          )
        })}
      </ol>
      {/* The project's comments and audit, one click from any stage (user, 2026-12-10). They open those tabs of the side panel. */}
      <div className="flex flex-col items-start gap-1 border-t border-bar-control pt-3">
        <Button pzId="stage.rail.comments" variant="tertiary" size="sm" icon={MessageSquare} className="text-page! hover:bg-bar-control!" aria-label={openComments ? `Comments: ${openComments} open` : 'Comments'} onClick={() => setPanelOpen(true, 'comments')}>Comments{openComments > 0 && <span data-pz-id="stage.rail.comments-count" aria-hidden="true" className="inline-flex h-5 min-w-6 items-center justify-center rounded-pill bg-primary px-2 text-caption font-semibold text-page">{openComments}</span>}</Button>
        <Button pzId="stage.rail.audit" variant="tertiary" size="sm" icon={ClipboardCheck} className="text-page! hover:bg-bar-control!" onClick={() => setPanelOpen(true, 'audit')}>Project activities</Button>
      </div>
    </nav>
  )
}
