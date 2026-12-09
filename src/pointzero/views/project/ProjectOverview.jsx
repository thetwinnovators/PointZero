// src/pointzero/views/project/ProjectOverview.jsx — where a project opens
// (user, 2026-12-09: "a lot of cognitive load"; mockup
// docs/pointzero/mockups/project-stages.html, approved). The title with a few
// facts, the problem statement and a short brief, then one card per stage on
// the project's path: its question, its outputs with their status, who is on
// it, and, on the current stage only, the one primary button. Stages the path
// does not use sit in one quiet line with Add to path.

import { useState } from 'react'
import { ArrowRight, Check, CheckCircle2, Circle, CircleDot, Loader2, Lock, AlertTriangle, RefreshCw, Plus, PenLine, FolderOpen, Search, Lightbulb, FlaskConical, Scale, Hammer } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Card } from '../../design/components/Misc.jsx'
import TrayPanel, { TrayCard } from '../../design/components/TrayPanel.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { projectStages, otherStages, stageState, stageEntry, currentStage, stageOutputs, stageCounts, railParts, OUTPUT_WORD } from '../../core/stages.js'
import { projectFacts, problemOf, briefLines } from '../../core/projectBrief.js'
import { stageMembers } from '../../core/team.js'
import { outputRows } from '../../core/outputState.js'
import { openEditPath } from '../path/editPath.js'
import { Avatar } from '../team/TeamBar.jsx'
import StageInvite from './StageInvite.jsx'

const MARK = {
  // Done: a large bright teal tick, no circle (user, 2026-12-09). Every mark sits in a 20 px slot so the names line up.
  done: { icon: Check, size: 20, stroke: 3, tone: 'text-action' },
  'needs-review': { icon: CircleDot, tone: 'text-copilot' },
  stale: { icon: RefreshCw, tone: 'text-drop-accent' },
  'in-progress': { icon: Loader2, tone: 'text-primary animate-spin motion-reduce:animate-none' },
  'not-started': { icon: Circle, tone: 'text-ink-muted' },
}
const STATE_CHIP = {
  done: { tone: 'build', icon: CheckCircle2, word: 'Done' },
  locked: { tone: 'neutral', icon: Lock, word: 'Not open yet' },
  attention: { tone: 'drop', icon: AlertTriangle, word: 'Needs attention' },
}
// One icon per stage, in place of its number (user, 2026-12-09).
const STAGE_ICON = { brief: FolderOpen, discovery: Search, ideation: Lightbulb, validation: FlaskConical, decision: Scale, build: Hammer }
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

function StageCard({ st, s, current, rows, holds, members, onOpen, onShow, onInvite }) {
  const counts = stageCounts(rows)
  // Needs attention wins, even on the current stage, so the card and the rail agree.
  const chip = current && s.state !== 'attention' ? { tone: 'primary', icon: CircleDot, word: counts.review ? `In progress: ${counts.review} to review` : 'In progress' } : STATE_CHIP[s.state] ?? null
  const people = stageMembers(members, st.key)
  const started = counts.done > 0 || counts.review > 0 || rows.some((r) => r.status === 'stale')
  const Icon = STAGE_ICON[st.key] ?? Circle
  return (
    <li className="flex">
      <Card as="article" radius="md" aria-labelledby={`stage-card-${st.key}`} data-pz-id="stage.card" data-pz-entity-id={st.key}
        className={`flex w-full flex-col gap-3 p-4 ${current ? 'ring-2 ring-primary' : ''}`}>
        <div className="flex items-center gap-2">
          <Icon size={24} strokeWidth={1.5} className="shrink-0 text-title" aria-hidden="true" />
          <h3 id={`stage-card-${st.key}`} className="min-w-0 flex-1 text-h4 text-title"><span className="sr-only">Stage {st.n}: </span>{st.label}</h3>
          {chip && <Chip tone={chip.tone} icon={chip.icon} className="shrink-0">{chip.word}</Chip>}
        </div>
        <p className="text-caption font-normal text-ink-soft">{st.question}</p>

        <div className="flex flex-1 flex-col gap-2 border-t border-line pt-3">
          {rows.length ? (
            <ul className="flex flex-col gap-1.5" aria-label={`${st.label} outputs`}>
              {rows.map((r) => {
                const m = MARK[r.status] ?? MARK['not-started']
                const Mark = m.icon
                return (
                  <li key={r.key} className="flex items-start gap-2 text-caption text-ink">
                    <Mark size={m.size ?? 16} strokeWidth={m.stroke ?? 2} className={`shrink-0 ${m.size ? '' : 'mx-0.5 mt-0.5'} ${m.tone}`} aria-hidden="true" />
                    <Button pzId="stage.card.output" data-pz-entity-id={r.key} variant="inline" className="text-left text-caption font-normal! text-ink! hover:text-primary!"
                      onClick={() => onShow(r.home, r.part)} title={r.note ?? undefined}>
                      {r.name}
                    </Button>
                    <span className="sr-only">({OUTPUT_WORD[r.status] ?? r.status})</span>
                  </li>
                )
              })}
            </ul>
          ) : (
            // On every path but making none of its outputs (the hypotheses on an idea's): what it holds instead.
            <p className="text-caption font-normal text-ink-soft">Nothing on your path is made here. It holds {holds.join(', ')}.</p>
          )}
          {counts.total > 0 && (
            <p className="mt-auto text-caption font-normal text-ink-soft">
              {counts.done} of {counts.total} done{counts.stale ? `, ${counts.stale} out of date` : ''}
            </p>
          )}
          {(s.state === 'locked' || s.state === 'attention') && s.note && <p className="text-caption font-normal text-ink-soft">{s.note}.</p>}
        </div>

        {/* People, invite and the stage's button on one row. */}
        <div className="flex items-center gap-2 border-t border-line pt-3">
          <span role="img" aria-label={`On ${st.label}: ${people.map((p) => p.name).join(', ')}`} className="flex items-center -space-x-1.5">
            {people.slice(0, 3).map((p) => <Avatar key={p.id} member={p} size="sm" />)}
            {people.length > 3 && <span aria-hidden="true" className="pl-3 text-caption text-ink-soft">+{people.length - 3}</span>}
          </span>
          <Button pzId="stage.card.invite" data-pz-entity-id={st.key} variant="tertiary" size="icon" icon={Plus} aria-label={`Invite to ${st.label}`} title={`Invite to ${st.label}`} onClick={onInvite} />
          <span className="flex-1" />
          {current ? (
            <Button pzId="stage.card.continue" data-pz-entity-id={st.key} variant="primary" size="sm" iconRight={ArrowRight} aria-label={`${started ? 'Continue' : 'Start'} ${st.label}`} onClick={onOpen}>
              {started ? 'Continue' : 'Start'}
            </Button>
          ) : s.state !== 'locked' && (
            <Button pzId="stage.card.open" data-pz-entity-id={st.key} variant="secondary" size="sm" aria-label={`Open ${st.label}`} onClick={onOpen}>Open</Button>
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
export default function ProjectOverview({ s, header, notice = null, phases, states, nextPhase, members, saveMembers, goTo }) {
  const { item } = s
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
  const holdsOf = (st) => st.phases.flatMap((p) => { const parts = railParts(item, p); return parts.length ? parts.map((x) => x.label.charAt(0).toLowerCase() + x.label.slice(1)) : [label[p]] })

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-3 bg-page px-10 pb-6 pt-4 shadow-raised">
        {header}
        <dl className="flex flex-wrap gap-x-8 gap-y-1 text-body text-ink">
          {facts.map((f) => (
            <div key={f.label} className="flex gap-1.5"><dt className="font-semibold text-heading">{f.label}:</dt><dd>{f.value}</dd></div>
          ))}
        </dl>
      </header>
      {notice}

      <div className="flex flex-col gap-10 px-10 py-8">
        {/* Each in the shared project container, the problem wider (user, 2026-12-09). */}
        <div className="grid items-stretch gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <TrayPanel id="overview-problem" title="Problem statement" trayClassName="flex flex-1 flex-col"
            actions={problem && (
              <Button pzId="overview.problem.edit" variant="tertiary" size="sm" icon={PenLine} onClick={() => goTo('frame')}>Edit in Define</Button>
            )}>
            <TrayCard className="flex-1">
              {problem ? (
                // Readable, not bold (user, 2026-12-09): body weight and colour, a line of about
                // 70 characters, and the statement's own paragraphs kept apart.
                <div className="flex max-w-[70ch] flex-col gap-3">
                  {problem.split(/\n+/).map((para) => para.trim()).filter(Boolean).map((para, i) => (
                    <p key={i} className="text-body font-normal leading-relaxed text-ink">{para}</p>
                  ))}
                </div>
              ) : (
                <>
                  <p className="text-body text-ink-soft">No problem statement yet. Everything PointZero makes starts from it.</p>
                  <Button pzId="overview.problem.edit" variant="secondary" size="sm" icon={PenLine} className="self-start" onClick={() => goTo('frame')}>Write it in Define</Button>
                </>
              )}
            </TrayCard>
          </TrayPanel>
          <TrayPanel id="overview-brief" title="Brief" trayClassName="flex flex-1 flex-col">
            <TrayCard className="flex-1">
              {brief.length ? (
                <ul className="flex list-disc flex-col gap-2 pl-5 text-body leading-relaxed text-ink">
                  {brief.map((b) => <li key={b.text}>{b.text}{b.assumed && <span className="text-ink-soft"> (assumed)</span>}</li>)}
                </ul>
              ) : (
                <p className="text-body text-ink-soft">Nothing more is known yet. What you add in Define shows here.</p>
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
              <StageCard key={st.key} st={st} s={stageState(st, states)} current={current?.key === st.key} rows={rowsOf(st)} holds={holdsOf(st)}
                members={members} onOpen={() => open(st)} onShow={(p, part) => goTo(p, part)} onInvite={() => setInviting(st)} />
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
