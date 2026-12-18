// src/pointzero/views/client/QuestionsToAsk.jsx — "Questions to ask", the last
// section of the Hypotheses & validation plan tab, under the Register
// (questions-to-ask/PLAN.md and mockup, approved 2026-12-08).
//
// Each question comes from a gap code found in the project. You can write
// your own, or have .0 draft them; its drafts wait for you. Priority and
// evidence are computed; an answer moves a hypothesis only through the
// register's own rules. "Take to the meeting" prints what the filters show.

import { useEffect, useMemo, useRef, useState } from 'react'
import { isClientProject } from '../../core/clientDiscovery.js'
import { useSearchParams } from 'react-router-dom'
import { CheckCheck, Download, MessagesSquare, PenLine, Plus, Printer, SearchX, Square, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { SelectField } from '../../design/components/Field.jsx'
import { PointIcon } from '../../design/components/Logo.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { Card, EmptyState, Segmented } from '../../design/components/Misc.jsx'
import { ChoiceChips, FilterChip } from '../../design/components/Tag.jsx'
import { showToast } from '../../ui/toastStore.js'
import { hypothesisRefs, withRefs } from '../../core/hypotheses.js'
import {
  AUDIENCES, Q_TYPES, PRIORITY_ORDER, audienceLabel, questionsOf, isDraft, summary, filterQuestions, groupQuestions, supportsChoices, gapCounts, openGaps,
  addQuestion, updateQuestion, acceptQuestion, acceptAllQuestions, removeQuestion, setQuestionStatus, recordAnswer, priorityOf,
} from '../../core/questions.js'
import QuestionCard from './QuestionCard.jsx'
import QuestionForm from './QuestionForm.jsx'
import RecordAnswer from './RecordAnswer.jsx'
import { draftQuestions, draftFollowUps } from './draftQuestions.js'
import FrameFirst from './FrameFirst.jsx'
import { meetingHtml, downloadMeetingPdf, printMeetingSheet } from './meetingSheet.js'

const SHOWN = 4

/** A chip's label: what a screen reader hears in `name`, what you see in `children`. */
function Named({ name, children }) {
  return <><span className="sr-only">{name}</span><span aria-hidden="true">{children}</span></>
}

/** `onAddHypothesis()` opens the register's add form, for a project with nothing to link a question to. */
// The filters as the tab opens: every question still to ask.
const NO_FILTERS = { audience: 'all', type: 'all', priority: 'all', status: 'active', supports: 'all' }

export default function QuestionsToAsk({ s, onShowHypothesis, onEditHypothesis, onAddHypothesis = null, asPage = false }) {
  const { item } = s
  const [, setParams] = useSearchParams()
  const refs = useMemo(() => hypothesisRefs(item), [item])
  const [filters, setFilters] = useState(NO_FILTERS)
  const [by, setBy] = useState('audience')
  const [adding, setAdding] = useState(false)       // false, true, or the audience a new question starts with
  const addForm = useRef(null)
  const [editing, setEditing] = useState(null)
  const [answering, setAnswering] = useState(null)
  const [drafting, setDrafting] = useState(null)       // null | 'all' | an audience
  const [following, setFollowing] = useState(null)     // the question whose follow-ups are drafting
  const [expanded, setExpanded] = useState({})
  const [sheetOpen, setSheetOpen] = useState(false)
  const abort = useRef(null)
  useEffect(() => () => abort.current?.abort(), [])
  // The form opens above the groups: bring it into view, with the cursor in the question.
  useEffect(() => {
    if (!adding) return
    const box = addForm.current
    box?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    box?.querySelector('textarea')?.focus({ preventScroll: true })
  }, [adding])

  const all = questionsOf(item)
  const sum = summary(item)
  const gaps = gapCounts(item)
  const totalGaps = Object.values(gaps).reduce((a, b) => a + b, 0)
  // An idea project's brief is its problem in Problem definition (user, 2026-12-08).
  const client = isClientProject(item)
  const briefPhase = client ? 'frame' : 'define'
  const hasBrief = !!String((client ? item.clientProfile?.problemYours : item.problemStatement) ?? '').trim()
  const list = filterQuestions(item, filters)
  const groups = groupQuestions(item, list, by).filter((g) => by === 'hypothesis' || filters.audience === 'all' || g.key === filters.audience)
  const drafts = all.filter(isDraft)
  const choices = supportsChoices(item)
  const counts = Object.fromEntries(AUDIENCES.map((a) => [a.value, filterQuestions(item, { ...filters, audience: a.value }).length]))
  const forSheet = list.filter((q) => !isDraft(q))

  const save = (fn) => s.save(withRefs(fn(s.latest.current)))
  const setFilter = (k, v) => setFilters((cur) => ({ ...cur, [k]: v }))

  async function draft(audience = null) {
    const ctrl = new AbortController()
    abort.current = ctrl
    setDrafting(audience ?? 'all')
    try {
      const r = await draftQuestions(s, { audience, signal: ctrl.signal })
      const refused = r.refused?.length ? ` PointZero's checks refused ${r.refused.length}: ${r.refused[0].reason.toLowerCase()}` : ''
      if (r.stopped) showToast({ severity: 'info', title: 'Drafting stopped', body: 'Nothing was added.', durationMs: 4000 })
      else if (!r.added.length && !r.reused.length && r.problems.length) showToast({ severity: 'error', title: 'No questions drafted', body: `${r.problems[0]} Nothing is shown as a question.`, durationMs: 10000 })
      else if (!r.added.length && !r.reused.length) showToast({ severity: 'info', title: 'No new questions', body: `${r.empty.length === AUDIENCES.length || (audience && r.empty.includes(audience)) ? 'There are no open gaps to ask about.' : '.0 wrote nothing that passed the checks.'}${refused}`, durationMs: 9000 })
      else if (!r.added.length) showToast({ severity: 'info', title: `${r.reused.length} ${r.reused.length === 1 ? 'question' : 'questions'} taken from the research plan`, body: `.0 drafted no new ones.${refused}${r.problems.length ? ` Not drafted: ${r.problems.join(' ')}` : ''}`, durationMs: 9000 })
      else showToast({ severity: r.problems.length ? 'warning' : 'success', title: `${r.added.length} ${r.added.length === 1 ? 'question' : 'questions'} drafted${r.reused.length ? `, ${r.reused.length} from the research plan` : ''}`, body: `Review each one: accept, edit or discard it.${refused}${r.problems.length ? ` Not drafted: ${r.problems.join(' ')}` : ''}`, durationMs: 10000 })
    } finally {
      setDrafting(null)
      abort.current = null
    }
  }

  async function followUps(qid) {
    const ctrl = new AbortController()
    abort.current = ctrl
    setFollowing(qid)
    try {
      const r = await draftFollowUps(s, qid, { signal: ctrl.signal })
      if (r.stopped) return
      if (r.added.length) showToast({ severity: 'success', title: `.0 suggests ${r.added.length} follow-up ${r.added.length === 1 ? 'question' : 'questions'}`, body: 'They are drafts in the same audience: accept or discard them.', durationMs: 8000 })
      else showToast({ severity: 'info', title: 'No follow-ups suggested', body: r.problem, durationMs: 8000 })
    } finally {
      setFollowing(null)
      abort.current = null
    }
  }

  async function saveAnswer(q, fields) {
    let toEdit = []
    await save((it) => { const r = recordAnswer(it, q.id, fields); toEdit = r.toEdit; return r.item })
    setAnswering(null)
    if (toEdit.length) onEditHypothesis?.(toEdit[0])
    followUps(q.id)
  }

  const card = (q) => (
    <QuestionCard key={q.id} item={item} q={q} refs={refs}
      editing={editing === q.id}
      onEdit={(open) => { setEditing(open ? q.id : null); setAdding(false) }}
      onSave={async (fields) => { await save((it) => updateQuestion(it, q.id, fields)); setEditing(null) }}
      onStatus={(status) => save((it) => setQuestionStatus(it, q.id, status))}
      onAnswer={() => setAnswering(q.id)}
      onAccept={() => save((it) => acceptQuestion(it, q.id))}
      onDiscard={() => save((it) => removeQuestion(it, q.id))}
      onDelete={() => save((it) => removeQuestion(it, q.id))}
      onFollowUps={() => followUps(q.id)} followingUp={following === q.id}
      onShowHypothesis={onShowHypothesis} />
  )

  const groupHead = (g) => {
    const high = g.questions.filter((q) => priorityOf(item, q, refs).level === 'High').length
    const more = by === 'audience' && gaps[g.key] > 0
    return (
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h4 className="text-body font-semibold text-heading">{g.title}</h4>
        <span className="text-caption text-ink-soft">{g.questions.length} {g.questions.length === 1 ? 'question' : 'questions'}{high ? `, ${high} High` : ''}</span>
        {more && g.questions.length > 0 && !drafting && (
          <Button pzId="validate.questions.draft-more" data-pz-entity-id={g.key} className="ml-auto" variant="tertiary" size="sm" icon={PointIcon} onClick={() => draft(g.key)}>
            Draft more for {g.title}
          </Button>
        )}
      </div>
    )
  }

  const emptyGroup = (g) => (gaps[g.key] > 0 && !drafting ? (
    <EmptyState icon={MessagesSquare} title={`No questions for ${g.title} yet`}
      action={<Button pzId="validate.questions.draft-audience" data-pz-entity-id={g.key} variant="agent" size="sm" icon={PointIcon} onClick={() => draft(g.key)}>Draft for {g.title}</Button>}>
      {gaps[g.key]} {gaps[g.key] === 1 ? 'gap' : 'gaps'} in the project could become {gaps[g.key] === 1 ? 'one' : 'questions'}.
    </EmptyState>
  ) : (
    <EmptyState icon={MessagesSquare} title={`No questions for ${g.title} yet`}
      action={<Button pzId="validate.questions.add-audience" data-pz-entity-id={g.key} variant="secondary" size="sm" icon={Plus}
        onClick={() => { setAdding(g.key); setEditing(null) }}>Add a question for {g.title}</Button>}>
      {gaps[g.key] > 0 ? '.0 is drafting; you can add your own meanwhile.' : `No open gaps for ${g.title}. Add your own question if you know of one.`}
    </EmptyState>
  ))

  return (
    <section aria-labelledby="questions-h" data-pz-id="validate.questions" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex flex-col gap-0.5">
          {/* As its own page the page title names it and says where questions come from (user, 2026-12-09). */}
          <h3 id="questions-h" className={asPage ? 'sr-only' : 'text-h3 text-heading'}>Questions to ask</h3>
          {all.length > 0 && (
            <p className="text-body text-ink" data-pz-id="validate.questions.summary">
              <b className="font-semibold">{sum.open} open</b>, {sum.answered} answered, <b className="font-semibold">{sum.high} High priority</b>{sum.drafts ? `, ${sum.drafts} ${sum.drafts === 1 ? 'draft' : 'drafts'} to review` : ''}
            </p>
          )}
          {!asPage && <p className="text-caption font-normal text-ink-soft">Each question comes from a gap in this project: an unknown fact, an untested hypothesis, a conflict, a workflow step nobody owns, or an answer that needs a follow-up.</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button pzId="validate.questions.meeting" variant="tertiary" icon={Printer} disabled={!forSheet.length} onClick={() => setSheetOpen(true)}
            title={forSheet.length ? undefined : 'Nothing to take: add or accept a question first.'}>Take to the meeting</Button>
          <Button pzId="validate.questions.add" variant="secondary" icon={Plus} disabled={!!adding} onClick={() => { setAdding(true); setEditing(null) }}>Add my own question</Button>
          {/* With no questions yet the empty state's "Draft questions from the gaps" is the one
              offer; both in the .0 chooser was the same action twice (user, 2026-12-09). */}
          {!drafting && (all.length > 0 || !hasBrief || !totalGaps) && (
            <Button pzId="validate.questions.draft" variant="agent" icon={PointIcon} disabled={!hasBrief || !totalGaps}
              title={!hasBrief ? 'Describe the problem in Define first.' : !totalGaps ? 'There are no open gaps to ask about.' : undefined}
              onClick={() => draft()}>Draft with .0</Button>
          )}
        </div>
        {/* Why Draft is off, in words, with the way to fix it (user, 2026-12-08: no dead ends). */}
        {!drafting && all.length > 0 && !hasBrief && (
          <div className="basis-full text-caption font-normal text-ink-soft">
            <FrameFirst pzId="validate.questions.frame-first">Describe the problem in Define to draft questions.</FrameFirst>
          </div>
        )}
        {!drafting && hasBrief && !totalGaps && all.length > 0 && (
          <p className="basis-full text-caption font-normal text-ink-soft">There are no open gaps to ask about, so there is nothing to draft. Add your own question if you know of one.</p>
        )}
      </div>

      {(drafting || following) && (
        <Generating label={drafting ? `Drafting questions${drafting === 'all' ? '' : ` for ${audienceLabel(drafting)}`} from the gaps in this project…` : 'Drafting follow-up questions from the answer…'}
          action={<Button pzId="validate.questions.stop" variant="secondary" size="sm" icon={Square} onClick={() => abort.current?.abort()}>Stop</Button>} />
      )}

      {adding && (
        <Card ref={addForm} radius="md" className="p-4">
          <QuestionForm key={String(adding)} item={item} initial={typeof adding === 'string' ? { audience: adding } : {}} onCancel={() => setAdding(false)}
            onAddHypothesis={onAddHypothesis ? () => { setAdding(false); onAddHypothesis() } : null}
            onSave={async (fields) => { await save((it) => addQuestion(it, fields).item); setAdding(false) }} />
        </Card>
      )}

      {!hasBrief && !all.length ? (
        <EmptyState icon={MessagesSquare} title={client ? "Add the client's brief in Define first" : 'State the problem in Problem definition first'}
          action={<Button pzId="validate.questions.to-frame" data-pz-entity-id={briefPhase} variant="secondary" icon={PenLine} onClick={() => setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', briefPhase); n.delete('view'); return n })}>{client ? 'Go to Define' : 'Go to Problem definition'}</Button>}>
          {client
            ? 'Questions come from the gaps in what you know about the client. Describe the problem and what you know so far, then come back.'
            : 'Questions come from the gaps in what you know about the idea. State the problem, then come back.'}
        </EmptyState>
      ) : !all.length ? (
        <EmptyState icon={MessagesSquare} title={totalGaps ? 'No questions yet' : 'No open gaps found'}
          action={(
            <div className="flex flex-wrap gap-2">
              {totalGaps > 0 && !drafting && <Button pzId="validate.questions.empty.draft" variant="agent" icon={PointIcon} onClick={() => draft()}>Draft questions from the gaps</Button>}
              {!totalGaps && onAddHypothesis && <Button pzId="validate.questions.add-hypothesis" variant="secondary" icon={Plus} onClick={onAddHypothesis}>Add a hypothesis</Button>}
              {!adding && <Button pzId="validate.questions.empty.add" variant={totalGaps ? 'tertiary' : 'secondary'} icon={Plus} onClick={() => { setAdding(true); setEditing(null) }}>Write one yourself</Button>}
            </div>
          )}>
          {totalGaps
            ? `${totalGaps} ${totalGaps === 1 ? 'gap' : 'gaps'} in this project could become questions: ${openGaps(item).slice(0, 2).map((g) => g.about.replace(/[.:]$/, '')).join('; ')}. Draft them with .0, or add your own.`
            : 'Add hypotheses or brief facts, or add your own question.'}
        </EmptyState>
      ) : (<>
        <div role="group" aria-label="Filter the questions" className="flex flex-col gap-3 rounded-xs bg-tray p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-20 text-caption font-semibold text-heading">Audience</span>
            {/* One audience at a time, All included: a radio group (component library, 2026-12-09). */}
            <ChoiceChips pzId="validate.questions.filter.audience" label="Audience" value={filters.audience} onChange={(v) => setFilter('audience', v)}
              options={[
                { value: 'all', label: <Named name={`All audiences, ${list.length} ${list.length === 1 ? 'question' : 'questions'}`}>All <span className="font-data font-normal tabular-nums">{list.length}</span></Named> },
                ...AUDIENCES.map((a) => ({
                  value: a.value,
                  label: <Named name={`Audience: ${a.label}, ${counts[a.value]} ${counts[a.value] === 1 ? 'question' : 'questions'}`}>{a.label} <span className="font-data font-normal tabular-nums">{counts[a.value]}</span></Named>,
                })),
              ]} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-20 text-caption font-semibold text-heading">Type</span>
            {/* At most one type; select it again to show every type. */}
            <div role="group" aria-label="Type" className="flex flex-wrap items-center gap-2">
              {Q_TYPES.map((t) => (
                <FilterChip key={t.value} pzId="validate.questions.filter.type" entityId={t.value} pressed={filters.type === t.value}
                  onPressedChange={() => setFilter('type', filters.type === t.value ? 'all' : t.value)}>
                  <Named name={`Type: ${t.label}`}>{t.label}</Named>
                </FilterChip>
              ))}
            </div>
            <span className="flex-1" />
            <SelectField pzId="validate.questions.filter.priority" size="sm" aria-label="Priority" value={filters.priority} onChange={(e) => setFilter('priority', e.target.value)}
              options={[{ value: 'all', label: 'Any priority' }, ...PRIORITY_ORDER.map((p) => ({ value: p, label: p }))]} />
            <SelectField pzId="validate.questions.filter.status" size="sm" aria-label="Status" value={filters.status} onChange={(e) => setFilter('status', e.target.value)}
              options={[{ value: 'active', label: 'Open and asked' }, { value: 'answered', label: 'Answered' }, { value: 'not-needed', label: 'Not needed' }, { value: 'all', label: 'All' }]} />
            <div className="max-w-64">
              <SelectField pzId="validate.questions.filter.supports" size="sm" aria-label="Supports" value={filters.supports} onChange={(e) => setFilter('supports', e.target.value)}
                options={[{ value: 'all', label: 'Supports anything' }, ...choices.map((c) => ({ value: c.value, label: c.label }))]} />
            </div>
            <Segmented pzId="validate.questions.group-by" label="Group by" value={by} onChange={setBy}
              options={[{ value: 'audience', label: 'By audience' }, { value: 'hypothesis', label: 'By hypothesis' }]} />
          </div>
        </div>

        {drafts.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-body text-ink">{drafts.length} .0 {drafts.length === 1 ? 'draft waits' : 'drafts wait'} for you. They count for nothing until you accept them.</p>
            <Button pzId="validate.questions.accept-all" variant="secondary" size="sm" icon={CheckCheck} onClick={() => save((it) => acceptAllQuestions(it))}>Accept all ({drafts.length})</Button>
          </div>
        )}

        {groups.length === 0 && (
          <EmptyState icon={SearchX} title="No questions match these filters"
            action={<Button pzId="validate.questions.filter.reset" variant="secondary" size="sm" icon={X} onClick={() => setFilters(NO_FILTERS)}>Reset the filters</Button>}>
            {all.length} {all.length === 1 ? 'question is' : 'questions are'} hidden by the filters. Reset them to see every question still to ask.
          </EmptyState>
        )}
        {groups.map((g) => {
          const open = expanded[g.key]
          const shown = open ? g.questions : g.questions.slice(0, SHOWN)
          return (
            <div key={g.key} className="flex flex-col gap-3 border-t border-line pt-4" data-pz-id="validate.questions.group" data-pz-entity-id={g.key}>
              {groupHead(g)}
              {g.questions.length ? (
                <div className="grid gap-4 pg-md:grid-cols-2 pg-xl:grid-cols-3">{shown.map(card)}</div>
              ) : by === 'audience' && emptyGroup(g)}
              {g.questions.length > SHOWN && (
                <p className="text-caption text-ink-soft">
                  {open ? null : `${g.questions.length - SHOWN} more in ${g.title}. `}
                  <Button pzId="validate.questions.show-all" variant="inline" data-pz-entity-id={g.key}
                    onClick={() => setExpanded((cur) => ({ ...cur, [g.key]: !open }))}>{open ? 'Show fewer' : `Show all ${g.questions.length}`}</Button>
                </p>
              )}
            </div>
          )
        })}
      </>)}

      {answering && all.find((q) => q.id === answering) && (
        <RecordAnswer item={item} q={all.find((q) => q.id === answering)} refs={refs} onClose={() => setAnswering(null)}
          onEditQuestion={() => { setEditing(answering); setAdding(false); setAnswering(null) }}
          onSave={(fields) => saveAnswer(all.find((q) => q.id === answering), fields)} />
      )}

      {sheetOpen && (
        <Dialog open pzId="validate.questions.meeting-dialog" onClose={() => setSheetOpen(false)} width="max-w-[880px]" height="h-[85vh]"
          title="Take to the meeting" description={`${forSheet.length} ${forSheet.length === 1 ? 'question' : 'questions'}, as the filters show them: the five most worth asking first, then each audience with room for notes.`}
          close={<Button pzId="validate.questions.meeting-dialog.close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={() => setSheetOpen(false)} />}
          footer={<>
            <Button pzId="validate.questions.meeting.print" variant="secondary" icon={Printer} onClick={() => printMeetingSheet(item, forSheet)}>Print</Button>
            <Button pzId="validate.questions.meeting.pdf" variant="primary" icon={Download} onClick={async () => {
              try { const name = await downloadMeetingPdf(item, forSheet); showToast({ severity: 'success', title: 'PDF saved', body: name }) } catch (e) {
                showToast({ severity: 'error', title: 'The PDF could not be made', body: `${e?.message ?? e}. Use Print and choose Save as PDF instead.`, durationMs: 9000 })
              }
            }}>Save as PDF</Button>
          </>}>
          <iframe title="The meeting sheet, as it will print" srcDoc={meetingHtml(item, forSheet)} className="min-h-[60vh] w-full flex-1 rounded-xs border border-line bg-page" />
        </Dialog>
      )}
    </section>
  )
}
