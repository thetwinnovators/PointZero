// src/pointzero/views/client/BusinessPhase.jsx — phase 2 of Understand a
// client, D3 (Client Discovery update §3.2, CD-6): the business model as
// Canvas cards, how work flows from request to delivery, and who has a say.
// Each is a set of labelled hypotheses you add or have the model draft from
// Frame; drafts count for nothing until you accept them. The column on the
// right says what is there, computed by code: empty Canvas blocks, the
// stakeholders you have not heard from, the likely bottlenecks.

import { useState } from 'react'
import { ArrowDown, Building, Plus, Sparkles, Square, Users, Workflow } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Segmented, EmptyState } from '../../design/components/Misc.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { isPending } from '../../core/hypotheses.js'
import {
  CANVAS, INFLUENCE, SECTIONS, entries, accepted, businessSummary, addEntry, updateEntry, removeEntry, acceptEntry, discardEntry, moveEntry, sendToRegister,
} from '../../core/discovery.js'
import EntryCard from './EntryCard.jsx'
import EntryForm from './EntryForm.jsx'
import { useSectionDraft } from './useSectionDraft.js'

const TABS = [
  { value: 'canvas', label: 'Business model', icon: Building },
  { value: 'operations', label: 'Operations', icon: Workflow },
  { value: 'stakeholders', label: 'Stakeholders', icon: Users },
]
const ADD_LABEL = { operations: 'Add a step', stakeholders: 'Add a stakeholder' }
const READ = {
  canvas: 'How to read this: each block of the Business Model Canvas holds what you believe about that part of the business; the number is the order to fill it in, customers first. The label on each card says what backs it. Costs and revenue are drafted only from what the research states; otherwise ask the client, and edit any figure.',
  operations: 'How to read this: the steps run top to bottom, from a request coming in to it being delivered. A step marked as a likely bottleneck is worth asking about.',
  stakeholders: 'How to read this: rows are how much say each person or group has, highest first. "Not heard from yet" means you have only guessed what they want.',
}
// Desktop layout of the Canvas blocks (a 10-column grid, the usual Canvas
// arrangement). The blocks are listed in the order they are filled in, so
// that is the reading order on a narrow screen and for a screen reader.
const AREA = {
  partners: 'xl:col-start-1 xl:col-span-2 xl:row-start-1 xl:row-span-2',
  activities: 'xl:col-start-3 xl:col-span-2 xl:row-start-1',
  resources: 'xl:col-start-3 xl:col-span-2 xl:row-start-2',
  value: 'xl:col-start-5 xl:col-span-2 xl:row-start-1 xl:row-span-2',
  relationships: 'xl:col-start-7 xl:col-span-2 xl:row-start-1',
  channels: 'xl:col-start-7 xl:col-span-2 xl:row-start-2',
  segments: 'xl:col-start-9 xl:col-span-2 xl:row-start-1 xl:row-span-2',
  costs: 'xl:col-start-1 xl:col-span-5 xl:row-start-3',
  revenue: 'xl:col-start-6 xl:col-span-5 xl:row-start-3',
}

export default function BusinessPhase({ s, next }) {
  const { item } = s
  const [section, setSection] = useState('canvas')
  const [adding, setAdding] = useState(null)        // 'operations' | 'stakeholders' | a Canvas block key
  const draft = useSectionDraft(s)
  const hasProblem = !!String(item.clientProfile?.problemYours ?? '').trim()
  const sum = businessSummary(item)
  const save = (fn) => s.save(fn(s.latest.current))
  const drafts = entries(item, section).filter(isPending)
  const list = accepted(item, section)
  const counts = Object.fromEntries(TABS.map((t) => [t.value, entries(item, t.value).length]))

  const card = (e, extra = {}) => (
    <EntryCard key={e.id} item={item} section={section} e={e} {...extra}
      onSave={(fields) => save((it) => (isPending(e) ? acceptEntry(updateEntry(it, section, e.id, fields), section, e.id) : updateEntry(it, section, e.id, fields)))}
      onAccept={() => save((it) => acceptEntry(it, section, e.id))}
      onReject={() => save((it) => discardEntry(it, section, e.id))}
      onDelete={() => save((it) => removeEntry(it, section, e.id))}
      onToRegister={(fields) => save((it) => sendToRegister(it, section, e.id, fields).item)} />
  )
  const form = (initial) => (
    <div className="rounded-md border border-line bg-page p-3 shadow-card">
      <EntryForm item={item} section={section} initial={initial} onCancel={() => setAdding(null)}
        onSave={async (fields) => { await save((it) => addEntry(it, section, fields).item); setAdding(null) }} />
    </div>
  )

  return (
    <div className="flex min-w-0 flex-col gap-8">
        <div className="flex flex-col gap-2">
          <h2 className="text-h2 text-ink">Understand the business</h2>
          <p className="max-w-[80ch] text-body text-ink">How the client most likely works: how they make money, how work gets done and who has a say. Everything here is a hypothesis until the client confirms it; turn the ones that matter into hypotheses to check.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Segmented pzId="business.section" label="Show" value={section} onChange={(v) => { setSection(v); setAdding(null) }}
            options={TABS.map((t) => ({ ...t, label: counts[t.value] ? `${t.label} (${counts[t.value]})` : t.label }))} />
          <span className="flex-1" />
          {!draft.drafting && (
            <Button pzId="business.draft" variant={next === 'draft-business' && section === 'canvas' && !adding ? 'primary' : 'secondary'} icon={Sparkles}
              disabled={!hasProblem} title={hasProblem ? undefined : 'Describe the problem in Frame first.'} onClick={() => draft.start(section)}>
              Draft from Frame
            </Button>
          )}
          {section !== 'canvas' && (
            <Button pzId="business.add" variant="secondary" icon={Plus} disabled={adding === section} onClick={() => setAdding(section)}>{ADD_LABEL[section]}</Button>
          )}
        </div>
        {!hasProblem && <p className="text-caption font-normal text-ink">Describe the problem in Frame to draft from it.</p>}

        <section aria-label="What you have so far" data-pz-id="business.summary" className="flex flex-col gap-5 rounded-md border border-line bg-page px-6 py-5 shadow-card">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 className="text-h3 text-ink">What you have so far</h3>
            <p className="text-caption font-normal text-ink">Counted by PointZero from the entries you accepted.{sum.pending > 0 ? ` ${sum.pending} ${sum.pending === 1 ? 'draft waits' : 'drafts wait'} for review and ${sum.pending === 1 ? 'is' : 'are'} not counted.` : ''}</p>
          </div>
          <div className="grid gap-x-8 gap-y-5 md:grid-cols-2 xl:grid-cols-[auto_repeat(3,minmax(0,1fr))]">
            <dl className="grid grid-cols-3 gap-3 text-center">
              {[['Cards', sum.cards], ['Steps', sum.steps], ['People', sum.stakeholders]].map(([k, v]) => (
                <div key={k} className="flex min-w-[4.5rem] flex-col gap-1 rounded-sm border border-line px-3 py-2"><dt className="text-caption font-normal text-ink">{k}</dt><dd className="font-mono text-h3 text-ink">{v}</dd></div>
              ))}
            </dl>
            <div className="flex flex-col gap-1.5">
              <h4 className="text-caption text-ink">Canvas blocks with nothing yet ({sum.emptyBlocks.length})</h4>
              <p className="text-body text-ink">{sum.emptyBlocks.length ? sum.emptyBlocks.map((b) => b.label).join(', ') : 'None: every block has a card.'}</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <h4 className="text-caption text-ink">Who you have not heard from ({sum.notHeard.length})</h4>
              {sum.notHeard.length ? <ul className="flex list-disc flex-col gap-1 pl-5 text-body text-ink">{sum.notHeard.map((p) => <li key={p.id}>{p.text}</li>)}</ul> : <p className="text-body text-ink">{sum.stakeholders ? 'You have heard from everyone listed.' : 'No stakeholders yet.'}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <h4 className="text-caption text-ink">Likely bottlenecks ({sum.bottlenecks.length})</h4>
              {sum.bottlenecks.length ? <ul className="flex list-disc flex-col gap-1 pl-5 text-body text-ink">{sum.bottlenecks.map((p) => <li key={p.id}>{p.text}: {p.bottleneck}</li>)}</ul> : <p className="text-body text-ink">None marked.</p>}
            </div>
          </div>
        </section>

        {draft.drafting && (
          <Generating label={`Drafting ${SECTIONS[draft.drafting].title.toLowerCase()} from Frame…`}
            action={<Button pzId="business.draft.stop" variant="secondary" size="sm" icon={Square} onClick={draft.stop}>Stop</Button>} />
        )}

        {drafts.length > 0 && (
          <section aria-labelledby="bdrafts-h" className="flex flex-col gap-3">
            <div className="flex flex-col gap-0.5">
              <h3 id="bdrafts-h" className="text-h3 text-ink">Drafts to review ({drafts.length})</h3>
              <p className="text-caption font-normal text-ink">The model drafted these from Frame. They count for nothing until you accept them; they are also in Review.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">{drafts.map((e) => card(e))}</div>
          </section>
        )}

        <p className="text-caption font-normal text-ink">{READ[section]}</p>

        {section === 'canvas' && (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-10" role="list" aria-label="Business Model Canvas">
            {CANVAS.blocks.map((b) => {
              const cards = list.filter((e) => e.block === b.key)
              return (
                <section key={b.key} role="listitem" aria-labelledby={`blk-${b.key}`} data-pz-id="business.canvas.block" data-pz-entity-id={b.key}
                  className={`flex min-h-[10rem] flex-col gap-3 rounded-md border border-line bg-page p-4 shadow-card ${AREA[b.key]}`}>
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 flex h-6 min-w-6 flex-shrink-0 items-center justify-center rounded-sm border border-primary bg-primary-tint px-1 font-mono text-caption text-ink"
                      title={`Fill in step ${b.n} of ${CANVAS.blocks.length}`}><span className="sr-only">Step </span>{b.n}</span>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <h3 id={`blk-${b.key}`} className="text-body font-semibold text-ink">{b.label}</h3>
                      <p className="text-caption font-normal text-ink">{b.ask}</p>
                    </div>
                    {/* An empty costs or revenue block asks the question with its own button instead (one button per action). */}
                    {!(b.money && !cards.length && adding !== b.key) && (
                      <Button pzId="business.canvas.add" data-pz-entity-id={b.key} variant="tertiary" size="icon" icon={Plus} aria-label={`Add to ${b.label}`} title={`Add to ${b.label}`}
                        disabled={adding === b.key} onClick={() => setAdding(b.key)} />
                    )}
                  </div>
                  {adding === b.key && form(b.money ? { block: b.key, basis: { kind: 'client' } } : { block: b.key })}
                  {cards.map((e) => card(e, { compact: true }))}
                  {!cards.length && adding !== b.key && (b.money ? (
                    <div data-pz-id="business.canvas.ask" data-pz-entity-id={b.key} className="flex flex-col gap-2 rounded-sm border border-dashed border-line px-3 py-3">
                      <p className="text-caption font-normal text-ink">Not in the research yet. Ask the client:</p>
                      <p className="text-body text-ink">{b.question}</p>
                      <span><Button pzId="business.canvas.answer" data-pz-entity-id={b.key} variant="tertiary" size="sm" icon={Plus} onClick={() => setAdding(b.key)}>Add what they said</Button></span>
                    </div>
                  ) : <p className="text-caption font-normal text-ink">Nothing yet.</p>)}
                </section>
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
                      <span className="mt-3 w-7 flex-shrink-0 text-right font-mono text-caption font-normal text-ink" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                      <div className="min-w-0 flex-1">{card(e, { onMove: (by) => save((it) => moveEntry(it, 'operations', e.id, by)), first: i === 0, lastOne: i === list.length - 1 })}</div>
                    </div>
                    {i < list.length - 1 && <ArrowDown size={16} strokeWidth={1.5} className="ml-12 text-ink-muted" aria-hidden="true" />}
                  </li>
                ))}
              </ol>
            ) : adding !== 'operations' && (
              <EmptyState icon={Workflow} title="No steps yet">Draft them from Frame, or add the first step: how does a request reach the client?</EmptyState>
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
                  <h3 id={`inf-${lvl.value}`} className="text-body font-semibold text-ink">{lvl.label} influence <span className="font-mono font-normal">({row.length})</span></h3>
                  {row.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{row.map((e) => card(e))}</div> : <p className="text-caption font-normal text-ink">None.</p>}
                </section>
              )
            }) : adding !== 'stakeholders' && (
              <EmptyState icon={Users} title="No stakeholders yet">Draft them from Frame, or add who decides, who uses it, who runs it and who regulates it.</EmptyState>
            )}
          </>
        )}
    </div>
  )
}
