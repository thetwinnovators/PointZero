// src/pointzero/views/client/UsersPhase.jsx — phase 3 of Understand a client,
// D3 (Client Discovery update §3.3, CD-7): business, user and UI intents,
// linked in the intent map, with the gaps PointZero finds in the links and
// the conflicts you mark; the Value Proposition Canvas (user, 2026-12-02);
// hypothesis personas linked to user intents (D4); and the screen inventory
// built from the UI intents.

import { PointIcon } from '../../design/components/Logo.jsx'
import { useState } from 'react'
import { curatedTabs } from '../../core/outputState.js'
import { addToRegister, useShowInRegister } from './registerAdd.js'
import { useRequestedDraft } from './requestedDraft.js'
import { AlertTriangle, ArrowRight, CheckCheck, LayoutList, Network, Plus, Square, Target, UserRound, X, Zap } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Segmented, EmptyState } from '../../design/components/Misc.jsx'
import { SelectField, TextField } from '../../design/components/Field.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { isPending } from '../../core/hypotheses.js'
import {
  SECTIONS, entries, intentMap, findEntry, entryTitle, INTENT_KINDS, addEntry, updateEntry, removeEntry, acceptEntry, discardEntry, markConflict, conflicts,
} from '../../core/discovery.js'
import EntryCard from './EntryCard.jsx'
import EntryForm from './EntryForm.jsx'
import IntentMap from './IntentMap.jsx'
import DownloadArtifact from '../path/DownloadArtifact.jsx'
import HypothesisBadge from './HypothesisBadge.jsx'
import { DoItButton, IntentFixPanel } from './IntentFix.jsx'
import { useIntentFix } from './useIntentFix.js'
import { Dialog } from '../../design/components/Dialog.jsx'
import ScreenInventory from './ScreenInventory.jsx'
import ValueCanvas from './ValueCanvas.jsx'
import { useSectionDraft } from './useSectionDraft.js'

/** Mark the selected intent as conflicting with another, with a note. */
function ConflictForm({ item, from, onSave, onCancel }) {
  const others = entries(item, 'intents').filter((e) => e.kind !== 'conflict' && !isPending(e) && e.id !== from.id)
  const [other, setOther] = useState(others[0]?.id ?? '')
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  if (!others.length) return <p className="text-caption font-normal text-ink-soft">There is no other intent to mark it against yet.</p>
  return (
    <form className="flex flex-col gap-3 rounded-md border border-line bg-subtle p-3" aria-label="Mark a conflict"
      onSubmit={(e) => { e.preventDefault(); setTried(true); if (note.trim().length >= 8) onSave(other, note.trim()) }}>
      <SelectField pzId="users.conflict.with" label="It pulls against" value={other} onChange={(e) => setOther(e.target.value)}
        options={others.map((o) => ({ value: o.id, label: `${INTENT_KINDS[o.kind].label}: ${entryTitle(item, o).slice(0, 90)}` }))} />
      <TextField pzId="users.conflict.note" label="Why they conflict" required value={note} onChange={(e) => setNote(e.target.value)}
        placeholder="Example: Fewer calls, but patients want to be reassured by a person." error={tried && note.trim().length < 8 ? 'Say why, in at least 8 characters.' : undefined} />
      <div className="flex gap-2">
        <Button pzId="users.conflict.save" type="submit" variant="secondary" size="sm" icon={Zap}>Mark the conflict</Button>
        <Button pzId="users.conflict.cancel" variant="tertiary" size="sm" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

const VIEWS = [
  { value: 'map', label: 'Intent map', icon: Network },
  { value: 'value', label: 'Value proposition', icon: Target },
  { value: 'personas', label: 'Personas', icon: UserRound },
  { value: 'inventory', label: 'Screen inventory', icon: LayoutList },
]

export default function UsersPhase({ s, next }) {
  const { item } = s
  // Only the sub-tabs for outputs the project uses (user, 2026-12-07: "customize the sub tabs to the user's intentions").
  const tabs = curatedTabs(item, VIEWS, { map: ['intents'], value: ['valueProp'], personas: ['personas', 'empathyMap'], inventory: ['intents'] })
  const [picked, setView] = useState('map')
  const view = tabs.some((t) => t.value === picked) ? picked : tabs[0].value
  const [adding, setAdding] = useState(false)
  const [addingBlock, setAddingBlock] = useState(null)   // a Value Proposition Canvas block
  const [selected, setSelected] = useState(null)
  const [marking, setMarking] = useState(false)
  const draft = useSectionDraft(s)
  const showInRegister = useShowInRegister()
  const hasProblem = !!String(item.clientProfile?.problemYours ?? '').trim()
  // From the header's "Draft intents" and "Draft personas".
  const fromHeader = (v, sec) => () => { if (!hasProblem || draft.drafting) return; setView(v); setAdding(false); draft.start(sec) }
  useRequestedDraft({ 'draft-intents': fromHeader('intents', 'intents'), 'draft-personas': fromHeader('personas', 'personas') })
  const save = (fn) => s.save(fn(s.latest.current))
  const map = intentMap(item)
  const section = view === 'value' ? 'valueProp' : view === 'personas' ? 'personas' : 'intents'
  const personas = entries(item, 'personas').filter((e) => !isPending(e))
  const drafts = entries(item, section).filter(isPending)
  const marked = conflicts(item)
  const sel = selected ? findEntry(item, 'intents', selected) : null
  const fix = useIntentFix(s, sel)
  const selHyp = selected && !sel ? map.hypotheses.find((h) => h.id === selected && !isPending(h)) ?? null : null

  const card = (e, extra = {}) => {
    const sec = e.kind === 'valueProp' || e.kind === 'personas' ? e.kind : 'intents'
    return (
      <EntryCard key={e.id} item={item} section={sec} e={e} {...extra}
        onStatus={(status) => save((it) => updateEntry(it, sec, e.id, { status }))}
        onSave={(fields) => save((it) => (isPending(e) ? acceptEntry(updateEntry(it, sec, e.id, fields), sec, e.id) : updateEntry(it, sec, e.id, fields)))}
        onAccept={() => save((it) => acceptEntry(it, sec, e.id))}
        onReject={() => save((it) => discardEntry(it, sec, e.id))}
        onDelete={() => { if (selected === e.id) setSelected(null); return save((it) => removeEntry(it, sec, e.id)) }}
        onToRegister={(fields) => addToRegister(s, sec, e.id, fields, showInRegister)} onShowHypothesis={showInRegister} />
    )
  }
  const valueForm = (initial) => (
    <div className="rounded-md bg-page p-3 shadow-card">
      <EntryForm item={item} section="valueProp" initial={initial} onCancel={() => setAddingBlock(null)}
        onSave={async (fields) => { await save((it) => addEntry(it, 'valueProp', fields).item); setAddingBlock(null) }} />
    </div>
  )
  const select = (id) => { setSelected(id); setMarking(false) }

  return (
    <div className="flex min-w-0 flex-col gap-8">
        <div className="flex flex-col gap-2">
          <h2 className="text-h2 text-heading">Users & intents</h2>
          <p className="max-w-[130ch] text-body text-ink">What the business wants, what its users want to do, and what each screen or step must let them do, linked together. A gap in the links is a question to ask the client.</p>
        </div>

        {/* The section tabs stay at the top as you scroll (user, 2026-12-06), under the project header. */}
      <div className="pointer-events-none sticky top-[calc(var(--pz-sprint-top,8rem)-0.5rem)] z-[15] flex justify-center">
          <Segmented pzId="users.view" label="Show" size="bar" value={view} onChange={(v) => { setView(v); setAdding(false); setAddingBlock(null) }}
            options={tabs} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* PDF, HTML and Markdown, with PointZero's branding (user, 2026-12-06). */}
          <DownloadArtifact item={item} outputKey={section} name={SECTIONS[section].title} />
          <span className="flex-1" />
          {!draft.drafting && (
            <Button pzId="users.draft" variant={((next === 'draft-intents' && section === 'intents') || (next === 'draft-personas' && section === 'personas')) && !adding ? 'primary' : 'secondary'} icon={PointIcon}
              disabled={!hasProblem} title={hasProblem ? undefined : 'Describe the problem in Frame first.'} onClick={() => draft.start(section)}>
              Draft from Frame
            </Button>
          )}
          {section === 'intents' && <Button pzId="users.add" variant="secondary" icon={Plus} disabled={adding} onClick={() => setAdding(true)}>Add intent</Button>}
          {section === 'personas' && <Button pzId="users.persona.add" variant="secondary" icon={Plus} disabled={adding} onClick={() => setAdding(true)}>Add persona</Button>}
        </div>

        {draft.drafting && (
          <Generating label={draft.drafting === 'valueProp' ? 'Drafting the Value Proposition Canvas from Frame…' : draft.drafting === 'personas' ? 'Drafting personas from the user intents and the value proposition…' : 'Drafting business, user and UI intents from Frame…'}
            action={<Button pzId="users.draft.stop" variant="secondary" size="sm" icon={Square} onClick={draft.stop}>Stop</Button>} />
        )}


        {section === 'intents' && <aside aria-label="Gaps and conflicts" data-pz-id="users.gaps" className="flex flex-col gap-5 rounded-md bg-page px-6 py-5 shadow-card">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 className="text-h3 text-heading">Gaps and conflicts</h3>
            <p className="text-caption font-normal text-ink-soft">Found by PointZero from the links between accepted intents. Conflicts are the ones you marked.</p>
          </div>
          <div className="grid items-start gap-x-8 gap-y-5 lg:grid-cols-[auto_minmax(0,1fr)]">
            <dl className="grid grid-cols-3 gap-3 text-center">
              {[['Intents', map.counts.intents], ['Gaps', map.counts.gaps], ['Conflicts', map.counts.conflicts]].map(([k, v]) => (
                <div key={k} className="flex min-w-[4.5rem] flex-col gap-1 rounded-sm border border-line px-3 py-2 bg-page"><dt className="text-caption font-normal text-ink-soft">{k}</dt><dd className="font-data text-h3 text-heading">{v}</dd></div>
              ))}
            </dl>
            <div className="flex flex-col gap-3">
              {map.counts.gaps ? (
                <ul className="grid gap-x-6 gap-y-2 md:grid-cols-2">
                  {map.gaps.filter((g) => g.severity === 'gap').map((g) => (
                    <li key={g.id}>
                      <button type="button" data-pz-id="users.gap" data-pz-entity-id={g.intentId} onClick={() => { setView('map'); select(g.intentId) }}
                        className="flex w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left text-body text-ink hover:bg-subtle">
                        <AlertTriangle size={14} strokeWidth={1.5} className="mt-1 flex-shrink-0 text-park-accent" aria-hidden="true" />
                        <span className="flex flex-col gap-0.5"><span>{g.text}</span><span className="text-caption font-normal">{g.about.slice(0, 90)}</span></span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-body text-ink">{map.counts.intents ? 'No gaps: every intent is linked.' : 'Add intents to see the gaps.'}</p>}
              {map.counts.untested > 0 && <p className="text-body text-ink">{map.counts.untested} {map.counts.untested === 1 ? 'intent has' : 'intents have'} no hypothesis to test {map.counts.untested === 1 ? 'it' : 'them'}. Use Make a hypothesis on an intent.</p>}
            </div>
          </div>
        </aside>}

        {adding && section === 'intents' && (
          <div className="rounded-md bg-page p-4 shadow-card">
            <EntryForm item={item} section="intents" onCancel={() => setAdding(false)} saveLabel="Add intent"
              onSave={async (fields) => { await save((it) => addEntry(it, 'intents', fields).item); setAdding(false) }} />
          </div>
        )}

        {adding && section === 'personas' && (
          <div className="rounded-md bg-page p-4 shadow-card">
            <EntryForm item={item} section="personas" onCancel={() => setAdding(false)} saveLabel="Add persona"
              onSave={async (fields) => { await save((it) => addEntry(it, 'personas', fields).item); setAdding(false) }} />
          </div>
        )}

        {drafts.length > 0 && (
          <section aria-labelledby="idrafts-h" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div className="flex flex-col gap-0.5">
              <h3 id="idrafts-h" className="text-h3 text-heading">Drafts to review ({drafts.length})</h3>
              <p className="text-caption font-normal text-ink-soft">{section === 'intents'
                ? 'The model drafted these from Frame. They are not on the map and count for nothing until you accept them; accept the intents before a conflict between them.'
                : section === 'personas' ? 'The model drafted these from the user intents and the value proposition. They count for nothing until you accept them.'
                  : `The model drafted these from Frame for the ${SECTIONS.valueProp.title.toLowerCase()}. They are not on the canvas and count for nothing until you accept them.`}</p>
            </div>
              {/* Accept every draft at once (user, 2026-12-06); intents before the conflicts between them. */}
              <Button pzId="users.accept-all" variant="primary" icon={CheckCheck} onClick={() => save((it) => [...drafts].sort((a, b) => (a.kind === 'conflict') - (b.kind === 'conflict')).reduce((acc, e) => acceptEntry(acc, section, e.id), it))}>Accept all ({drafts.length})</Button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">{drafts.map((e) => card(e))}</div>
          </section>
        )}

        {view === 'map' ? (map.counts.intents ? (
          <>
            <IntentMap item={item} map={map} selected={selected} onSelect={select} />
            {/* Selecting a node opens it in a modal (user, 2026-12-06: "clicking these should open a modal"); the map keeps the highlight behind it. */}
            <Dialog open={!!(sel || selHyp)} onClose={() => select(null)} pzId="users.map.dialog" width="max-w-[720px]" surface="bg-canvas"
              title={sel ? INTENT_KINDS[sel.kind]?.label : 'Hypothesis'}
              description={sel ? 'Edit it, link it, or mark a conflict with another intent.' : 'It tests the intents it is linked to on the map.'}
              close={<Button pzId="users.map.clear" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={() => select(null)} />}
              footer={<div className="flex w-full flex-wrap items-center justify-between gap-2">{sel ? <DoItButton fix={fix} /> : <span />}<Button pzId="users.map.done" variant="secondary" onClick={() => select(null)}>Close</Button></div>}>
              {sel && (
                <div className="flex flex-col gap-3">
                  <IntentFixPanel fix={fix} />
                  {!marking && <div><Button pzId="users.conflict.mark" variant="secondary" size="sm" icon={Zap} onClick={() => setMarking(true)}>Mark a conflict</Button></div>}
                  {map.gaps.filter((g) => g.intentId === sel.id).map((g) => (
                    <p key={g.id} className="flex items-start gap-1.5 text-body text-ink"><AlertTriangle size={14} strokeWidth={1.5} className="mt-1 flex-shrink-0 text-park-accent" aria-hidden="true" />{g.text} Edit it to link it, or ask the client.</p>
                  ))}
                  {marking && <ConflictForm item={item} from={sel} onCancel={() => setMarking(false)} onSave={async (other, note) => { await save((it) => markConflict(it, sel.id, other, note).item); setMarking(false) }} />}
                  {card(sel)}
                </div>
              )}
              {selHyp && (
                <div className="flex flex-col gap-3 rounded-xs bg-page p-4 shadow-card">
                  <HypothesisBadge status={selHyp.status} />
                  <p className="text-lead text-heading">{selHyp.statement}</p>
                  <div><Button pzId="users.map.hypothesis.show" variant="secondary" size="sm" icon={ArrowRight} onClick={() => { select(null); showInRegister(selHyp.id) }}>Show in the register</Button></div>
                </div>
              )}
            </Dialog>
            {marked.length > 0 && (
              <section aria-labelledby="conf-h" className="flex flex-col gap-2">
                <h3 id="conf-h" className="text-h3 text-heading">Conflicts you marked ({marked.length})</h3>
                <div className="grid gap-4 sm:grid-cols-2">{marked.map((e) => card(e))}</div>
              </section>
            )}
          </>
        ) : !adding && !drafts.length && (
          <EmptyState icon={Network} title="No intents yet">Draft them from Frame, or add one: start with what the business wants to achieve, then what its users want to do.</EmptyState>
        )) : view === 'value'
          ? <ValueCanvas item={item} adding={addingBlock} setAdding={setAddingBlock} card={card} form={valueForm} />
          : view === 'personas' ? (
            <section aria-labelledby="personas-h" className="flex flex-col gap-4" data-pz-id="users.personas">
              <div className="flex flex-col gap-1">
                <h3 id="personas-h" className="text-h3 text-heading">Personas ({personas.length})</h3>
                <p className="max-w-[80ch] text-body text-ink">Short cards for the kinds of people the user intents describe. Each is a hypothesis, not based on research, until it is checked with real users. Their journeys are drawn in CX & UX research.</p>
              </div>
              {personas.length
                ? <div className="grid gap-4 lg:grid-cols-2">{personas.map((e) => card(e))}</div>
                : !adding && !drafts.length && <EmptyState icon={UserRound} title="No personas yet">Draft them from the user intents and the value proposition, or add one yourself.</EmptyState>}
            </section>
          )
            : <ScreenInventory item={item} />}
    </div>
  )
}
