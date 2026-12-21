// src/pointzero/views/client/ResearchPhase.jsx — phase 4 of Understand a
// client, D4 (Client Discovery update §3.4, CD-8 to CD-10; D4 answers
// 2026-12-02): a journey map per persona (stages × lanes, every cell with its
// own label, the emotion line drawn with words), the pain point map with the
// severity you set, a heuristic review of the interface you describe (and,
// with a vision model chosen in Settings, screenshots that are not stored),
// and the research plan. Drafts are Pending review and count for nothing
// until you accept them; the plan's methods, samples and effort come from
// code, never from the model.

import { PointIcon } from '../../design/components/Logo.jsx'
import { useState } from 'react'
import { curatedTabs } from '../../core/outputState.js'
import { addToRegister, useShowInRegister } from './registerAdd.js'
import { useRequestedDraft, requestDraft, draftsFor } from './requestedDraft.js'
import { showToast } from '../../ui/toastStore.js'
import { ArrowRight, CheckCheck, ClipboardList, FileDown, Flame, ImagePlus, Mic, Plus, Route, ScanSearch, Settings2, Square, Target, Trash2, UserRound, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Card, Segmented, EmptyState } from '../../design/components/Misc.jsx'
import { SelectField, TextArea } from '../../design/components/Field.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { isPending, register, OPEN_STATUSES } from '../../core/hypotheses.js'
import {
  entries, accepted, addEntry, updateEntry, removeEntry, acceptEntry, discardEntry, moveEntry,
  SEVERITIES, HEURISTICS_CREDIT, COVER_NOTE,
} from '../../core/discovery.js'
import { journeyFor, emotionCurve, painMap } from '../../core/journeys.js'
import { researchPlan, planMarkdown } from '../../core/researchPlan.js'
import CopyButton from '../../ui/CopyButton.jsx'
import TrayPanel, { TrayCard } from '../../design/components/TrayPanel.jsx'
import { maskClient } from '../../core/clientDiscovery.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { fileName, saveBlob } from '../sprint/downloads.js'
import EntryCard from './EntryCard.jsx'
import DownloadArtifact from '../path/DownloadArtifact.jsx'
import EntryForm, { EntryFormFooter } from './EntryForm.jsx'
import ValueCanvas from './ValueCanvas.jsx'
import { QuestionsAndAnswers } from '../sprint/DefinePhase.jsx'
import { SectionLook } from '../sprint/sectionLook.js'
import { Dialog } from '../../design/components/Dialog.jsx'
import { useSectionDraft } from './useSectionDraft.js'
import PhaseHeader from '../sprint/PhaseHeader.jsx'

const TABS = [
  { value: 'journeys', label: 'Journey maps', icon: Route },
  { value: 'pains', label: 'Pain points', icon: Flame },
  // Moved here from Intent discovery (user, 2026-12-08).
  { value: 'value', label: 'Value proposition', icon: Target },
  { value: 'heuristics', label: 'Heuristic review', icon: ScanSearch },
  { value: 'plan', label: 'Research plan', icon: ClipboardList },
  // Moved here from Problem definition (user, 2026-12-08).
  { value: 'interview', label: 'User interview', icon: Mic },
]
const SECTION_OF = { journeys: 'journeys', pains: 'journeys', value: 'valueProp', heuristics: 'heuristics', plan: 'questions' }
const DRAFTING = {
  journeys: 'Drafting the journey from the persona and the client steps…',
  heuristics: 'Reviewing the interface against the 10 usability heuristics…',
  questions: 'Drafting research questions from the open hypotheses…',
  valueProp: 'Drafting the Value Proposition Canvas from Define…',
}
const MAX_SHOTS = 3

/** A screenshot shrunk to at most 768 px on its longest side, as base64 without the data: prefix. Kept in memory only. */
async function shrink(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url })
    const k = Math.min(1, 768 / Math.max(img.width, img.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    return { name: file.name, data: c.toDataURL('image/jpeg', 0.85).split(',')[1] }
  } finally { URL.revokeObjectURL(url) }
}

/**
 * The emotion line: one point per stage, its feeling in words beside it; a stage not rated is a gap, said in words.
 * `onRate(stageId)` goes to that stage's Emotions cell to rate it (user, 2026-12-08: no dead ends).
 */
function EmotionLine({ curve, onRate = null }) {
  if (!curve.length) return null
  const left = 112, step = 168, top = 20, row = 28
  const w = left + step * curve.length
  const y = (score) => top + (5 - score) * row
  const x = (i) => left + step * i + step / 2
  const segs = []
  curve.forEach((p, i) => { if (p.score && curve[i + 1]?.score) segs.push([i, i + 1]) })
  const rated = curve.filter((p) => p.score).length
  return (
    <Card as="figure" radius="md" data-pz-id="research.emotion" className="flex flex-col gap-3 px-6 py-5">
      <figcaption className="flex flex-col gap-0.5">
        <span className="text-h3 text-heading">How it feels, stage by stage</span>
        <span className="text-caption font-normal text-ink-soft">Drawn by PointZero from the accepted Emotions cells you rated ({rated} of {curve.length} stages). Rate a cell by editing it.</span>
      </figcaption>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${w} ${top + row * 4 + 44}`} width={w} height={top + row * 4 + 44} role="img"
          aria-label={curve.map((p) => `${p.stage}: ${p.feeling ?? 'not rated'}`).join('; ')}>
          {[5, 3, 1].map((v) => (
            <g key={v}>
              <line x1={left} x2={w} y1={y(v)} y2={y(v)} className="stroke-line" strokeWidth="1" />
              <text x={left - 8} y={y(v) + 4} textAnchor="end" className="fill-ink text-caption">{v === 5 ? 'Very positive' : v === 3 ? 'Neutral' : 'Very negative'}</text>
            </g>
          ))}
          {segs.map(([a, b]) => <line key={a} x1={x(a)} y1={y(curve[a].score)} x2={x(b)} y2={y(curve[b].score)} className="stroke-primary" strokeWidth="2" />)}
          {curve.map((p, i) => (
            <g key={p.stageId}>
              {p.score
                ? <><circle cx={x(i)} cy={y(p.score)} r="5" className="fill-primary" /><text x={x(i)} y={y(p.score) - 10} textAnchor="middle" className="fill-ink text-caption">{p.feeling}</text></>
                : <text x={x(i)} y={y(3) - 10} textAnchor="middle" className="fill-ink text-caption">Not rated</text>}
              <text x={x(i)} y={top + row * 4 + 30} textAnchor="middle" className="fill-ink text-caption font-medium">{p.stage.length > 24 ? `${p.stage.slice(0, 23)}…` : p.stage}</text>
            </g>
          ))}
        </svg>
      </div>
      <ol className="grid gap-x-6 gap-y-1 text-caption font-normal text-ink-soft pg-md:grid-cols-2">
        {curve.map((p) => (
          <li key={p.stageId}>
            <span className="font-medium">{p.stage}:</span> {p.feeling ?? 'not rated'}{p.words ? `, "${p.words}"` : ''}
            {!p.score && onRate && (
              <>{' '}<Button pzId="research.emotion.rate" variant="inline" data-pz-entity-id={p.stageId} onClick={() => onRate(p.stageId, !!p.words)}
                aria-label={`Rate it: ${p.stage}`}>Rate it</Button></>
            )}
          </li>
        ))}
      </ol>
    </Card>
  )
}

// `only`: the parts shown, when this is a sub-tab of another tab (user, 2026-12-08: the
// navigation follows the discovery and ideation process); `title` and `description` head it.
// `stack`: show every part in `only` one under the other, with no switch (user, 2026-12-09: "please no sub-sub tabs").
export default function ResearchPhase({ s, next, only = null, title = null, description = null, stack = false, level = null }) {
  const { item } = s
  // Only the sub-tabs for outputs the project uses (user, 2026-12-07: "customize the sub tabs to the user's intentions").
  const curated = curatedTabs(item, TABS, { journeys: ['journey'], pains: ['journey', 'painMap'], value: ['valueProp'], heuristics: ['usability'], plan: ['researchPlan'], interview: ['interviewGuide'] })
  const mine = only ? curated.filter((t) => only.includes(t.value)) : curated
  const tabs = mine.length ? mine : TABS.filter((t) => !only || only.includes(t.value))
  const [picked, setTab] = useState(next === 'draft-questions' ? 'plan' : tabs[0].value)
  const tab = tabs.some((t) => t.value === picked) ? picked : tabs[0].value
  const [adding, setAdding] = useState(null)        // 'stage' | { stageId, lane } | 'heuristics' | 'questions' | { block } (Value proposition)
  // Accepted personas, and draft personas .0 already mapped (user, 2026-12-21: a run
  // drafts a journey for each draft persona, so you see it without accepting first).
  const mapped = new Set(entries(item, 'journeys').map((e) => e.personaId))
  const personas = entries(item, 'personas').filter((e) => !isPending(e) || mapped.has(e.id))
  const personaLabel = (p) => `${p.text.slice(0, 80)}${isPending(p) ? ' (draft)' : ''}`
  const [personaPick, setPersona] = useState(null)
  const personaId = personas.some((p) => p.id === personaPick) ? personaPick : personas[0]?.id ?? null
  const [ux, setUx] = useState(item.uxSource?.text ?? '')
  const [shots, setShots] = useState([])
  const draft = useSectionDraft(s)
  const showInRegister = useShowInRegister()
  const save = (fn) => s.save(fn(s.latest.current))
  const section = SECTION_OF[tab]
  const vision = OLLAMA_CONFIG.visionModel

  const card = (sec, e, extra = {}) => (
    <EntryCard key={e.id} item={item} section={sec} e={e} {...extra}
      onStatus={(status) => save((it) => updateEntry(it, sec, e.id, { status }))}
      onSave={(fields) => save((it) => (isPending(e) ? acceptEntry(updateEntry(it, sec, e.id, fields), sec, e.id) : updateEntry(it, sec, e.id, fields)))}
      onAccept={() => save((it) => acceptEntry(it, sec, e.id))}
      onReject={() => save((it) => discardEntry(it, sec, e.id))}
      onDelete={() => save((it) => removeEntry(it, sec, e.id))}
      onToRegister={(fields) => addToRegister(s, sec, e.id, fields, showInRegister)} onShowHypothesis={showInRegister} />
  )
  const form = (sec, { initial = null, fixed = null, label } = {}) => (
    <Card radius="md" className="p-4">
      <EntryForm item={item} section={sec} initial={initial} fixed={fixed} saveLabel={label} onCancel={() => setAdding(null)}
        onSave={async (fields) => { await save((it) => addEntry(it, sec, fields).item); setAdding(null) }} />
    </Card>
  )
  const valueForm = (initial) => (
    <Card radius="md" className="p-3">
      <EntryForm item={item} section="valueProp" initial={initial} onCancel={() => setAdding(null)}
        onSave={async (fields) => { await save((it) => addEntry(it, 'valueProp', fields).item); setAdding(null) }} />
    </Card>
  )
  const saveUx = () => { if ((item.uxSource?.text ?? '') !== ux) save((it) => ({ ...it, uxSource: { ...(it.uxSource ?? {}), text: ux.slice(0, 4000) } })) }
  async function addShots(files) {
    const room = MAX_SHOTS - shots.length
    const picked = [...files].filter((f) => f.type.startsWith('image/')).slice(0, Math.max(0, room))
    const out = []
    for (const f of picked) { try { out.push(await shrink(f)) } catch { /* not an image the browser can read: skip it */ } }
    setShots((cur) => [...cur, ...out].slice(0, MAX_SHOTS))
  }

  const journey = personaId ? journeyFor(item, personaId) : { stages: [], cells: [], grid: [] }
  const pendingJ = [...journey.stages, ...journey.cells].filter(isPending).length
  const openHyps = researchPlan(item)
  const drafts = section === 'journeys' ? [] : entries(item, section).filter(isPending)
  const list = section === 'journeys' ? [] : accepted(item, section)
  const hasProblem = !!String(item.clientProfile?.problemYours ?? '').trim()
  const canDraft = tab === 'journeys' ? !!personaId : tab === 'heuristics' ? !!(ux.trim() || shots.length) : tab === 'plan' ? register(item).some((h) => !isPending(h) && OPEN_STATUSES.includes(h.status)) : tab === 'value' ? hasProblem : false
  // From the header's "Draft a journey map" and "Draft research questions".
  useRequestedDraft(draftsFor({
    'draft-journey': () => { if (!personaId || draft.drafting) return; setTab('journeys'); setAdding(null); draft.start(SECTION_OF.journeys, { personaId }) },
    // Start on Usability hypotheses: the heuristic review drafts at once when
    // the interface is described; otherwise it takes you to the box to fill.
    'start-heuristics': () => {
      setTab('heuristics'); setAdding(null)
      if (draft.drafting) return
      if (ux.trim() || shots.length) { draft.start(SECTION_OF.heuristics, { images: shots.map((x) => x.data) }); return }
      setTimeout(() => {
        const box = document.querySelector('[data-pz-id="research.ux.text"]')
        box?.scrollIntoView({ block: 'center', behavior: 'smooth' }); box?.focus()
      }, 80)
      showToast({ severity: 'info', title: 'Describe the interface to start', body: 'Write how it works or add screenshots, then select Draft findings.' })
    },
    'draft-value': () => { if (!hasProblem || draft.drafting) return; setTab('value'); setAdding(null); draft.start(SECTION_OF.value, {}) },
    'draft-questions': () => { if (draft.drafting || !register(item).some((h) => !isPending(h) && OPEN_STATUSES.includes(h.status))) return; setTab('plan'); setAdding(null); draft.start(SECTION_OF.plan, {}) },
  }, { 'draft-journey': 'journeys', 'start-heuristics': 'heuristics', 'draft-value': 'value', 'draft-questions': 'plan' }, (t) => tabs.some((x) => x.value === t)))
  const why = tab === 'journeys' ? 'Accept a persona first, in Research, Personas & empathy maps.' : tab === 'heuristics' ? 'Describe the interface first.' : tab === 'value' ? 'Describe the problem in Define first.' : 'Add hypotheses to the register first.'
  // Rate a stage's feeling: the Edit on its Emotions note when there is one, otherwise a new note there.
  const rate = (stageId, hasNote) => {
    const edit = hasNote && document.querySelector(`[data-pz-id="research.cell"][data-pz-entity-id="${stageId}:emotions"] [data-pz-id="discovery.entry.edit"]`)
    if (edit) { edit.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); edit.focus({ preventScroll: true }); return }
    setAdding({ stageId, lane: 'emotions' })
  }
  // From the pain point map to the journey map, optionally with a pain point started at a stage.
  const hasJourneys = tabs.some((t) => t.value === 'journeys')
  // Without the journey map on the path, stages and pain points are added here (user, 2026-12-08: no dead ends).
  const toJourneys = hasJourneys ? (open = null) => { setTab('journeys'); setAdding(open) } : (open = null) => setAdding(open)
  const painStage = !hasJourneys && adding?.lane === 'pain' ? journey.stages.find((st) => st.id === adding.stageId) : null

  const personaSelect = personas.length > 0 && (
    <SelectField pzId="research.persona" label="Persona" value={personaId ?? ''} onChange={(e) => { setPersona(e.target.value); setAdding(null) }}
      options={personas.map((p) => ({ value: p.id, label: personaLabel(p) }))} className="min-w-[16rem] h-10! text-caption!" />
  )
  // The way to personas is a button here, not directions to a tab (UX review F4, 2026-12-07).
  const noPersona = (
    <EmptyState icon={UserRound} title="No personas yet"
      action={<Button pzId="research.persona.draft" variant="agent" size="sm" icon={PointIcon} to="?phase=research&part=personas" onClick={() => requestDraft('draft-personas')}>Draft personas</Button>}>
      A journey belongs to a persona. .0 drafts them in Research, under Personas &amp; empathy maps; accept the ones that fit.
    </EmptyState>
  )

  // The persona and actions; on a drawn journey map they sit in the map's title row (user, 2026-12-06).
  const buttons = (
    <>
      {tab === 'journeys' && personaId && <Button pzId="research.stage.add" size="inner" className="text-caption!" variant="secondary" icon={Plus} disabled={adding === 'stage'} onClick={() => setAdding('stage')}>Add a stage</Button>}
      {tab === 'journeys' && personaId && <Button pzId="research.lane.add" size="inner" className="text-caption!" variant="secondary" icon={Plus} disabled={adding === 'lane'} onClick={() => setAdding('lane')}>Add a lane</Button>}
      {tab === 'heuristics' && <Button pzId="research.finding.add" size="inner" className="text-caption!" variant="secondary" icon={Plus} disabled={adding === 'heuristics'} onClick={() => setAdding('heuristics')}>Add a finding</Button>}
      {tab === 'plan' && <Button pzId="research.question.add" size="inner" className="text-caption!" variant="secondary" icon={Plus} disabled={adding === 'questions'} onClick={() => setAdding('questions')}>Add a question</Button>}
      {tab !== 'pains' && tab !== 'interview' && !draft.drafting && (
        <Button pzId="research.draft" size="inner" className="text-caption!" data-pz-entity-id={tab} variant="agent" icon={PointIcon}
          disabled={!canDraft} title={canDraft ? undefined : why}
          onClick={() => draft.start(section, tab === 'journeys' ? { personaId } : tab === 'heuristics' ? { images: shots.map((x) => x.data) } : {})}>
          {tab === 'journeys' ? 'Draft the journey' : tab === 'heuristics' ? 'Draft findings' : tab === 'value' ? 'Draft the canvas' : 'Draft questions'}
        </Button>
      )}
    </>
  )
  const showPersona = tab === 'journeys' || tab === 'pains'
  // On a drawn journey map the persona and buttons sit in its title row; otherwise
  // the buttons go top right like every phase (user, 2026-12-08), the persona stays here.
  const onMap = tab === 'journeys' && personaId && journey.stages.length > 0
  const mapTools = onMap ? (
    <>
      {/* Right above the map (user, 2026-12-09: "place this directly above the journey map"); the
          label beside the picker so every control lines up on one centre line. */}
      {personas.length > 0 && (
        <div className="[&>div]:flex-row! [&>div]:items-center! [&>div]:gap-2! [&_label]:text-caption!">
          <SelectField pzId="research.persona" label="Persona" size="sm" value={personaId ?? ''} onChange={(e) => { setPersona(e.target.value); setAdding(null) }}
            options={personas.map((p) => ({ value: p.id, label: personaLabel(p) }))} className="min-w-[16rem] h-10!" />
        </div>
      )}
      {buttons}
      {/* Accept every draft on this map at once (user, 2026-12-06): stages first, then their cells. */}
      {pendingJ > 0 && (
        <Button pzId="research.journey.accept-all" variant="primary" size="inner" className="text-caption!" icon={CheckCheck}
          onClick={() => save((it) => [...journey.stages, ...journey.cells].filter(isPending).reduce((acc, e) => acceptEntry(acc, 'journeys', e.id), it))}>
          Accept all ({pendingJ})
        </Button>
      )}
    </>
  ) : null
  const mapNote = onMap ? (
    <>
      {journey.stages.length} {journey.stages.length === 1 ? 'stage' : 'stages'}. Stages run left to right; each row is a lane. Every cell carries its own label.
      {pendingJ > 0 ? ` ${pendingJ} ${pendingJ === 1 ? 'draft waits' : 'drafts wait'} for review: marked Pending review, they count for nothing until you accept them.` : ''}
    </>
  ) : null

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <PhaseHeader level={level ?? (only ? 3 : 2)} title={title ?? 'CX & UX research'}
        description={description ?? "How each persona likely moves through the client's service, where it hurts, which usability problems the interface may have, and the research that would check it. All of it is a hypothesis until you check it with real users."}
        download={onMap ? <DownloadArtifact item={item} outputKey="journey" name="Journey map" /> : null}
        // One header (user, 2026-12-09: "consolidate the header"): on a drawn map the
        // map's count and how to read it are the note under the description; the
        // persona and the Add buttons sit right above the map, and Draft the journey
        // goes to the page's one .0 button wherever it is drawn.
        actions={onMap ? null : buttons}
        note={onMap ? mapNote : null} />

      {/* The section tabs stay at the top as you scroll (user, 2026-12-06), under the project header. */}
      {/* Inside another tab's sub-tab, its own parts are a plain switcher (the dark bar is the tab's). */}
      {only ? !stack && tabs.length > 1 && (
        <div className="flex">
          <Segmented pzId="research.view" label="Show" value={tab} onChange={(v) => { setTab(v); setAdding(null) }} options={tabs} />
        </div>
      ) : (
        <div className="pointer-events-none sticky top-[calc(var(--pz-sprint-top,8rem)-0.5rem)] z-[15] flex justify-center">
          <Segmented pzId="research.view" label="Show" size="bar" value={tab} onChange={(v) => { setTab(v); setAdding(null) }} options={tabs} />
        </div>
      )}
      {/* Persona and actions; on a drawn journey map they move into its title row (user, 2026-12-06). */}
      {!onMap && showPersona && personaSelect && <div className="flex flex-wrap items-end gap-2">{personaSelect}</div>}
      {/* Why Draft questions is off, with the way to fix it (user, 2026-12-08: no dead ends). */}
      {tab === 'plan' && !canDraft && !draft.drafting && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption font-normal text-ink-soft">
          <span>Drafting questions needs an open hypothesis in the register.</span>
          <Button pzId="research.plan.to-register" variant="tertiary" size="sm" iconRight={ArrowRight} onClick={() => showInRegister(null)}>Go to the register</Button>
        </div>
      )}

      {draft.drafting && (
        <Generating label={DRAFTING[draft.drafting] ?? 'Drafting…'}
          action={<Button pzId="research.draft.stop" variant="secondary" size="sm" icon={Square} onClick={draft.stop}>Stop</Button>} />
      )}

      {tab === 'journeys' && (!personaId ? noPersona : (
        <>
          {adding === 'stage' && form('journeys', { fixed: { kind: 'stage', personaId }, initial: { kind: 'stage' }, label: 'Add the stage' })}
          {adding === 'lane' && form('journeys', { fixed: { kind: 'lane', personaId }, initial: { kind: 'lane' }, label: 'Add the lane' })}
          {journey.stages.length ? (
            <>
              <section aria-label={`Journey map, ${journey.stages.length} ${journey.stages.length === 1 ? 'stage' : 'stages'}`} data-pz-id="research.journey" className="pz-bleed flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">{mapTools}</div>
                <Card radius="md" className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-body text-ink" style={{ minWidth: `${160 + journey.stages.length * 260}px` }}>
                    <thead className="bg-subtle align-top">
                      <tr>
                        <th scope="col" className="w-40 border-b border-line px-3 py-3 text-caption font-medium">Lane</th>
                        {journey.stages.map((st, i) => (
                          <th key={st.id} scope="col" className="min-w-[16rem] border-b border-l border-line p-2 font-normal">
                            {card('journeys', st, { compact: true, onMove: (by) => save((it) => moveEntry(it, 'journeys', st.id, by)), first: i === 0, lastOne: i === journey.stages.length - 1 })}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {journey.grid.map((row) => (
                        <tr key={row.lane.key} className="align-top">
                          <th scope="row" className="border-b border-line px-3 py-3 font-medium">
                            <span className="flex flex-col gap-0.5"><span className="text-body">{row.lane.label}</span><span className="text-caption font-normal">{row.lane.ask}</span></span>
                            {row.lane.entryId && (
                              <Button pzId="research.lane.remove" data-pz-entity-id={row.lane.entryId} variant="tertiary" size="sm" icon={Trash2} className="mt-1"
                                aria-label={`Remove the ${row.lane.label} lane and its cells`} title="Remove this lane and its cells"
                                onClick={() => save((it) => removeEntry(it, 'journeys', row.lane.entryId))}>Remove</Button>
                            )}
                          </th>
                          {row.cells.map((cells, i) => {
                            const st = journey.stages[i]
                            const here = adding && adding.stageId === st.id && adding.lane === row.lane.key
                            return (
                              <td key={st.id} data-pz-id="research.cell" data-pz-entity-id={`${st.id}:${row.lane.key}`} className="border-b border-l border-line p-2">
                                {/* Square notes sit side by side and wrap (user, 2026-12-06); the form and Add take a row of their own. */}
                                <div className="flex flex-wrap items-start gap-2">
                                  {cells.map((c) => card('journeys', c, { compact: true }))}
                                  <span className="basis-full"><Button pzId="research.cell.add" data-pz-entity-id={`${st.id}:${row.lane.key}`} variant="tertiary" size="sm" icon={Plus}
                                    aria-label={`Add to ${row.lane.label} at ${st.text}`} disabled={isPending(st)} title={isPending(st) ? 'Accept the stage first.' : undefined}
                                    onClick={() => setAdding({ stageId: st.id, lane: row.lane.key })}>Add</Button></span>
                                  {/* Adding to a cell opens a modal, not a form inside the map (user, 2026-12-07). */}
                                  {here && (
                                    <Dialog open onClose={() => setAdding(null)} pzId="research.cell.dialog" width="max-w-[640px]"
                                      title={`Add to ${row.lane.label}`} description={`At the stage: ${st.text}`}
                                      close={<Button pzId="research.cell.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={() => setAdding(null)} />}
                                      footer={<EntryFormFooter formId="research-cell-form" saveLabel="Add to the map" onCancel={() => setAdding(null)} />}>
                                      <EntryForm item={item} section="journeys" initial={{ kind: 'cell', lane: row.lane.key }} formId="research-cell-form"
                                        fixed={{ kind: 'cell', stageId: st.id, ...(row.lane.entryId ? { lane: row.lane.key } : {}) }} onCancel={() => setAdding(null)}
                                        onSave={async (fields) => { await save((it) => addEntry(it, 'journeys', fields).item); setAdding(null) }} />
                                    </Dialog>
                                  )}
                                </div>
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>
              </section>
              {/* Under the map it is drawn from (user, 2026-12-04). */}
              <EmotionLine curve={emotionCurve(item, personaId)} onRate={rate} />
            </>
          ) : adding !== 'stage' && (
            <EmptyState icon={Route} title="No journey for this persona yet"
              action={<Button pzId="research.empty.add" data-pz-entity-id="journeys" variant="secondary" size="sm" icon={Plus} onClick={() => setAdding('stage')}>Add the first stage</Button>}>Draft it from the persona and the client&apos;s steps, or add the first stage: where does their journey start?</EmptyState>
          )}
        </>
      ))}

      {(tab === 'pains' || (stack && tabs.some((t) => t.value === 'pains') && !!personaId && journey.stages.length > 0)) && (!personaId ? noPersona : (
        <>
          {!hasJourneys && adding === 'stage' && form('journeys', { fixed: { kind: 'stage', personaId }, initial: { kind: 'stage' }, label: 'Add the stage' })}
          <PainMap item={item} personaId={personaId} save={save} onJourneys={toJourneys} inline={!hasJourneys} addingStage={adding === 'stage'}
            pending={pendingJ} onReview={hasJourneys ? () => { setTab('journeys'); setAdding(null) } : null}
            onDraft={draft.drafting ? null : () => { setTab('journeys'); setAdding(null); draft.start(SECTION_OF.journeys, { personaId }) }} />
          {painStage && (
            <Dialog open onClose={() => setAdding(null)} pzId="research.pains.dialog" width="max-w-[640px]"
              title="Add a pain point" description={`At the stage: ${painStage.text}`}
              close={<Button pzId="research.pains.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={() => setAdding(null)} />}
              footer={<EntryFormFooter formId="research-pain-form" saveLabel="Add the pain point" onCancel={() => setAdding(null)} />}>
              <EntryForm item={item} section="journeys" initial={{ kind: 'cell', lane: 'pain' }} formId="research-pain-form"
                fixed={{ kind: 'cell', stageId: painStage.id, lane: 'pain' }} onCancel={() => setAdding(null)}
                onSave={async (fields) => { await save((it) => addEntry(it, 'journeys', fields).item); setAdding(null) }} />
            </Dialog>
          )}
        </>
      ))}

      {tab === 'heuristics' && (
        <>
          <Card as="section" radius="md" aria-labelledby="ux-h" data-pz-id="research.ux" className="flex flex-col gap-4 px-6 py-5">
            <div className="flex flex-col gap-0.5">
              <h3 id="ux-h" className="text-h3 text-heading">What to review</h3>
              <p className="max-w-[80ch] text-caption font-normal text-ink-soft">Describe the client&apos;s current interface: its screens, what each shows and what users do on it. The files you added to the project are read too. Findings are likely issues to check, not a usability test.</p>
            </div>
            <TextArea pzId="research.ux.text" label="The interface, in your words" rows={6} value={ux} onChange={(e) => setUx(e.target.value)} onBlur={saveUx}
              placeholder="Example: The refill page is a form with name, date of birth and medicine. After Submit it returns to the home page with no message." counter={`${ux.length} / 4000`} />
            {vision ? (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-sm border border-line px-3 text-caption text-ink-soft hover:bg-subtle ${shots.length >= MAX_SHOTS ? 'pointer-events-none opacity-50' : ''}`}>
                    <ImagePlus size={14} strokeWidth={1.5} aria-hidden="true" />
                    Add screenshots
                    <input type="file" accept="image/*" multiple className="sr-only" data-pz-id="research.ux.shots" disabled={shots.length >= MAX_SHOTS}
                      onChange={(e) => { addShots(e.target.files); e.target.value = '' }} />
                  </label>
                  {shots.map((x, i) => (
                    <span key={`${x.name}-${i}`} className="inline-flex items-center gap-1"><Chip>{x.name}</Chip>
                      <Button pzId="research.ux.shot.remove" data-pz-entity-id={String(i)} variant="tertiary" size="icon" icon={X} aria-label={`Remove ${x.name}`} title="Remove" onClick={() => setShots((cur) => cur.filter((_, k) => k !== i))} />
                    </span>
                  ))}
                </div>
                <p className="text-caption font-normal text-ink-soft">Up to {MAX_SHOTS}, shrunk and sent only to {vision} on this computer when you draft findings. They are not stored with the project and are gone when you leave this page.</p>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <p className="text-caption font-normal text-ink-soft">To include screenshots, choose a model for screenshots in Settings.</p>
                <Button pzId="research.ux.settings" variant="tertiary" size="sm" icon={Settings2} to="/settings#settings-model">Open Settings</Button>
              </div>
            )}
          </Card>
          {adding === 'heuristics' && form('heuristics', { label: 'Add the finding' })}
          <Entries title="Findings" drafts={drafts} list={list} onAcceptAll={() => save((it) => drafts.reduce((acc, e) => acceptEntry(acc, 'heuristics', e.id), it))} render={(e) => card('heuristics', e)}
            empty={<EmptyState icon={ScanSearch} title="No findings yet"
              action={<Button pzId="research.empty.add" data-pz-entity-id="heuristics" variant="secondary" size="sm" icon={Plus} onClick={() => setAdding('heuristics')}>Add the first finding</Button>}>Describe the interface above, then draft findings, or add one yourself. Each names the heuristic it breaks.</EmptyState>}
            note={HEURISTICS_CREDIT} adding={adding === 'heuristics'} />
        </>
      )}

      {tab === 'value' && (
        <>
          {drafts.length > 0 && (
            <Entries title="Value proposition" drafts={drafts} list={[]} render={(e) => card('valueProp', e)}
              onAcceptAll={() => save((it) => drafts.reduce((acc, e) => acceptEntry(acc, 'valueProp', e.id), it))} />
          )}
          <ValueCanvas item={item} adding={adding?.block ?? null} setAdding={(b) => setAdding(b ? { block: b } : null)}
            card={(e, extra) => card('valueProp', e, extra)} form={valueForm} />
        </>
      )}

      {tab === 'interview' && (
        <SectionLook.Provider value="panel"><div className="flex flex-col gap-4"><QuestionsAndAnswers s={s} /></div></SectionLook.Provider>
      )}

      {tab === 'plan' && (
        <>
          {adding === 'questions' && form('questions', { label: 'Add the question' })}
          <Entries title="Research questions" drafts={drafts} list={list} onAcceptAll={() => save((it) => drafts.reduce((acc, e) => acceptEntry(acc, 'questions', e.id), it))} render={(e) => card('questions', e)}
            empty={<EmptyState icon={ClipboardList} title="No research questions yet"
              action={<Button pzId="research.empty.add" data-pz-entity-id="questions" variant="secondary" size="sm" icon={Plus} onClick={() => setAdding('questions')}>Add a research question</Button>}>Draft them from the open hypotheses, or add what you need to learn and the hypotheses it helps check.</EmptyState>}
            note="What you need to learn, not questions to read out. The method is yours if you set one; otherwise it follows the type of the hypothesis it checks." adding={adding === 'questions'} />
          <PlanTable item={item} plan={openHyps} onAdd={() => setAdding('questions')}
            onDraft={canDraft && !draft.drafting ? () => draft.start(SECTION_OF.plan, {}) : null} />
        </>
      )}
    </div>
  )
}

/** Drafts to review, then the accepted entries. */
function Entries({ title, drafts, list, render, empty, note, adding, onAcceptAll }) {
  return (
    <>
      {drafts.length > 0 && (
        <section aria-labelledby="rdrafts-h" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div className="flex flex-col gap-0.5">
              <h3 id="rdrafts-h" className="text-h3 text-heading">Drafts to review ({drafts.length})</h3>
              <p className="text-caption font-normal text-ink-soft">The model drafted these. They count for nothing until you accept them; they are also in Review.</p>
            </div>
            {onAcceptAll && <Button pzId="research.accept-all" variant="primary" icon={CheckCheck} onClick={onAcceptAll}>Accept all ({drafts.length})</Button>}
          </div>
          <div className="grid gap-4 pg-md:grid-cols-2">{drafts.map(render)}</div>
        </section>
      )}
      {list.length ? (
        <section aria-labelledby="rlist-h" className="flex flex-col gap-3">
          <div className="flex flex-col gap-0.5">
            <h3 id="rlist-h" className="text-h3 text-heading">{title} ({list.length})</h3>
            <p className="max-w-[80ch] text-caption font-normal text-ink-soft">{note}</p>
          </div>
          <div className="grid gap-4 pg-md:grid-cols-2 pg-xl:grid-cols-3">{list.map(render)}</div>
        </section>
      ) : !drafts.length && !adding && empty}
    </>
  )
}

/**
 * The pain point map: per stage, its accepted pain points worst first, with the severity you set here.
 * `onJourneys(open)` starts `open` ('stage', or a pain point at a stage): on the journey map, or
 * here when `inline` (the project's path has no journey map).
 */
function PainMap({ item, personaId, save, onJourneys, inline = false, addingStage = false, pending = 0, onDraft = null, onReview = null }) {
  const m = painMap(item, personaId)
  if (!m.columns.length) {
    if (addingStage) return null
    // Drafted stages count once accepted: the way there, not a second draft.
    if (pending > 0 && onReview) {
      return (
        <EmptyState icon={Flame} title="Drafts to review"
          action={<Button pzId="research.pains.review" variant="primary" icon={ArrowRight} onClick={onReview}>Review the drafts</Button>}>
          {`.0 drafted ${pending} ${pending === 1 ? 'part' : 'parts'} of this persona's journey. Accept the ones that fit on the journey map; their pain points then show here.`}
        </EmptyState>
      )
    }
    return (
      <EmptyState icon={Flame} title="No stages yet"
        action={(
          <div className="flex flex-wrap gap-2">
            {onDraft && <Button pzId="research.pains.draft" variant="agent" icon={PointIcon} onClick={onDraft}>Draft the journey</Button>}
            <Button pzId="research.pains.add-stage" variant="secondary" icon={Plus} onClick={() => onJourneys('stage')}>Add the first stage</Button>
          </div>
        )}>
        {inline
          ? 'Pain points sit at the stages of the persona’s journey. Add the first stage: where does their journey start?'
          : 'Draw the journey first: pain points are the cells of its Pain points lane.'}
      </EmptyState>
    )
  }
  const sevLabel = (v) => SEVERITIES.find((o) => o.value === v)?.label
  return (
    <>
      <Card as="section" radius="md" aria-label="Pain points so far" data-pz-id="research.pains.summary" className="flex flex-col gap-4 px-6 py-5">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 className="text-h3 text-heading">Pain points so far</h3>
          <p className="text-caption font-normal text-ink-soft">Counted by PointZero from the accepted pain points. Severity is yours to set; one not rated is never guessed.</p>
        </div>
        <dl className="grid grid-cols-3 gap-3 text-center pg-sm:grid-cols-6">
          {[['All', m.total], ...SEVERITIES.slice().reverse().map((o) => [o.label, m.counts[o.value]]), ['Not rated', m.unrated]].map(([k, v]) => (
            <div key={k} className="flex flex-col gap-1 rounded-sm border border-line px-3 py-2 bg-page"><dt className="text-caption font-normal text-ink-soft">{k}</dt><dd className="font-data text-h3 text-heading">{v}</dd></div>
          ))}
        </dl>
        {m.hottest || m.total ? (
          <p className="text-body text-ink">{m.hottest ? `Worst stage: ${m.hottest.stage} (${sevLabel(m.hottest.worst)}).` : 'Rate the pain points to see the worst stage.'}</p>
        ) : (
          // Never a dead end (user, 2026-12-09): the step that adds the first one.
          inline ? (
            <EmptyState icon={Flame} title="No accepted pain points yet"
              action={m.columns[0] && (
                <Button pzId="research.pains.add-first" data-pz-entity-id={m.columns[0].stageId} variant="secondary" size="sm" icon={Plus}
                  onClick={() => onJourneys({ stageId: m.columns[0].stageId, lane: 'pain' })}>Add a pain point at {m.columns[0].stage}</Button>
              )}>
              Add one at a stage of the journey: where does it hurt first?
            </EmptyState>
          ) : (
            <EmptyState icon={Flame} title="No accepted pain points yet"
              action={<Button pzId="research.pains.to-journey" variant="secondary" size="sm" iconRight={ArrowRight} onClick={() => onJourneys()}>Go to the journey map</Button>}>
              Add them in the Pain points lane of the journey map.
            </EmptyState>
          )
        )}
      </Card>
      <div className="grid gap-4 pg-md:grid-cols-2 pg-xl:grid-cols-4" data-pz-id="research.pains">
        {m.columns.map((c) => (
          <Card as="section" key={c.stageId} radius="md" aria-labelledby={`pain-${c.stageId}`} className="flex flex-col gap-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h3 id={`pain-${c.stageId}`} className="flex-1 text-body font-semibold text-ink">{c.stage}</h3>
              <Chip>{c.worst ? `Worst: ${sevLabel(c.worst)}` : c.pains.length ? 'Not rated' : 'None'}</Chip>
            </div>
            {/* Each pain point is a square sticky note in the Pain points lane's colour (user, 2026-12-06). */}
            {c.pains.length ? c.pains.map((p) => (
              <div key={p.id} className="flex aspect-square w-full max-w-[280px] flex-col gap-3 rounded-xs bg-note-coral-light p-4 text-ink shadow-card outline outline-1 outline-transparent transition-[box-shadow,translate,outline-color] duration-200 ease-out-soft hover:-translate-y-0.5 hover:shadow-lift hover:outline-ink-muted motion-reduce:transform-none">
                <p className="flex-1 text-body text-ink">{p.text}</p>
                <SelectField pzId="research.pain.severity" data-pz-entity-id={p.id} label="Severity" value={p.severity ?? ''}
                  onChange={(e) => save((it) => updateEntry(it, 'journeys', p.id, { severity: e.target.value }))}
                  options={[{ value: '', label: 'Not rated' }, ...SEVERITIES]} />
              </div>
            )) : (
              <EmptyState icon={Flame} title="None at this stage"
                action={<Button pzId="research.pains.add" data-pz-entity-id={c.stageId} variant="tertiary" size="sm" icon={Plus}
                  aria-label={`Add a pain point at ${c.stage}`} onClick={() => onJourneys({ stageId: c.stageId, lane: 'pain' })}>Add a pain point</Button>}>
                What goes wrong for the persona here?
              </EmptyState>
            )}
            {inline && c.pains.length > 0 && (
              <span>
                <Button pzId="research.pains.add" data-pz-entity-id={c.stageId} variant="tertiary" size="sm" icon={Plus}
                  aria-label={`Add a pain point at ${c.stage}`} onClick={() => onJourneys({ stageId: c.stageId, lane: 'pain' })}>Add a pain point</Button>
              </span>
            )}
          </Card>
        ))}
      </div>
    </>
  )
}

/**
 * The plan computed by code from the accepted questions, with the hypotheses nothing checks yet.
 * `onAdd()` starts a question; `onDraft()` drafts them from the open hypotheses (null while it cannot).
 */
function PlanTable({ item, plan, onAdd, onDraft = null }) {
  return (
    <section aria-labelledby="plan-h" data-pz-id="research.plan" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 id="plan-h" className="text-h3 text-heading">The plan</h3>
          <p className="max-w-[80ch] text-caption font-normal text-ink-soft">{COVER_NOTE} Methods, samples, effort and weeks come from PointZero&apos;s table of methods: guidance to adjust, not measurements.</p>
        </div>
        <Button pzId="research.plan.md" variant="secondary" size="sm" icon={FileDown} disabled={!plan.rows.length}
          onClick={() => saveBlob(new Blob([planMarkdown(item)], { type: 'text/markdown' }), `${fileName(item)}-research-plan.md`)}>Markdown</Button>
        {plan.rows.length ? <CopyButton pzId="research.plan.copy" label="Copy the plan" text={planMarkdown(item)} /> : null}
      </div>
      {plan.rows.length ? (
        <>
          <p className="text-body text-ink">{plan.questions} {plan.questions === 1 ? 'question' : 'questions'}, about {plan.totalWeeks} {plan.totalWeeks === 1 ? 'week' : 'weeks'} and {plan.totalEffort} days of effort.</p>
          <Card radius="md" className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-body text-ink">
              {/* Dark header row with white text (user, 2026-12-06). */}
              <thead className="bg-heading text-caption text-page">
                <tr>{['Method', 'Who to ask', 'Weeks', 'Effort', 'Sample', 'Recruitment', 'Questions'].map((h) => <th key={h} scope="col" className="px-3 py-2 font-semibold">{h}</th>)}</tr>
              </thead>
              <tbody>
                {plan.rows.map((r) => (
                  <tr key={r.method} className="align-top [&>td]:border-b [&>td]:border-line [&>td]:px-3 [&>td]:py-2">
                    <th scope="row" className="border-b border-line px-3 py-2 font-medium">{r.label}</th>
                    {/* Who these questions are for (user, 2026-12-06). */}
                    <td className="min-w-[12rem] text-caption font-normal">{r.who}</td>
                    <td className="font-data">{r.startWeek}–{r.endWeek}</td>
                    <td className="font-data">{r.effortDays} d</td>
                    <td>{r.sample}<span className="block text-caption font-normal">{r.sampleFrom === 'you' ? 'Yours' : 'Guidance'}</span></td>
                    <td className="text-caption font-normal">{r.recruitment}</td>
                    <td><ul className="flex list-disc flex-col gap-1 pl-4">{r.questions.map((q) => <li key={q.id}>{q.text}</li>)}</ul></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      ) : (
        <EmptyState icon={ClipboardList} title="No plan yet"
          action={<Button pzId="research.plan.add-question" variant="secondary" size="sm" icon={Plus} onClick={onAdd}>Add the first question</Button>}>
          Accept research questions to build the plan. PointZero works out the methods, samples and weeks from them.
        </EmptyState>
      )}
      {plan.uncovered.length > 0 && (
        // The shared panel: title and count on the header, a grey tray, a white card (user, 2026-12-07).
        <TrayPanel id="plan-uncovered" as="h3" icon={Target} data-pz-id="research.plan.uncovered" title="Open hypotheses no question checks yet" count={plan.uncovered.length}
          actions={<>
            {onDraft && <Button pzId="research.plan.uncovered.draft" variant="agent" size="sm" icon={PointIcon} onClick={onDraft}>Draft questions for these</Button>}
            <CopyButton pzId="research.plan.uncovered.copy" label="Copy the open hypotheses" text={plan.uncovered.map((h) => `- ${maskClient(h.statement, item)}`).join('\n')} />
          </>}>
          <TrayCard>
            <ul className="flex max-w-[110ch] list-disc flex-col gap-2 pl-5 text-body text-ink">{plan.uncovered.map((h) => <li key={h.id}>{h.statement}</li>)}</ul>
          </TrayCard>
        </TrayPanel>
      )}
    </section>
  )
}
