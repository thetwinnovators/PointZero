// src/pointzero/views/sprint/SprintPersonas.jsx — Problem definition's Personas section
// (user, 2026-12-03): the kinds of people who have the problem, each with its
// empathy map (says, thinks, does, feels). Drafted by the model from the
// problem, the interview answers and the discovery; every draft waits for
// Accept, Edit or Reject, and you can add one yourself. The cards and the
// form are Understand a client's (views/client), without the register.

import { useEffect, useRef, useState } from 'react'
import { CheckCheck, Plus, Square, UserRound } from 'lucide-react'
import { PointIcon } from '../../design/components/Logo.jsx'
import Button from '../../design/components/Button.jsx'
import { Card, EmptyState } from '../../design/components/Misc.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { isPending } from '../../core/hypotheses.js'
import { entries, addEntry, updateEntry, removeEntry, acceptEntry, discardEntry } from '../../core/discovery.js'
import { canDraftPersonas } from '../../core/sprintPersonas.js'
import { showToast, dismissToast } from '../../ui/toastStore.js'
import EntryCard from '../client/EntryCard.jsx'
import EntryForm from '../client/EntryForm.jsx'
import { Section } from './parts.jsx'
import ProblemFirst from './ProblemFirst.jsx'
import { draftSprintPersonas } from './draftSprintPersonas.js'
import { agentRun, undoFor } from './agentUndoStore.js'

export default function SprintPersonas({ s }) {
  const { item } = s
  const [adding, setAdding] = useState(false)
  const [drafting, setDrafting] = useState(false)
  const abort = useRef(null)
  useEffect(() => () => abort.current?.abort(), [])

  const all = entries(item, 'personas')
  const accepted = all.filter((e) => !isPending(e))
  const drafts = all.filter(isPending)
  const ready = canDraftPersonas(item)
  const save = (fn) => s.save(fn(s.latest.current))

  async function draft() {
    const ctrl = new AbortController()
    abort.current = ctrl
    setDrafting(true)
    try {
      const { result: r, entry } = await agentRun(s, 'Personas drafted by .0', () => draftSprintPersonas(s, { signal: ctrl.signal }))
      if (r.stopped) showToast({ severity: 'info', title: 'Drafting stopped', body: 'Nothing was added.', durationMs: 4000 })
      else if (r.problem) showToast({ severity: 'error', title: 'No personas drafted', body: `${r.problem} The model's answer is kept with the project.`, durationMs: 9000,
        actions: [{ label: 'Try again', onClick: (id) => { dismissToast(id); draft() } }] })
      else showToast({ severity: 'success', title: `${r.added.length} ${r.added.length === 1 ? 'persona' : 'personas'} drafted`, body: 'Review each one: accept, edit or reject it.', durationMs: 8000, actions: undoFor(s, entry) })
    } finally {
      setDrafting(false)
      abort.current = null
    }
  }

  const card = (e) => (
    <EntryCard key={e.id} item={item} section="personas" e={e}
      onSave={(fields) => save((it) => (isPending(e) ? acceptEntry(updateEntry(it, 'personas', e.id, fields), 'personas', e.id) : updateEntry(it, 'personas', e.id, fields)))}
      onAccept={() => save((it) => acceptEntry(it, 'personas', e.id))}
      onReject={() => save((it) => discardEntry(it, 'personas', e.id))}
      onDelete={() => save((it) => removeEntry(it, 'personas', e.id))} />
  )

  const actions = (
    <>
      {drafting
        ? <Button pzId="define.personas.stop" variant="secondary" size="sm" icon={Square} onClick={() => abort.current?.abort()}>Stop</Button>
        : (
          <Button pzId="define.personas.draft" variant="agent" size="sm" icon={PointIcon} disabled={!ready || adding}
            title={ready ? undefined : 'Write the problem statement first.'} onClick={draft}>
            {all.length ? 'Draft more' : 'Draft personas'}
          </Button>
        )}
      <Button pzId="define.personas.add" variant="secondary" size="sm" icon={Plus} disabled={adding || drafting} onClick={() => setAdding(true)}>Add persona</Button>
    </>
  )

  return (
    <Section id="define-personas" title="Personas and empathy maps" icon={UserRound} actions={actions}
      description="The kinds of people who have this problem, each with an empathy map: what they say, think, do and feel. Each one is a hypothesis until you check it with real users.">
      <div className="flex flex-col gap-5" data-pz-id="define.personas">
        {drafting && <Generating label="Drafting personas from the problem, the answers and the discovery…" />}

        {adding && (
          <Card radius="md" className="p-4">
            <EntryForm item={item} section="personas" onCancel={() => setAdding(false)} saveLabel="Add persona"
              onSave={async (fields) => { await save((it) => addEntry(it, 'personas', fields).item); setAdding(false) }} />
          </Card>
        )}

        {drafts.length > 0 && (
          <div className="flex flex-col gap-3">
            {/* Accept all beside the heading, as in Business context and Research (user, 2026-12-09:
                "Where is the approve all button?"). Secondary: the page's bar holds its one primary. */}
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
              <div className="flex flex-col gap-0.5">
                <h3 className="text-h3 text-heading">Drafts to review ({drafts.length})</h3>
                <p className="text-caption font-normal text-ink-soft">Nothing here counts until you accept it.</p>
              </div>
              <Button pzId="define.personas.accept-all" variant="secondary" icon={CheckCheck} disabled={drafting}
                onClick={() => save((it) => drafts.reduce((acc, e) => acceptEntry(acc, 'personas', e.id), it))}>Accept all ({drafts.length})</Button>
            </div>
            <div className="grid gap-4 pg-lg:grid-cols-2">{drafts.map(card)}</div>
          </div>
        )}

        {accepted.length > 0
          ? <div className="grid gap-4 pg-lg:grid-cols-2">{accepted.map(card)}</div>
          : !adding && !drafts.length && !drafting && (
            <EmptyState icon={UserRound} title="No personas yet"
              action={ready
                ? <Button pzId="define.personas.empty.draft" variant="agent" size="sm" icon={PointIcon} onClick={draft}>Draft personas</Button>
                : <ProblemFirst note={null} />}>
              {ready ? 'Draft them from the problem and the answers, or add one yourself.' : 'Write the problem statement first, or add a persona yourself.'}
            </EmptyState>
          )}
      </div>
    </Section>
  )
}
