// src/pointzero/views/client/BusinessPhase.jsx — phase 2 of Understand a
// client, D3 (Client Discovery update §3.2, CD-6): the business model as
// Canvas cards, how work flows from request to delivery, and who has a say.
// Each is a set of labelled hypotheses you add or have the model draft from
// Define; drafts count for nothing until you accept them. The column on the
// right says what is there, computed by code: empty Canvas blocks, the
// stakeholders you have not heard from, the likely bottlenecks. Personas
// live here too (user, 2026-12-08: "move personas here").

import { StepNumber } from '../../design/components/StepNumber.jsx'
import { PointIcon } from '../../design/components/Logo.jsx'
import { useContext, useState } from 'react'
import { InRail } from '../sprint/railContext.js'
import { useSearchParams } from 'react-router-dom'
import { curatedTabs } from '../../core/outputState.js'
import { addToRegister, useShowInRegister } from './registerAdd.js'
import { useRequestedDraft, draftsFor } from './requestedDraft.js'
import { ArrowDown, Building, Plus, Square, UserRound, Users, Workflow, CheckCheck } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Card, Segmented, EmptyState } from '../../design/components/Misc.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { isPending } from '../../core/hypotheses.js'
import {
  CANVAS, INFLUENCE, SECTIONS, entries, accepted, businessSummary, addEntry, updateEntry, removeEntry, acceptEntry, discardEntry, moveEntry,
} from '../../core/discovery.js'
import EntryCard from './EntryCard.jsx'
import DownloadArtifact from '../path/DownloadArtifact.jsx'
import BusinessSummary from './BusinessSummary.jsx'
import EntryForm from './EntryForm.jsx'
import { useSectionDraft } from './useSectionDraft.js'
import PhaseHeader from '../sprint/PhaseHeader.jsx'
import FrameFirst from './FrameFirst.jsx'

/** The output each section downloads as (user, 2026-12-04). */
const OUTPUT_OF = { canvas: 'businessModel', operations: 'operations', stakeholders: 'stakeholders', personas: 'personas' }
const OUTPUT_NAME = { canvas: 'Business canvas', operations: 'Operations map', stakeholders: 'Stakeholder map', personas: 'Personas' }

const TABS = [
  { value: 'canvas', label: 'Business canvas', icon: Building },
  { value: 'operations', label: 'Operations', icon: Workflow },
  { value: 'stakeholders', label: 'Stakeholders', icon: Users },
  { value: 'personas', label: 'Personas', icon: UserRound },
]
const ADD_LABEL = { operations: 'Add a step', stakeholders: 'Add a stakeholder', personas: 'Add persona' }
const READ = {
  canvas: 'How to read this: each block of the Business Model Canvas holds what you believe about that part of the business; the number is the order to fill it in, customers first. The label on each card says what backs it. Costs and revenue are drafted only from what the research states; otherwise ask the client, and edit any figure.',
  operations: 'How to read this: the steps run top to bottom, from a request coming in to it being delivered. A step marked as a likely bottleneck is worth asking about.',
  stakeholders: 'How to read this: rows are how much say each person or group has, highest first. "Not heard from yet" means you have only guessed what they want.',
  personas: 'How to read this: short cards for the kinds of people the user intents describe. Each is a hypothesis, not based on research, until it is checked with real users. Their journeys are drawn in CX & UX research.',
}
// Desktop layout of the Canvas blocks (a 10-column grid, the usual Canvas
// arrangement). The blocks are listed in the order they are filled in, so
// that is the reading order on a narrow screen and for a screen reader.
const AREA = {
  partners: 'pg-xl:col-start-1 pg-xl:col-span-2 pg-xl:row-start-1 pg-xl:row-span-2',
  activities: 'pg-xl:col-start-3 pg-xl:col-span-2 pg-xl:row-start-1',
  resources: 'pg-xl:col-start-3 pg-xl:col-span-2 pg-xl:row-start-2',
  value: 'pg-xl:col-start-5 pg-xl:col-span-2 pg-xl:row-start-1 pg-xl:row-span-2',
  relationships: 'pg-xl:col-start-7 pg-xl:col-span-2 pg-xl:row-start-1',
  channels: 'pg-xl:col-start-7 pg-xl:col-span-2 pg-xl:row-start-2',
  segments: 'pg-xl:col-start-9 pg-xl:col-span-2 pg-xl:row-start-1 pg-xl:row-span-2',
  costs: 'pg-xl:col-start-1 pg-xl:col-span-5 pg-xl:row-start-3',
  revenue: 'pg-xl:col-start-6 pg-xl:col-span-5 pg-xl:row-start-3',
}

// Business context (user, 2026-12-08); with `only={['personas']}` it is Research's
// Personas & empathy maps sub-tab, headed by `title`.
export default function BusinessPhase({ s, only = null, title = null }) {
  const { item } = s
  // Only the sub-tabs for outputs the project uses (user, 2026-12-07: "customize the sub tabs to the user's intentions").
  const curated = curatedTabs(item, TABS, { canvas: ['businessModel'], operations: ['operations'], stakeholders: ['stakeholders'], personas: ['personas', 'empathyMap', 'journey', 'painMap'] })
  const scope = only ?? ['canvas', 'operations', 'stakeholders']
  const mine = curated.filter((t) => scope.includes(t.value))
  const tabs = mine.length ? mine : TABS.filter((t) => scope.includes(t.value))
  const embedded = !!only
  const inRail = useContext(InRail)
  const [picked, setPicked] = useState(tabs[0].value)
  const has = (v) => tabs.some((t) => t.value === v)
  // On its own tab the sub-tab is in the address (?part=), so Outputs' Show me
  // opens the right one (user, 2026-12-09: "make sure all of the links are working").
  const [params, setParams] = useSearchParams()
  const setSection = (v) => (embedded ? setPicked(v) : setParams((cur) => { const n = new URLSearchParams(cur); n.set('part', v); return n }, { replace: true }))
  const want = embedded ? picked : (params.get('part') ?? picked)
  const section = has(want) ? want : tabs[0].value
  const [adding, setAdding] = useState(null)        // 'operations' | 'stakeholders' | a Canvas block key
  // "Add what they said" records the client's answer; anything else you add is your own inference until you say otherwise (usability test, 2026-12-03).
  const [fromClient, setFromClient] = useState(false)
  const draft = useSectionDraft(s)
  const showInRegister = useShowInRegister()
  const hasProblem = !!String(item.clientProfile?.problemYours ?? '').trim()
  // From the header's "Draft the business model".
  // And Draft personas, from the next step or a journey map; only where personas are shown.
  useRequestedDraft(draftsFor({
    'draft-business': () => { if (!hasProblem || draft.drafting || !has('canvas')) return; setSection('canvas'); setAdding(null); draft.start('canvas') },
    'draft-personas': () => { if (!hasProblem || draft.drafting || !has('personas')) return; setSection('personas'); setAdding(null); draft.start('personas') },
  }, { 'draft-business': 'canvas', 'draft-personas': 'personas' }, has))
  // A persona links to user intents, which are in Research, Intent map.
  const toIntents = () => setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', 'research'); n.set('part', 'intents'); n.delete('view'); return n })
  const sum = businessSummary(item)
  const save = (fn) => s.save(fn(s.latest.current))
  const drafts = entries(item, section).filter(isPending)
  const list = accepted(item, section)
  const counts = Object.fromEntries(TABS.map((t) => [t.value, entries(item, t.value).length]))

  const card = (e, extra = {}) => (
    <EntryCard key={e.id} item={item} section={section} e={e} {...extra}
      onStatus={(status) => save((it) => updateEntry(it, section, e.id, { status }))}
      onSave={(fields) => save((it) => (isPending(e) ? acceptEntry(updateEntry(it, section, e.id, fields), section, e.id) : updateEntry(it, section, e.id, fields)))}
      onAccept={() => save((it) => acceptEntry(it, section, e.id))}
      onReject={() => save((it) => discardEntry(it, section, e.id))}
      onDelete={() => save((it) => removeEntry(it, section, e.id))}
      onToRegister={(fields) => addToRegister(s, section, e.id, fields, showInRegister)} onShowHypothesis={showInRegister}
      onAddIntent={section === 'personas' ? toIntents : undefined} />
  )
  const form = (initial) => (
    <Card radius="md" className="p-3">
      <EntryForm item={item} section={section} initial={initial} onCancel={() => setAdding(null)} onAddIntent={section === 'personas' ? toIntents : undefined}
        onSave={async (fields) => { await save((it) => addEntry(it, section, fields).item); setAdding(null) }} />
    </Card>
  )

  // The title is the name in the stage rail (user, 2026-12-09: "All of the title needs to make the navigation").
  return (
    <div className="flex min-w-0 flex-col gap-8">
        <PhaseHeader level={embedded ? 3 : 2} title={title ?? (inRail ? (tabs.find((t) => t.value === section)?.label ?? 'Business context') : 'Business context')}
          description={embedded
            ? 'The kinds of people the user intents describe, each with an empathy map. Every persona is a hypothesis until it is checked with real users.'
            : 'How the client most likely works: how they make money, how work gets done and who has a say. Everything here is a hypothesis until the client confirms it; turn the ones that matter into hypotheses to check.'}
          note={hasProblem ? null : <FrameFirst pzId="business.to-frame" />}
          download={<DownloadArtifact item={item} outputKey={OUTPUT_OF[section]} name={OUTPUT_NAME[section]} />}
          actions={<>
            {section !== 'canvas' && (
              <Button pzId="business.add" variant="secondary" icon={Plus} disabled={adding === section} onClick={() => setAdding(section)}>{ADD_LABEL[section]}</Button>
            )}
            {!draft.drafting && (
              <Button pzId="business.draft" variant="agent" icon={PointIcon}
                disabled={!hasProblem} title={hasProblem ? undefined : 'Describe the problem in Define first.'} onClick={() => draft.start(section)}>
                {section === 'personas' ? 'Draft personas' : 'Draft from Define'}
              </Button>
            )}
          </>} />

        {/* The section tabs stay at the top as you scroll (user, 2026-12-06), under the project header. */}
        {/* Not on its own tab when the stage rail lists the sections (railContext.js); still inside Research's Personas. */}
        {tabs.length > 1 && !(inRail && !embedded) && (
        <div className="pointer-events-none sticky top-[calc(var(--pz-sprint-top,8rem)-0.5rem)] z-[15] flex justify-center">
          <Segmented pzId="business.section" label="Show" size="bar" value={section} onChange={(v) => { setSection(v); setAdding(null) }}
            options={tabs.map((t) => ({ ...t, label: counts[t.value] ? `${t.label} (${counts[t.value]})` : t.label }))} />
        </div>
        )}

        {/* Each empty item in the summary goes where you fill it (user, 2026-12-08: no dead ends). */}
        {!embedded && <BusinessSummary sum={sum}
          onBlock={has('canvas') ? (key) => { setSection('canvas'); setFromClient(false); setAdding(key) } : null}
          onAdd={(sec) => (has(sec) ? () => { setSection(sec); setAdding(sec) } : null)}
          onSteps={has('operations') ? () => { setSection('operations'); setAdding(null) } : null} />}

        {draft.drafting && (
          <Generating label={draft.drafting === 'personas' ? 'Drafting personas from the user intents and the value proposition…' : `Drafting ${SECTIONS[draft.drafting].title.toLowerCase()} from Define…`}
            action={<Button pzId="business.draft.stop" variant="secondary" size="sm" icon={Square} onClick={draft.stop}>Stop</Button>} />
        )}

        {drafts.length > 0 && (
          <section aria-labelledby="bdrafts-h" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
              <div className="flex flex-col gap-0.5">
                <h3 id="bdrafts-h" className="text-h3 text-heading">Drafts to review ({drafts.length})</h3>
                <p className="text-caption font-normal text-ink-soft">{`The model drafted these from ${section === 'personas' ? 'the user intents and the value proposition' : 'Define'}. They count for nothing until you accept them; they are also in Review.`}</p>
              </div>
              <Button pzId="business.accept-all" variant="primary" icon={CheckCheck} onClick={() => save((it) => drafts.reduce((acc, e) => acceptEntry(acc, section, e.id), it))}>Accept all ({drafts.length})</Button>
            </div>
            <div className="grid items-start gap-4 pg-sm:grid-cols-2">{drafts.map((e) => card(e))}</div>
          </section>
        )}

        <p className="max-w-[160ch] text-caption font-normal text-ink-soft">{READ[section]}</p>

        {section === 'canvas' && (
          <div className="pz-bleed grid gap-4 pg-md:grid-cols-2 pg-xl:grid-cols-10" role="list" aria-label="Business Model Canvas">
            {CANVAS.blocks.map((b) => {
              const cards = list.filter((e) => e.block === b.key)
              return (
                <Card as="section" radius="md" key={b.key} role="listitem" aria-labelledby={`blk-${b.key}`} data-pz-id="business.canvas.block" data-pz-entity-id={b.key}
                  className={`flex min-h-[10rem] flex-col gap-3 p-4 ${AREA[b.key]}`}>
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 flex h-6 min-w-6 flex-shrink-0 items-center justify-center rounded-sm border border-primary bg-primary-tint px-1 font-data text-caption text-ink-soft"
                      title={`Fill in step ${b.n} of ${CANVAS.blocks.length}`}><span className="sr-only">Step </span>{b.n}</span>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <h3 id={`blk-${b.key}`} className="text-body font-semibold text-ink">{b.label}</h3>
                      <p className="text-caption font-normal text-ink-soft">{b.ask}</p>
                    </div>
                    {/* An empty block asks with its own button instead (one button per action; user, 2026-12-09: no dead ends). */}
                    {!(!cards.length && adding !== b.key) && (
                      <Button pzId="business.canvas.add" data-pz-entity-id={b.key} variant="tertiary" size="icon" icon={Plus} aria-label={`Add to ${b.label}`} title={`Add to ${b.label}`}
                        disabled={adding === b.key} onClick={() => { setFromClient(false); setAdding(b.key) }} />
                    )}
                  </div>
                  {adding === b.key && form(b.money && fromClient ? { block: b.key, basis: { kind: 'client' } } : { block: b.key })}
                  {cards.map((e) => card(e, { compact: true }))}
                  {!cards.length && adding !== b.key && (b.money ? (
                    <div data-pz-id="business.canvas.ask" data-pz-entity-id={b.key} className="flex flex-col gap-2 rounded-sm border border-dashed border-line px-3 py-3">
                      <p className="text-caption font-normal text-ink-soft">Not in the research yet. Ask the client:</p>
                      <p className="text-body text-ink">{b.question}</p>
                      <span><Button pzId="business.canvas.answer" data-pz-entity-id={b.key} variant="tertiary" size="sm" icon={Plus} onClick={() => { setFromClient(true); setAdding(b.key) }}>Add what they said</Button></span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="text-caption font-normal text-ink-soft">Nothing yet.</p>
                      <Button pzId="business.canvas.add" data-pz-entity-id={b.key} variant="tertiary" size="sm" icon={Plus} aria-label={`Add the first card to ${b.label}`}
                        onClick={() => { setFromClient(false); setAdding(b.key) }}>Add the first card</Button>
                    </div>
                  ))}
                </Card>
              )
            })}
          </div>
        )}

        {section === 'operations' && (
          <>
            {adding === 'operations' && form(null)}
            {list.length ? (
              <ol className="flex flex-col gap-1" aria-label="Operations, in order">
                {list.map((e, i) => (
                  <li key={e.id} className="flex flex-col items-stretch gap-1">
                    <div className="flex items-start gap-3">
                      <StepNumber n={i + 1} className="mt-3 w-12 text-right" />
                      <div className="min-w-0 flex-1">{card(e, { onMove: (by) => save((it) => moveEntry(it, 'operations', e.id, by)), first: i === 0, lastOne: i === list.length - 1 })}</div>
                    </div>
                    {i < list.length - 1 && <ArrowDown size={14} strokeWidth={1.5} className="-my-0.5 ml-12 text-ink-muted" aria-hidden="true" />}
                  </li>
                ))}
              </ol>
            ) : adding !== 'operations' && (
              <EmptyState icon={Workflow} title="No steps yet"
                action={<Button pzId="business.empty.add" data-pz-entity-id="operations" variant="secondary" size="sm" icon={Plus} onClick={() => setAdding('operations')}>Add the first step</Button>}>Draft them from Define, or add the first step: how does a request reach the client?</EmptyState>
            )}
          </>
        )}

        {section === 'stakeholders' && (
          <>
            {adding === 'stakeholders' && form(null)}
            {list.length ? INFLUENCE.map((lvl) => {
              const row = list.filter((e) => (e.influence || 'medium') === lvl.value)
              return (
                <section key={lvl.value} aria-labelledby={`inf-${lvl.value}`} className="flex flex-col gap-2">
                  <h3 id={`inf-${lvl.value}`} className="text-body font-semibold text-ink">{lvl.label} influence <span className="font-data font-normal">({row.length})</span></h3>
                  {row.length ? <div className="grid items-start gap-3 pg-sm:grid-cols-2 pg-xl:grid-cols-3">{row.map((e) => card(e))}</div> : <p className="text-caption font-normal text-ink-soft">None.</p>}
                </section>
              )
            }) : adding !== 'stakeholders' && (
              <EmptyState icon={Users} title="No stakeholders yet"
                action={<Button pzId="business.empty.add" data-pz-entity-id="stakeholders" variant="secondary" size="sm" icon={Plus} onClick={() => setAdding('stakeholders')}>Add the first stakeholder</Button>}>Draft them from Define, or add who decides, who uses it, who runs it and who regulates it.</EmptyState>
            )}
          </>
        )}

        {section === 'personas' && (
          <>
            {adding === 'personas' && form(null)}
            {/* Columns follow the room the grid has, not the window (user, 2026-12-10): one column up to about 1,150 px, two up to about 1,760 px. */}
            {list.length
              ? <section aria-label={`Personas (${list.length})`} className="grid items-start gap-4 grid-cols-[repeat(auto-fill,minmax(min(100%,36rem),1fr))]">{list.map((e) => card(e))}</section>
              : adding !== 'personas' && !drafts.length && (
                <EmptyState icon={UserRound} title="No personas yet"
                  action={<Button pzId="business.empty.add" data-pz-entity-id="personas" variant="secondary" size="sm" icon={Plus} onClick={() => setAdding('personas')}>Add the first persona</Button>}>Draft them from the user intents and the value proposition, or add one yourself.</EmptyState>
              )}
          </>
        )}
    </div>
  )
}
