// src/pointzero/views/project/StageRail.jsx — the left rail inside a project
// (user, 2026-12-09, project stages mockup): Project overview, the project's
// stages and, under the open one, only its tabs' sub-tabs. No sub-sub tabs:
// the tabs themselves hide their own bar of sub-tabs (railContext.js).

import { CheckCircle2, Lock, Loader2, LayoutGrid, AlertTriangle, UserPlus } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { stageState, stageEntry, railParts } from '../../core/stages.js'
import { stageMembers } from '../../core/team.js'
import { useGeneratingTabs } from '../sprint/useGeneratingTabs.js'
import { showToast } from '../../ui/toastStore.js'
import { Avatar } from '../team/TeamBar.jsx'

// A rail row: the library's quiet button, full width and left-aligned, 14 px or more.
const ROW = 'h-auto! min-h-9 w-full justify-start! text-left text-body!'
const WORD = { done: 'Done', locked: 'Locked', attention: 'Needs attention', open: 'To do' }

function StageMark({ n, state, on }) {
  if (state === 'done') return <CheckCircle2 size={22} strokeWidth={2} className="shrink-0 text-build" aria-hidden="true" />
  if (state === 'locked') return <Lock size={18} strokeWidth={1.75} className="mx-0.5 shrink-0 text-ink-muted" aria-hidden="true" />
  if (state === 'attention') return <AlertTriangle size={20} strokeWidth={1.75} className="shrink-0 text-drop-accent" aria-hidden="true" />
  return (
    <span aria-hidden="true" className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-pill text-caption font-semibold ${on ? 'bg-bar text-page' : 'bg-subtle text-heading'}`}>{n}</span>
  )
}

/** A link in the rail: a sub-tab, or a tab with none. */
function RailLink({ pzId, entity, on, locked, busy, note, onClick, children }) {
  return (
    <Button pzId={pzId} data-pz-entity-id={entity} variant="quiet" size="sm" aria-current={on ? 'page' : undefined} title={locked ? note : undefined}
      onClick={onClick}
      className={`${ROW} px-3! py-1.5 ${on ? 'bg-primary-tint! font-semibold text-heading!' : locked ? 'font-normal text-ink-muted!' : 'font-normal text-ink!'}`}>
      {busy && <Loader2 size={14} strokeWidth={2} className="shrink-0 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />}
      {locked && <Lock size={14} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />}
      <span className="min-w-0 flex-1">{children}</span>
      {busy && <span className="sr-only">(Generating)</span>}
      {locked && <span className="sr-only">(Locked: {note})</span>}
    </Button>
  )
}

export default function StageRail({ item, stages, labels, phaseStates, phase, part, nextPhase, members, busy = [], onSelect, onOverview, onInvite }) {
  const generating = useGeneratingTabs()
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
      <Button pzId="stage.rail.overview" variant="tertiary" size="sm" icon={LayoutGrid} className="self-start" onClick={onOverview}>Project overview</Button>
      <ol className="flex flex-col gap-1">
        {stages.map((st) => {
          const s = stageState(st, phaseStates)
          const open = st.phases.includes(phase)
          const spin = st.phases.some((p) => busy.includes(p))
          const entry = stageEntry(st, phaseStates, nextPhase)
          return (
            <li key={st.key} className="flex flex-col">
              <Button pzId="stage.rail.stage" data-pz-entity-id={st.key} variant="quiet" size="sm" aria-current={open ? 'step' : undefined} aria-expanded={open}
                title={s.state === 'locked' ? s.note : st.question}
                onClick={() => (entry ? select(entry) : showToast({ severity: 'info', title: `${st.label} is locked`, body: `${s.note}.`, durationMs: 6000 }))}
                className={`${ROW} gap-3! px-3! py-2 ${open ? 'bg-primary-tint! text-heading!' : s.state === 'locked' ? 'text-ink-muted!' : 'text-ink!'}`}>
                {spin ? <Loader2 size={20} strokeWidth={2} className="shrink-0 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" /> : <StageMark n={st.n} state={s.state} on={open} />}
                <span className="min-w-0 flex-1">{st.label}</span>
                <span className="sr-only">(Stage {st.n}, {WORD[s.state]}{s.note && s.state !== 'done' ? `: ${s.note}` : ''})</span>
              </Button>
              {open && (
                <div className="ml-6 mt-1 flex flex-col gap-1 border-l border-line pb-2 pl-3">
                  <p className="px-3 py-1 text-caption font-normal text-ink-soft">{st.question}</p>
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
                            busy={!parts.length && phase === p && generating.page} onClick={() => select(p)}>
                            <span className={parts.length ? 'font-semibold' : ''}>{labels[p]}</span>
                          </RailLink>
                        )}
                        {parts.length > 0 && (
                          <div className={head ? 'flex flex-col gap-0.5 pl-3' : 'flex flex-col gap-0.5'}>
                            {parts.map((x) => (
                              <RailLink key={x.id} pzId="stage.rail.part" entity={`${p}:${x.id}`} on={phase === p && activePart === x.id} locked={locked}
                                note={phaseStates[p]?.note} busy={generating.parts.has(`${p}:${x.id}`)} onClick={() => select(p, x.id)}>
                                {x.label}
                              </RailLink>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                  <div className="mt-3 flex flex-wrap items-center gap-2 px-3">
                    <span className="flex items-center -space-x-1.5" aria-label={`On ${st.label}: ${stageMembers(members, st.key).map((m) => m.name).join(', ')}`} role="img">
                      {stageMembers(members, st.key).slice(0, 4).map((m) => <Avatar key={m.id} member={m} size="sm" />)}
                    </span>
                    <Button pzId="stage.rail.invite" data-pz-entity-id={st.key} variant="inline" icon={UserPlus} className="text-caption" onClick={() => onInvite(st)}>
                      Invite to {st.label}
                    </Button>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
