// src/pointzero/views/project/ProjectOverview.jsx — where a project opens
// (user, 2026-12-09: "a lot of cognitive load"; mockup
// docs/pointzero/mockups/project-stages.html, approved). The title with a few
// facts, the problem statement and a short brief, then one card per stage on
// the project's path: its question, its outputs with their status, who is on
// it, and, on the current stage only, the one primary button. Stages the path
// does not use sit in one quiet line with Add to path.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { listAttachments } from '../../core/api.js'
import { CheckCircle2, Circle, CircleDashed, CircleDot, Lock, AlertTriangle, Plus, PenLine, X, Maximize2, Target, ClipboardList, ListChecks, Paperclip } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Card } from '../../design/components/Misc.jsx'
import TrayPanel, { TrayCard } from '../../design/components/TrayPanel.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { projectStages, otherStages, stageState, stageEntry, currentStage, stageOutputs, stageCounts, railParts, OUTPUT_WORD } from '../../core/stages.js'
import { projectFacts, problemOf, briefLines } from '../../core/projectBrief.js'
import { stageMembers, OWNER } from '../../core/team.js'
import ProjectCover from './ProjectCover.jsx'
import { outputRows } from '../../core/outputState.js'
import { openEditPath } from '../path/editPath.js'
import { Avatar } from '../team/TeamBar.jsx'
import { usePresence } from '../team/presence.js'
import StageInvite from './StageInvite.jsx'
import { STAGE_ICON, MARK, combinedStatus } from './stageIcons.js'
// Some outputs on a page done and some not, as the rail marks it.
const PARTLY = { icon: CircleDashed, tone: 'text-primary' }
import { Dialog } from '../../design/components/Dialog.jsx'
import { ScoreGauge } from '../sprint/parts.jsx'
import { computeCompositeScore } from '../../core/shared.js'

const STATE_CHIP = {
  done: { tone: 'build', icon: CheckCircle2, word: 'Done' },
  locked: { tone: 'neutral', icon: Lock, word: 'Not open yet' },
  attention: { tone: 'drop', icon: AlertTriangle, word: 'Needs attention' },
}
// One icon per stage, in place of its number (user, 2026-12-09).
// The cards always fill the width (user, 2026-12-09): one column on a phone, then two,
// then half the stages, then every stage in one row on a wide screen. Cards in a row
// are the same height, with their buttons on one line at the foot.
const GRID = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-3',
  4: 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4',
  5: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5',
  6: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6',
}

function StageCard({ st, s, current, rows, pages, members, files = null, score = null, onOpen, onShow, onInvite }) {
  const counts = stageCounts(rows)
  // Needs attention wins, even on the current stage, so the card and the rail agree.
  const chip = current && s.state !== 'attention' ? { tone: 'primary', icon: CircleDot, word: counts.review ? `In progress: ${counts.review} to review` : 'In progress' } : STATE_CHIP[s.state] ?? null
  const people = stageMembers(members, st.key)
  // Who is on this stage right now (user, 2026-12-09: "show a simulation of which
  // card/section the invited user is currently on"), from the simulated presence the
  // workspace runs (views/team/PresenceLayer.jsx). Anyone invited can open any stage.
  const presence = usePresence()
  const here = members.filter((m) => { const p = presence.people[m.id]; return p?.here && st.phases.includes(p.phase) })
  const hereIds = new Set(here.map((m) => m.id))
  const shown = [...here, ...people.filter((p) => !hereIds.has(p.id))]
  const started = counts.done > 0 || counts.review > 0 || rows.some((r) => r.status === 'stale')
  // Nothing on it started yet: a very light teal card (user, 2026-12-09).
  const fresh = rows.length > 0 && rows.every((r) => r.status === 'not-started')
  const Icon = STAGE_ICON[st.key] ?? Circle
  return (
    <li className="flex">
      <Card as="article" radius="card" aria-labelledby={`stage-card-${st.key}`} data-pz-id="stage.card" data-pz-entity-id={st.key}
        className={`flex w-full flex-col gap-2.5 p-4 ${fresh ? 'bg-primary-tint!' : ''} ${current ? 'ring-2 ring-primary' : ''}`}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <Icon size={24} strokeWidth={1.5} className="shrink-0 text-title" aria-hidden="true" />
          <h3 id={`stage-card-${st.key}`} className="min-w-[9rem] flex-1 text-h4 text-title"><span className="sr-only">Stage {st.n}: </span>{st.label}</h3>
          {chip && <Chip tone={chip.tone} icon={chip.icon} className="shrink-0">{chip.word}</Chip>}
        </div>
        {/* Shorter cards (user, 2026-12-09: "reduce the height of all of the cards"): tighter gaps and rows. */}
        <p className="text-caption font-normal text-ink-soft">{st.question}</p>

        {/* The score, on the Decision card, as on its page (user, 2026-12-09: "place this in the
            Decision card on the overview page"). Only once the pillars are scored. */}
        {score != null && (
          <div data-pz-id="stage.card.score" data-pz-entity-id={st.key} className="border-t border-line pt-2.5">
            <ScoreGauge score={score} compact note="Computed by PointZero" />
          </div>
        )}
        <div className="flex flex-1 flex-col gap-1.5 border-t border-line pt-2">
          {/* The stage's pages, by the names and in the order of the rail (user, 2026-12-09: "This doesnt
              match what I see in this section"), each with the status of what it makes. */}
          <ul className="-mx-2 flex flex-col gap-0.5" aria-label={`${st.label} pages`}>
            {pages.map((pg) => {
              const m = pg.status ? (pg.status === 'in-progress-partial' ? PARTLY : MARK[pg.status] ?? MARK['not-started']) : null
              const Mark = m?.icon
              return (
                <li key={`${pg.phase}:${pg.part ?? ''}`} className="group relative flex items-start gap-2 rounded-xs px-2 py-0.5 text-caption text-ink transition-colors duration-150 ease-out-soft hover:bg-primary-soft/60">
                  {Mark ? <Mark size={m.size ?? 16} strokeWidth={m.stroke ?? 2} className={`shrink-0 ${m.size ? '' : 'mx-0.5 mt-0.5'} ${m.tone}`} aria-hidden="true" />
                    : <span className="w-5 shrink-0" aria-hidden="true" />}
                  <Button pzId="stage.card.output" data-pz-entity-id={`${pg.phase}:${pg.part ?? ''}`} variant="inline" className="text-left text-caption font-normal! text-ink! no-underline! group-hover:text-primary! after:absolute after:inset-0 after:content-['']"
                    onClick={() => onShow(pg.phase, pg.part)} title={pg.note ?? undefined}>
                    {pg.label}
                  </Button>
                  {pg.status && <span className="sr-only">({pg.status === 'in-progress-partial' ? 'Partly done' : OUTPUT_WORD[pg.status] ?? pg.status})</span>}
                </li>
              )
            })}
          </ul>
          {/* One row, the count and the files apart (user, 2026-12-09: "single row layout and
              improve the readability and separation"). */}
          {counts.total > 0 && (
            <p data-pz-id="stage.card.counts" data-pz-entity-id={st.key} className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xs bg-tray px-2.5 py-1.5 text-caption font-normal text-ink">
              <span className="inline-flex items-center gap-1.5">
                <ListChecks size={14} strokeWidth={1.75} className="shrink-0 text-ink-soft" aria-hidden="true" />
                <span><span className="font-semibold text-heading">{counts.done} of {counts.total}</span> done{counts.stale ? `, ${counts.stale} out of date` : ''}</span>
              </span>
              {/* The files on the brief (user, 2026-12-09: "number of files"). */}
              {files != null && (
                <>
                  <span className="h-4 w-px bg-line-field" aria-hidden="true" />
                  <span className="inline-flex items-center gap-1.5">
                    <Paperclip size={14} strokeWidth={1.75} className="shrink-0 text-ink-soft" aria-hidden="true" />
                    {files === 0 ? 'No files yet' : <span><span className="font-semibold text-heading">{files}</span> {files === 1 ? 'file' : 'files'}</span>}
                  </span>
                </>
              )}
            </p>
          )}
          {(s.state === 'locked' || s.state === 'attention') && s.note && <p className="text-caption font-normal text-ink-soft">{s.note}.</p>}
        </div>

        {/* The draft's footer (user, 2026-12-09: "this drafter footer was better"):
            the people and invite on one row, the stage's button full width under them. */}
        <div className="flex flex-col gap-2 border-t border-line pt-2.5">
          <div className="flex items-center gap-2">
            <span role="img" aria-label={`On ${st.label}: ${shown.map((p) => p.name).join(', ')}${here.length ? `. Here now: ${here.map((p) => p.name).join(', ')}` : ''}`} className="flex items-center -space-x-1.5">
              {shown.slice(0, 3).map((p) => (
                <span key={p.id} className="relative inline-flex shrink-0">
                  <Avatar member={p} size="xs" solid />
                  {/* Here now (simulated presence): a green dot on their avatar. */}
                  {hereIds.has(p.id) && <span aria-hidden="true" className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-pill border-2 border-page bg-build" />}
                </span>
              ))}
              {shown.length > 3 && <span aria-hidden="true" className="pl-3 text-caption text-ink-soft">+{shown.length - 3}</span>}
            </span>
            {/* Invite sits right beside the people (user, 2026-12-11: "make these closer together"). */}
            <Button pzId="stage.card.invite" data-pz-entity-id={st.key} variant="tertiary" size="icon" icon={Plus} aria-label={`Invite to ${st.label}`} title={`Invite to ${st.label}`}
              className="rounded-pill! border border-dashed border-ink-muted" onClick={onInvite} />
            {here.length > 0 && (
              <span data-pz-id="stage.card.here" data-pz-entity-id={st.key} aria-hidden="true" className="min-w-0 truncate text-caption font-normal text-ink-soft">
                {here.length === 1 ? `${here[0].name} is here now` : `${here.length} here now`}
              </span>
            )}
          </div>
          {current ? (
            <Button pzId="stage.card.continue" data-pz-entity-id={st.key} variant="primary" size="inner" className="w-full" onClick={onOpen}>
              {started ? 'Continue' : 'Start'} {st.label}
            </Button>
          ) : s.state !== 'locked' && (
            <Button pzId="stage.card.open" data-pz-entity-id={st.key} variant="secondary" size="inner" className="w-full" onClick={onOpen}>Open {st.label}</Button>
          )}
        </div>
      </Card>
    </li>
  )
}

/**
 * `header` is the project's title row (name, status, Review, PDF, Share);
 * `notice` what sits under it (the practice banner, a run in progress);
 * `phases` the tabs it shows, in order, with their `states`; `nextPhase` the
 * next step's tab.
 */
const paras = (text) => text.split(/\n+/).map((p) => p.trim()).filter(Boolean)

/** The problem statement, five lines at most; longer ones open in full in a dialog (user, 2026-12-09). */
function ProblemText({ text }) {
  const ref = useRef(null)
  const [long, setLong] = useState(false)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 1)
    measure()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [text])
  return (
    <div className="flex flex-col items-start gap-2">
      <p ref={ref} className="line-clamp-5 text-body font-normal leading-relaxed text-ink">{paras(text).join(' ')}</p>
      {long && (
        <Button pzId="overview.problem.full" variant="inline" icon={Maximize2} className="text-caption" onClick={() => setOpen(true)}>See the full statement</Button>
      )}
      <Dialog open={open} pzId="overview.problem.dialog" title="Problem statement" onClose={() => setOpen(false)} width="max-w-[720px]"
        close={<Button pzId="overview.problem.dialog.close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={() => setOpen(false)} />}>
        <div className="flex flex-col gap-3">
          {paras(text).map((para, i) => <p key={i} className="text-body font-normal leading-relaxed text-ink">{para}</p>)}
        </div>
      </Dialog>
    </div>
  )
}

// The score as the Decision page shows it: from the pillars, or the stored one when they cannot be computed.
function scoreOf(item) {
  if (!item.stage5?.pillars) return null
  const stored = Number(item.compositeScore)
  return computeCompositeScore(item.stage5.pillars) ?? (item.compositeScore != null && Number.isFinite(stored) ? stored : null)
}

export default function ProjectOverview({ s, header, notice = null, phases, states, nextPhase, members, saveMembers, goTo }) {
  const { item } = s
  // The files on the brief, from the local server; left out when they cannot be read, never shown as 0.
  const [fileCount, setFileCount] = useState(null)
  useEffect(() => {
    let live = true
    listAttachments(item.id).then((r) => { if (live) setFileCount((r?.attachments ?? []).length) }).catch(() => {})
    return () => { live = false }
  }, [item.id])
  const [inviting, setInviting] = useState(null)
  const keys = phases.map((p) => p.id)
  const stages = projectStages(keys)
  const others = otherStages(keys)
  const current = currentStage(stages, states, nextPhase)
  const rows = outputRows(item, { running: s.running, generating: s.generating })
  const facts = projectFacts(item)
  const problem = problemOf(item)
  const brief = briefLines(item)
  const open = (st) => { const p = stageEntry(st, states, nextPhase); if (p) goTo(p) }
  const label = Object.fromEntries(phases.map((p) => [p.id, p.label]))
  // The brief itself is the first thing Brief & files holds, done once Define is (an idea's path makes nothing there).
  const rowsOf = (st) => {
    const mine = stageOutputs(st, rows)
    if (!st.phases.includes('frame') || mine.some((r) => r.home === 'frame')) return mine
    return [{ key: 'brief', name: 'The brief', home: 'frame', part: null, status: states.frame?.state === 'done' ? 'done' : 'not-started', note: states.frame?.note ?? null }, ...mine]
  }
  // A page's status, as the stage rail shows it (StageRail.jsx): the outputs made there, the one that needs you most.
  const statusOf = (p, pt) => {
    const own = combinedStatus(rows.filter((r) => !r.skip && r.home === p && (pt == null || r.part === pt)).map((r) => r.status))
    if (own || p !== 'frame') return own
    return states.frame?.state === 'done' ? 'done' : 'not-started'   // Define: the brief itself
  }
  const pagesOf = (st) => st.phases.flatMap((p) => {
    const parts = railParts(item, p)
    return parts.length
      ? parts.map((x) => ({ phase: p, part: x.id, label: x.label, status: statusOf(p, x.id) }))
      : [{ phase: p, part: null, label: label[p], status: statusOf(p), note: p === 'frame' ? states.frame?.note ?? null : null }]
  })

  return (
    // The whole overview slides down with the global nav when it opens (user, 2026-12-09), so they never overlap.
    <div data-pz-project-head="" className="pz-project-head flex flex-col">
      <header className="flex flex-col gap-3 bg-page px-10 pb-6 pt-4 shadow-raised">
        {header}
        {/* 14 px (user, 2026-12-09). Path is edited in the path editor; Access shows who is on the project. */}
        <dl className="flex flex-wrap items-center gap-x-8 gap-y-2 text-caption text-ink">
          {facts.map((f) => (
            <div key={f.label} className="flex items-center gap-1.5">
              <dt className="font-semibold text-heading">{f.label}:</dt>
              <dd className="flex items-center">
                {f.label === 'Path'
                  ? <Button pzId="overview.path.edit" variant="inline" iconRight={PenLine} className="text-caption font-normal! text-ink! hover:text-primary!" title="Change the outputs on this project's path" onClick={() => openEditPath()}>{f.value}</Button>
                  : f.value}
              </dd>
            </div>
          ))}
          <div className="flex items-center gap-1.5">
            <dt className="font-semibold text-heading">Access:</dt>
            <dd role="img" aria-label={[OWNER, ...members].map((m) => m.name).join(', ')} className="flex items-center -space-x-1.5">
              {[OWNER, ...members].slice(0, 6).map((m) => <Avatar key={m.id} member={m} size="xs" solid />)}
              {members.length > 5 && <span aria-hidden="true" className="pl-3 text-caption text-ink-soft">+{members.length - 5}</span>}
            </dd>
          </div>
        </dl>
      </header>
      {notice}

      <div className="flex flex-col gap-10 px-10 py-8">
        {/* Each in the shared project container, the problem wider (user, 2026-12-09). */}
        <div className="grid items-stretch gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <TrayPanel id="overview-problem" title="Problem statement" icon={Target} trayClassName="flex flex-1 flex-col"
            actions={problem && (
              <Button pzId="overview.problem.edit" variant="tertiary" size="sm" icon={PenLine} onClick={() => goTo('frame')}>Edit in Define</Button>
            )}>
            <TrayCard className="@container flex-1">
              <div className="grid items-start gap-5 @2xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <ProjectCover item={item} className="h-40 @2xl:h-48" />
              <div className="flex min-w-0 flex-col gap-3">
              {problem ? (
                <ProblemText text={problem} />
              ) : (
                <>
                  <p className="text-body text-ink-soft">No problem statement yet. Everything PointZero makes starts from it.</p>
                  <Button pzId="overview.problem.edit" variant="secondary" size="sm" icon={PenLine} className="self-start" onClick={() => goTo('frame')}>Write it in Define</Button>
                </>
              )}
              </div>
              </div>
            </TrayCard>
          </TrayPanel>
          <TrayPanel id="overview-brief" title="Brief" icon={ClipboardList} trayClassName="flex flex-1 flex-col"
            actions={brief.length > 0 && (
              // The brief is your Define answers; edit them there (user, 2026-12-09).
              <Button pzId="overview.brief.edit" variant="tertiary" size="sm" icon={PenLine} onClick={() => goTo('frame')}>Edit the brief</Button>
            )}>
            <TrayCard className="flex-1">
              {brief.length ? (
                <ul className="flex list-disc flex-col gap-2 pl-5 text-body leading-relaxed text-ink">
                  {brief.map((b) => <li key={b.text}>{b.text}{b.assumed && <span className="text-ink-soft"> (assumed)</span>}</li>)}
                </ul>
              ) : (
                <>
                  <p className="text-body text-ink-soft">Nothing more is known yet. What you add in Define shows here.</p>
                  <Button pzId="overview.brief.edit" variant="secondary" size="sm" icon={PenLine} className="self-start" onClick={() => goTo('frame')}>Add to the brief in Define</Button>
                </>
              )}
            </TrayCard>
          </TrayPanel>
        </div>

        <section aria-labelledby="overview-stages" className="flex flex-col gap-5">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h2 id="overview-stages" className="text-h2 text-heading">Stages</h2>
            <p className="text-body text-ink-soft">{stages.length} {stages.length === 1 ? 'stage' : 'stages'} in this project's path. Each holds its own outputs and people.</p>
          </div>
          <ol className={`grid gap-4 ${GRID[stages.length] ?? GRID[6]}`}>
            {stages.map((st) => (
              <StageCard key={st.key} st={st} s={stageState(st, states)} current={current?.key === st.key} rows={rowsOf(st)} pages={pagesOf(st)}
                members={members} files={st.key === 'brief' ? fileCount : null} score={st.key === 'decision' ? scoreOf(item) : null} onOpen={() => open(st)} onShow={(p, part) => goTo(p, part)} onInvite={() => setInviting(st)} />
            ))}
          </ol>
          {others.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-dashed border-line px-6 py-4 text-body text-ink">
              <p><span className="font-semibold text-heading">Not in this project's path:</span> {others.map((o) => o.label).join(', ')}.</p>
              <Button pzId="overview.add-to-path" variant="inline" onClick={openEditPath}>Add to path</Button>
            </div>
          )}
        </section>
      </div>

      <StageInvite stage={inviting} projectId={item.id} members={members} onSave={saveMembers} onClose={() => setInviting(null)} />
    </div>
  )
}
