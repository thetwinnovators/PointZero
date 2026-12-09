// src/pointzero/views/client/ValidatePhase.jsx — phase 5 of Understand a
// client, D2 (Client Discovery update §3.5, CD-4, CD-5, CD-12, CD-20): the
// hypothesis register, with readiness in the right-hand column (the same
// column Define, Analyse and Decide use, PZ-UX-012).
//
// You add hypotheses, or have the model draft some from Define. Drafts are
// Pending review and count for nothing until you accept them. Confidence,
// priority and readiness are computed by code; you set only the risk, and
// only you mark a hypothesis Validated or Invalidated.

import { PointIcon } from '../../design/components/Logo.jsx'
import { useContext, useEffect, useRef, useState } from 'react'
import { InRail } from '../sprint/railContext.js'
import { useSearchParams } from 'react-router-dom'
import { useShownHypothesis, useShowInRegister } from './registerAdd.js'
import { useRequestedDraft } from './requestedDraft.js'
import { CheckCheck, ClipboardList, Globe, Lightbulb, MessagesSquare, Plus, Square } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { Card, EmptyState, Segmented } from '../../design/components/Misc.jsx'
import { showToast, dismissToast } from '../../ui/toastStore.js'
import {
  addHypothesis, updateHypothesis, setStatus, removeHypothesis, acceptDraft, discardDraft, sortedRegister, isPending, hypothesisRefs, withRefs,
} from '../../core/hypotheses.js'
import HypothesisCard from './HypothesisCard.jsx'
import HypothesisForm from './HypothesisForm.jsx'
import ReadinessButton from './ReadinessPanel.jsx'
import QuestionsToAsk from './QuestionsToAsk.jsx'
import { answersFor, questionsOf } from '../../core/questions.js'
import { isClientProject } from '../../core/clientDiscovery.js'
import ResearchSources from './ResearchSources.jsx'
import { draftFromFrame } from './draftHypotheses.js'
import PhaseHeader from '../sprint/PhaseHeader.jsx'
import FrameFirst from './FrameFirst.jsx'
import ResearchPhase from './ResearchPhase.jsx'
import { outputsInUse } from '../../core/outputState.js'

export default function ValidatePhase({ s }) {
  const { item } = s
  const [adding, setAdding] = useState(false)
  const [addType, setAddType] = useState(null)       // the type a new hypothesis starts as, from Readiness
  const [editing, setEditing] = useState(null)
  const [drafting, setDrafting] = useState(false)
  const abort = useRef(null)
  const lit = useShownHypothesis()
  const inRail = useContext(InRail)
  useEffect(() => () => abort.current?.abort(), [])

  const list = sortedRegister(item)
  const drafts = list.filter(isPending)
  const accepted = list.filter((h) => !isPending(h))
  // A client project drafts from Define; an idea project from Problem definition (user, 2026-12-08).
  const client = isClientProject(item)
  // The sub-tab is in the address (?part=), so links and the next step can open it (user, 2026-12-08).
  // A client's research plan is here, with the hypotheses it checks.
  const withPlan = client && outputsInUse(item).has('researchPlan')
  const PARTS = ['register', 'questions', ...(withPlan ? ['plan'] : []), 'sources']
  const [params, setParams] = useSearchParams()
  const tab = PARTS.includes(params.get('part')) ? params.get('part') : 'register'
  const setTab = (v) => setParams((cur) => { const n = new URLSearchParams(cur); n.set('part', v); return n }, { replace: true })
  const source = client
    ? { name: 'Define', first: 'Describe the problem in Define first.' }
    : { name: 'Problem definition', first: 'State the problem in Problem definition first.' }
  const hasProblem = !!String((client ? item.clientProfile?.problemYours : item.problemStatement) ?? '').trim()

  // Every save stores the H-01 labels, so they stay put when one is removed.
  const save = (fn) => s.save(withRefs(fn(s.latest.current)))
  const HEAD = {
    register: { title: 'Hypotheses', description: `Everything here is a hypothesis until you check it with ${client ? 'the client or real users' : 'real users'}. PointZero works out how sure you can be and what to check first; you say how much it would matter if one were wrong.` },
    questions: { title: 'Questions to ask', description: 'Each question comes from a gap in this project: an unknown fact, an untested hypothesis, a conflict, a workflow step nobody owns, or an answer that needs a follow-up.' },
    sources: { title: 'Research sources', description: 'Where to look for evidence on the open hypotheses, and the searches to run yourself. What you find is a lead until you check it.' },
  }
  const refs = hypothesisRefs(item)
  const show = useShowInRegister()

  // From the header's "Draft hypotheses".
  useRequestedDraft({ draft: () => { if (hasProblem && !drafting) draft() } })
  const add = (type = null) => { setTab('register'); setAddType(type); setAdding(true); setEditing(null) }

  async function draft() {
    const ctrl = new AbortController()
    abort.current = ctrl
    setDrafting(true)
    try {
      const r = await draftFromFrame(s, { signal: ctrl.signal })
      if (r.stopped) showToast({ severity: 'info', title: 'Drafting stopped', body: 'Nothing was added.', durationMs: 4000 })
      else if (r.problem) showToast({ severity: 'error', title: 'No hypotheses drafted', body: `${r.problem} The model's answer is kept with the project.`, durationMs: 9000,
        actions: [{ label: 'Try again', onClick: (id) => { dismissToast(id); draft() } }] })
      else showToast({ severity: 'success', title: `${r.added.length} hypotheses drafted`, body: 'Review each one: accept, edit or reject it. Drafts count for nothing until you accept them.', durationMs: 7000 })
    } finally {
      setDrafting(false)
      abort.current = null
    }
  }

  const card = (h) => (
    <HypothesisCard
      key={h.id}
      item={item}
      h={h}
      refLabel={refs.get(h.id)}
      answers={answersFor(item, h.id)}
      lit={lit === h.id}
      editing={editing === h.id}
      onEdit={(open) => { setEditing(open ? h.id : null); setAdding(false) }}
      onSave={async (fields) => {
        await save((it) => (isPending(h) ? acceptDraft(updateHypothesis(it, h.id, { ...fields, statement: h.statement }), h.id, { text: fields.statement }) : updateHypothesis(it, h.id, fields)))
        setEditing(null)
      }}
      onStatus={(status) => save((it) => setStatus(it, h.id, status, { by: 'you' }))}
      onOutcome={(text) => save((it) => updateHypothesis(it, h.id, { outcome: text.trim() }))}
      onRisk={(risk) => save((it) => updateHypothesis(it, h.id, { risk }))}
      onAccept={() => save((it) => acceptDraft(it, h.id))}
      onReject={() => save((it) => discardDraft(it, h.id))}
      onDelete={() => save((it) => removeHypothesis(it, h.id))}
      saveItem={(next) => save(() => next)}
    />
  )

  return (
      <div className="flex min-w-0 flex-col gap-8">
        {/* One title, the open tab's name as in the rail (user, 2026-12-09: "consolidate
            the page title"). The research plan draws its own header, with its buttons. */}
        {tab !== 'plan' && <PhaseHeader title={HEAD[tab].title}
          description={HEAD[tab].description}
          note={hasProblem ? null : <FrameFirst pzId="validate.to-frame" phase={client ? 'frame' : 'define'}>{`Describe the problem in ${source.name} to draft hypotheses.`}</FrameFirst>}
          actions={<ReadinessButton item={item} onAdd={add} />} />}

        {/* Three tabs (user, 2026-12-08, mockup approved), at the top as you scroll, like the other phases.
            Not when the stage rail lists them (railContext.js). */}
        {!inRail && <div className="pointer-events-none sticky top-[calc(var(--pz-sprint-top,8rem)-0.5rem)] z-[15] flex justify-center">
          <Segmented pzId="validate.view" label="Show" size="bar" value={tab} onChange={setTab}
            options={[
              { value: 'register', label: `Hypotheses ${accepted.length + drafts.length}`, icon: Lightbulb },
              { value: 'questions', label: `Questions to ask ${questionsOf(item).length}`, icon: MessagesSquare },
              ...(withPlan ? [{ value: 'plan', label: 'Research plan', icon: ClipboardList }] : []),
              { value: 'sources', label: 'Research sources', icon: Globe },
            ]} />
        </div>}

        {tab === 'questions' && (
          <QuestionsToAsk asPage s={s} onShowHypothesis={show} onEditHypothesis={(id) => { setEditing(id); setAdding(false); show(id) }} onAddHypothesis={() => { setTab('register'); add() }} />
        )}
        {tab === 'plan' && withPlan && (
          <ResearchPhase s={s} only={['plan']} level={2} title="Research plan"
            description="What you need to learn to check the open hypotheses, and how you will learn it. Each question is a hypothesis until it is answered." />
        )}
        {tab === 'sources' && <ResearchSources item={item} save={(next) => save(() => next)} />}

        {tab === 'register' && (<>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="flex flex-col gap-0.5">
            <h3 id="register-h" className="text-h3 text-heading">Register ({accepted.length})</h3>
            <p className="text-caption font-normal text-ink-soft">Highest priority first: a high risk if wrong and little to back it.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button pzId="validate.add" variant="secondary" icon={Plus} disabled={adding} onClick={() => add()}>Add hypothesis</Button>
            {!drafting && (
              <Button pzId="validate.draft" variant="agent" icon={PointIcon} disabled={!hasProblem} onClick={draft}
                title={hasProblem ? undefined : source.first}>
                Draft from {source.name}
              </Button>
            )}
          </div>
        </div>

        {drafting && (
          <Generating label={`Drafting hypotheses from ${source.name}…`}
            action={<Button pzId="validate.draft.stop" variant="secondary" size="sm" icon={Square} onClick={() => abort.current?.abort()}>Stop</Button>} />
        )}

        {adding && (
          <Card radius="md" className="p-4">
            <HypothesisForm key={addType ?? 'any'} initial={addType ? { type: addType } : null} onCancel={() => setAdding(false)} onSave={async (fields) => { await save((it) => addHypothesis(it, fields).item); setAdding(false) }} />
          </Card>
        )}

        {drafts.length > 0 && (
          <section aria-labelledby="drafts-h" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
              <div className="flex flex-col gap-0.5">
                <h3 id="drafts-h" className="text-h3 text-heading">Drafts to review ({drafts.length})</h3>
                <p className="text-caption font-normal text-ink-soft">{`The model drafted these from ${source.name}. They count for nothing until you accept them; they are also in Review.`}</p>
              </div>
              {/* Accept every draft at once (user, 2026-12-06); each stays a hypothesis to check. */}
              <Button pzId="validate.accept-all" variant="primary" icon={CheckCheck}
                onClick={() => save((it) => drafts.reduce((acc, h) => acceptDraft(acc, h.id), it))}>
                Accept all ({drafts.length})
              </Button>
            </div>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{drafts.map(card)}</div>
          </section>
        )}

        {accepted.length > 0 ? (
          <section aria-labelledby="register-h" className="flex flex-col gap-3">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{accepted.map(card)}</div>
          </section>
        ) : !drafts.length && !adding && (
          <EmptyState icon={Lightbulb} title="No hypotheses yet"
            action={<Button pzId="validate.empty.add" variant="secondary" size="sm" icon={Plus} onClick={() => add()}>Add the first hypothesis</Button>}>
            {`Draft some from ${source.name}, or add your own. Each is a belief to check${client ? ' with the client' : ''}, such as “We believe that patients phone because they cannot see whether a prescription is ready.”`}
          </EmptyState>
        )}
        </>)}
      </div>
  )
}
