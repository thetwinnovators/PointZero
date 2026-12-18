// src/pointzero/views/proposal/ProposalModal.jsx — Build client proposal PDF
// (user, 2026-12-07; mockup docs/pointzero/proposal/mockup.html). Three
// states:
//  - Generating: the whole deck is drafted from the project, then .0
//    rewrites the written slides one by one on the local model. Stop keeps
//    what is done; with no model the deck stays as drafted from the project.
//  - Review: click any text to edit it; forms under the slide for phases,
//    pricing, team and the rest; the Review panel lists what must be cleared.
//    Approve and export PDF stays off until it is.
//  - Approved: locked, with who approved which version when, and the PDF.
//    Edit again starts a new version.
// Nothing is emailed or shared; the PDF is saved to your computer.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { X, Eye, EyeOff, ArrowUp, ArrowDown, RotateCcw, Undo2, Redo2, Lock, Download, Pencil, History, Square, CheckCircle2, AlertTriangle, CircleHelp, Circle } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { TextField } from '../../design/components/Field.jsx'
import { PointIcon } from '../../design/components/Logo.jsx'
import { Slide } from './Slides.jsx'
import { EditContext } from './editContext.js'
import { fileKnowledgeList } from '../../core/fileKnowledge.js'
import ProposalDetails from './ProposalDetails.jsx'
import { proposalCss } from './proposalStyle.js'
import { downloadProposalPdf } from './proposalPrint.js'
import {
  SLIDES, WRITTEN, slideLabel, draftProposal, update, updateDeliverables, setHidden, move, confirmItem, snapshot, restore,
  approve, editAgain, reviewItems, approvalGate, projectFacts, knownNumbers, slidePrompt, readSlideAnswer, applySlideAnswer, visibleSlides, markEdited,
} from '../../core/proposal.js'
import { maskItem } from '../../core/clientDiscovery.js'
import { getProposalSettings, saveProposalSettings } from '../../core/api.js'
import { streamChat } from '../../lib/llm/ollama.js'
import { OWNER } from '../../core/team.js'
import { useTeam } from '../team/presence.js'
import { showToast } from '../../ui/toastStore.js'

/** A slide, scaled to the width it has. */
function Scaled({ children, label }) {
  const box = useRef(null)
  const [k, setK] = useState(0.5)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return undefined
    const fitIt = () => setK(Math.min(1, el.clientWidth / 1280))
    fitIt()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fitIt) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [])
  return (
    <div ref={box} className="w-full overflow-hidden rounded-md border border-heading bg-page shadow-raised" style={{ height: 720 * k }} aria-label={label}>
      <div style={{ width: 1280, transform: `scale(${k})`, transformOrigin: 'top left' }}>{children}</div>
    </div>
  )
}

/** Ask .0 for one slide. Resolves to the model's text ('' when it could not answer). */
async function askSlide(id, p, facts, signal, instruction = '') {
  const pr = slidePrompt(id, p, facts)
  let text = ''
  const user = instruction ? `${pr.user}\nInstruction from the person: ${instruction}` : pr.user
  for await (const chunk of streamChat([{ role: 'system', content: pr.system }, { role: 'user', content: user }], { signal, meta: {} })) {
    if (signal.aborted) break
    text += chunk
  }
  return text
}

/** Width of a slide thumbnail in the list on the left, in px. */
const THUMB_W = 164

/** Open review cards, by group (user, 2026-12-07: "make this easy to see"): blockers red, items to confirm teal, checks grey. */
const TONE = {
  blockers: 'border-drop-tint bg-drop-tint',
  confirm: 'border-primary-soft bg-primary-tint',
  quality: 'border-line bg-subtle',
}
const DOT = { blockers: 'text-drop-accent', confirm: 'text-primary', quality: 'text-ink-soft' }

const ICON = { blockers: AlertTriangle, confirm: CircleHelp, quality: CheckCircle2 }

// Approve is in the modal's footer (user, 2026-12-10).
function ReviewPanel({ p, onGo, onConfirm, exportError, onRetry }) {
  const r = useMemo(() => reviewItems(p), [p])
  const group = (key, title, items, empty) => {
    const Icon = ICON[key]
    return (
      <section className="flex flex-col gap-1.5" aria-label={title}>
        <h3 className="flex items-center gap-2 text-caption font-semibold text-heading"><Icon size={14} strokeWidth={1.5} aria-hidden="true" />{title}<span className="text-caption font-normal text-ink-soft">{items.length ? `${items.filter((x) => !x.done).length} open` : empty}</span></h3>
        {items.map((it) => (
          // One layout for every card (user, 2026-12-10: "uniformed in layout and reduce the
          // curve radius"): the text, then Go to on the left and Confirm on the right.
          <div key={it.id} className={`flex flex-col gap-2 rounded-xs border px-3 py-2.5 text-caption leading-snug text-ink ${it.done ? 'border-line bg-build-tint' : TONE[key]}`}>
            <span className="flex gap-2">{it.done ? <CheckCircle2 size={14} strokeWidth={1.5} className="mt-1 flex-shrink-0 text-build" aria-hidden="true" /> : <Circle size={14} strokeWidth={2} className={`mt-1 flex-shrink-0 ${DOT[key]}`} aria-hidden="true" />}<span>{it.text}</span></span>
            {(it.slide || (key === 'confirm' && p.status === 'draft')) && (
              <span className="flex items-center gap-2 pl-[22px]">
                {it.slide && <Button pzId="proposal.review.go" variant="tertiary" size="sm" className="h-auto! min-h-8 min-w-0 justify-start! whitespace-normal! px-0! text-left hover:bg-transparent! hover:underline" onClick={() => onGo(it.slide)}>Go to {slideLabel(it.slide)}</Button>}
                {key === 'confirm' && p.status === 'draft' && <Button pzId="proposal.review.confirm" variant={it.done ? 'tertiary' : 'secondary'} size="sm" className="ml-auto shrink-0" onClick={() => onConfirm(it.id, !it.done)}>{it.done ? 'Undo confirm' : 'Confirm'}</Button>}
              </span>
            )}
          </div>
        ))}
      </section>
    )
  }
  return (
    <aside className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto overflow-x-hidden border-line p-4 pg-lg:border-l" aria-label="Review">
      <h2 className="text-body font-semibold text-heading">Review</h2>
      {p.status === 'approved' ? (
        <p className="flex items-start gap-2 text-body text-ink"><Lock size={16} strokeWidth={1.5} className="mt-1 flex-shrink-0" aria-hidden="true" />Approved by {p.approval.by} on {new Date(p.approval.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}. Version {p.approval.version}. Read-only.</p>
      ) : (
        <>
          {group('blockers', 'Blockers', r.blockers, 'none')}
          {group('confirm', 'Please confirm', r.confirm, 'nothing')}
          {group('quality', 'Quality checks', r.quality, 'all clear')}
          <p className="text-caption text-ink-soft">Spelling is not checked here; read the deck through before you approve.</p>
        </>
      )}
      {exportError && (
        <div role="alert" className="flex flex-col gap-2 rounded-xs border border-drop-accent bg-drop-tint px-3 py-2 text-caption text-ink">
          <span>The PDF could not be made: {exportError}. The proposal is approved and saved; the PDF is printed by the PointZero server, so check that it is running.</span>
          <Button pzId="proposal.export.retry" variant="secondary" size="sm" onClick={onRetry} className="self-start">Try again</Button>
        </div>
      )}
    </aside>
  )
}

/**
 * `item` is the project, `proposal` its saved proposal (or null), `onSave`
 * stores a changed proposal with the project.
 */
export default function ProposalModal({ open, onClose, item, proposal, onSave }) {
  const [p, setP] = useState(proposal)
  const [current, setCurrent] = useState('cover')
  const [progress, setProgress] = useState(null)
  const [asking, setAsking] = useState(false)
  const [instruction, setInstruction] = useState('')
  const [busySlide, setBusySlide] = useState(null)
  const [approving, setApproving] = useState(false)
  const [exportError, setExportError] = useState(null)
  const [showVersions, setShowVersions] = useState(false)
  const [saved, setSaved] = useState(true)
  const [hist, setHist] = useState({ u: 0, r: 0 })
  const [team] = useTeam(item?.id)
  const abort = useRef(null)
  const undo = useRef([])
  const redo = useRef([])
  const latest = useRef(proposal)
  const savedTimer = useRef(null)

  const persist = (next) => {
    latest.current = next
    setP(next)
    onSave(next)
    setSaved(false)
    clearTimeout(savedTimer.current)
    savedTimer.current = setTimeout(() => setSaved(true), 900)
  }
  /** A change you make: undoable. */
  const change = (next) => {
    if (!next || next === latest.current) return
    undo.current = [...undo.current.slice(-49), latest.current]
    redo.current = []
    setHist({ u: undo.current.length, r: 0 })
    persist(next)
  }

  async function generate(base, only = null, extra = '') {
    const ctrl = new AbortController()
    abort.current = ctrl
    let next = base
    persist(next)
    const ids = only ? [only] : WRITTEN
    // What the project's files say is part of the facts, so their figures may be used (user, 2026-12-07).
    const files = fileKnowledgeList(item.id)
    const facts = { ...projectFacts(maskItem(item)), ...(files.length ? { files } : {}) }
    const known = knownNumbers({ ...projectFacts(item), files }, JSON.stringify({ phases: next.phases, options: next.options, start: next.start, date: next.date, payment: next.payment, dayRate: next.dayRate }))
    let failed = 0
    if (only) setBusySlide(only)
    for (const [i, id] of ids.entries()) {
      if (ctrl.signal.aborted) break
      if (!only) setProgress({ n: i + 1, of: ids.length, label: slideLabel(id) })
      let text = ''
      try { text = await askSlide(id, next, facts, ctrl.signal, extra) } catch { if (!ctrl.signal.aborted) failed++ }
      const ans = readSlideAnswer(text, known)
      if (ans) { next = applySlideAnswer(latest.current, id, ans); persist(next) } else if (text) failed++
      // No model at all: stop asking, the deck stays as drafted from the project.
      if (i === 0 && !text && !ctrl.signal.aborted) { failed = ids.length; break }
    }
    if (!only) {
      next = snapshot({ ...latest.current, generated: latest.current.slides }, 'Generated')
      persist(next)
      setProgress(null)
      if (failed === ids.length) showToast({ severity: 'info', title: 'Written from the project alone', body: '.0 could not be reached, so every slide is drafted from the project without the model. You can regenerate slides once it is running.', durationMs: 9000 })
    } else {
      setBusySlide(null)
      if (failed) showToast({ severity: 'warning', title: 'The slide was not rewritten', body: '.0 did not send back a usable slide; the slide is as it was.' })
    }
    abort.current = null
  }

  // Open: generate a first deck, or bring a draft's company details up to date
  // with Settings so it always carries your current branding.
  useEffect(() => {
    if (!open) return undefined
    let live = true
    ;(async () => {
      const settings = await getProposalSettings().catch(() => ({ company: {}, rates: {} }))
      if (!live) return
      if (!proposal) { await generate(draftProposal(item, { settings, team, who: OWNER.name })); return }
      if (proposal.status === 'draft' && settings.company) {
        const c = settings.company
        const company = { name: c.name ?? '', website: c.website ?? '', positioning: c.positioning ?? '', contact: c.contact ?? '', accent: c.accent ?? '', logo: c.logo ?? '' }
        if (JSON.stringify(company) !== JSON.stringify(proposal.company)) persist({ ...proposal, company })
      }
    })()
    return () => { live = false; abort.current?.abort() }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  // A change in a slide's details is recorded against that slide, so the Client proposal card can say it was edited.
  const set = (field, value) => change(markEdited(field === 'deliverables' ? updateDeliverables(latest.current, value) : update(latest.current, field, value), current))
  const onEdit = (path, value) => {
    const [top, id, key] = path.split('.')
    if (top === 'slides') change(update(latest.current, `slides.${id}`, { [key]: value }))
    else if (top === 'options') {
      // A price or day count typed on the Investment slide. "£12,500" reads as 12500; empty clears it.
      const num = String(value).replace(/[^0-9.]/g, '')
      const v = num === '' ? null : Number(num)
      if (v != null && !Number.isFinite(v)) return
      change(markEdited(update(latest.current, 'options', latest.current.options.map((o) => (o.id === id ? { ...o, [key]: v } : o))), 'investment'))
    }
    else change(markEdited(update(latest.current, path, value), current))
  }
  async function setRates(r) {
    change(markEdited(update(update(latest.current, 'currency', r.currency), 'dayRate', r.dayRate), 'investment'))
    try { await saveProposalSettings({ rates: r }) } catch { /* the proposal keeps them; Settings did not */ }
  }

  function requestClose() {
    if (progress || busySlide) { setAsking(true); return }
    onClose()
  }

  async function doApprove() {
    const a = approve(latest.current, OWNER.name)
    if (a === latest.current) return
    persist(a)
    setApproving(true)
    await exportPdf(a)
    setApproving(false)
  }
  async function exportPdf(which = latest.current) {
    setExportError(null)
    try {
      const r = await downloadProposalPdf(which)
      persist({ ...latest.current, exported: { at: new Date().toISOString(), name: r.name, bytes: r.bytes, version: which.version } })
      showToast({ severity: 'success', title: 'PDF saved', body: r.name })
    } catch (e) { setExportError(`${e?.message ?? e}`) }
  }

  const tokensCss = useMemo(() => proposalCss({ accent: p?.company?.accent }), [p?.company?.accent])
  if (!open) return null
  const locked = p?.status === 'approved'
  const gen = !!progress
  const shown = p ? visibleSlides(p) : []
  const slideMeta = SLIDES.find((s) => s.id === current)
  const canWrite = WRITTEN.includes(current)
  const gate = p && !locked ? approvalGate(p) : null
  // The deck's main action in the footer: Approve, or once approved Download PDF (user, 2026-12-10).
  const footer = !p ? null : locked ? (<>
    <Button pzId="proposal.edit-again" variant="secondary" size="sm" icon={Pencil} onClick={() => change(editAgain(latest.current))}>Edit again (starts version {p.version + 1})</Button>
    <Button pzId="proposal.download" variant="primary" size="sm" icon={Download} onClick={() => exportPdf()}>Download PDF</Button>
  </>) : (<>
    {!gate.ok && <p className="mr-auto text-caption text-ink">Clear {gate.reasons.join(', ')} first.</p>}
    <Button pzId="proposal.approve" variant="primary" icon={CheckCircle2} loading={approving} disabled={!gate.ok || approving} onClick={doApprove}>Approve and export PDF</Button>
  </>)

  return (
    <Dialog open pzId="proposal.dialog" width="max-w-[1500px]" height="h-full" onClose={requestClose} footer={footer}
      headerClass="relative z-10 mb-3 shadow-raised"
      title={`Client proposal${p?.client?.name ? `: ${p.client.name}` : ''}`}
      description={p ? `${p.id}, version ${p.version}. ${locked ? 'Approved' : gen ? 'Writing' : saved ? 'Draft, saved' : 'Draft, saving'}.` : 'Preparing the deck.'}
      close={(
        <div className="flex items-center gap-1">
          {p?.versions?.length > 0 && <Button pzId="proposal.versions" variant="tertiary" size="sm" icon={History} aria-expanded={showVersions} onClick={() => setShowVersions((v) => !v)}>Versions</Button>}
          <Button pzId="proposal.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={requestClose} />
        </div>
      )}>
      <style>{tokensCss}</style>
      {asking && (
        <div role="alertdialog" aria-label="Stop and close?" className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-subtle px-4 py-3 text-body text-ink">
          <span className="flex-1">.0 is still writing. Stop and close? Everything written so far is kept.</span>
          <Button pzId="proposal.close.confirm" variant="primary" size="sm" onClick={() => { abort.current?.abort(); setAsking(false); onClose() }}>Stop and close</Button>
          <Button pzId="proposal.close.cancel" variant="tertiary" size="sm" onClick={() => setAsking(false)}>Keep writing</Button>
        </div>
      )}
      {showVersions && p && (
        <section aria-label="Versions" className="flex flex-col gap-2 rounded-md border border-line bg-page p-3">
          <h3 className="text-body font-semibold text-heading">Versions kept</h3>
          {p.versions.map((v) => (
            <div key={v.at} className="flex flex-wrap items-center gap-3 text-body text-ink">
              <span className="flex-1">{v.label}, version {v.version}, {new Date(v.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</span>
              {!locked && <Button pzId="proposal.versions.restore" variant="secondary" size="sm" onClick={() => { change(restore(latest.current, v.at)); setShowVersions(false) }}>Go back to this</Button>}
            </div>
          ))}
        </section>
      )}
      {!p ? (
        <p role="status" className="text-body text-ink">Reading the project…</p>
      ) : (
        <div className="grid min-h-0 flex-1 gap-4 pg-lg:grid-cols-[200px_minmax(0,1fr)_340px]">
          {/* The slides */}
          <nav aria-label="Slides" className="flex min-h-0 flex-col gap-1 overflow-y-auto pg-lg:border-r pg-lg:border-line pg-lg:pr-3">
            {p.order.map((id) => {
              const sl = p.slides[id]
              const n = shown.indexOf(id) + 1
              return (
                <button key={id} type="button" data-pz-id="proposal.slide.select" data-pz-entity-id={id} aria-current={current === id ? 'true' : undefined}
                  onClick={() => setCurrent(id)}
                  className={`flex flex-col gap-1 rounded-md p-2 text-left ${current === id ? 'bg-primary-tint' : 'hover:bg-subtle'} ${sl.hidden ? 'opacity-60' : ''}`}>
                  {/* A small copy of the slide (user, 2026-12-07: "make these look like slide thumbnails"). */}
                  <span className={`block overflow-hidden rounded-xs border bg-page ${current === id ? 'border-primary' : 'border-line'}`} style={{ width: THUMB_W, height: THUMB_W * 720 / 1280 }} aria-hidden="true">
                    <span className="pzp block" style={{ width: 1280, transform: `scale(${THUMB_W / 1280})`, transformOrigin: 'top left' }}>
                      <EditContext.Provider value={null}><Slide p={p} id={id} n={Math.max(1, n)} of={shown.length} /></EditContext.Provider>
                    </span>
                  </span>
                  <span className={`flex items-center gap-2 text-caption ${current === id ? 'font-semibold text-heading' : 'text-ink'}`}>
                    <span className="tabular-nums text-ink-soft">{sl.hidden ? '' : n}</span>
                    <span className="flex-1">{slideLabel(id)}</span>
                    {sl.hidden && <EyeOff size={14} strokeWidth={1.5} aria-label="Hidden" />}
                    {gen && progress?.label === slideLabel(id) && <span className="text-ink-soft">Writing</span>}
                  </span>
                </button>
              )
            })}
          </nav>

          {/* The slide and its forms */}
          <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto">
            {gen && (
              <div role="status" className="flex flex-col gap-2 rounded-md border border-line bg-subtle px-4 py-3">
                <span className="text-body text-heading">Writing slide {progress.n} of {progress.of}: {progress.label}</span>
                <div className="h-2 overflow-hidden rounded-xs bg-page"><div className="pz-agent-button h-full" style={{ width: `${(progress.n / progress.of) * 100}%` }} /></div>
                <Button pzId="proposal.generate.stop" variant="secondary" size="sm" icon={Square} className="self-start" onClick={() => abort.current?.abort()}>Stop</Button>
              </div>
            )}
            {!locked && (
              <div className="flex flex-wrap items-center gap-2">
                {canWrite && (
                  <>
                    <Button pzId="proposal.slide.regenerate" variant="agent" size="sm" icon={PointIcon} loading={busySlide === current} disabled={gen || !!busySlide}
                      onClick={() => { undo.current = [...undo.current, latest.current]; setHist({ u: undo.current.length, r: 0 }); redo.current = []; generate(latest.current, current, instruction.trim()) }}>Regenerate this slide</Button>
                    <div className="w-64"><TextField pzId="proposal.slide.instruction" aria-label="Instruction for .0" placeholder="Optional: shorter, more formal…" value={instruction} onChange={(e) => setInstruction(e.target.value)} /></div>
                  </>
                )}
                <Button pzId="proposal.undo" variant="tertiary" size="sm" icon={Undo2} disabled={!hist.u} onClick={() => { const prev = undo.current.pop(); redo.current.push(latest.current); setHist({ u: undo.current.length, r: redo.current.length }); persist(prev) }}>Undo</Button>
                <Button pzId="proposal.redo" variant="tertiary" size="sm" icon={Redo2} disabled={!hist.r} onClick={() => { const nx = redo.current.pop(); undo.current.push(latest.current); setHist({ u: undo.current.length, r: redo.current.length }); persist(nx) }}>Redo</Button>
                {p.generated?.[current] && <Button pzId="proposal.slide.reset" variant="tertiary" size="sm" icon={RotateCcw} onClick={() => change(update(latest.current, `slides.${current}`, { title: p.generated[current].title, body: p.generated[current].body }))}>Reset</Button>}
                <Button pzId="proposal.slide.hide" variant="tertiary" size="sm" icon={p.slides[current].hidden ? Eye : EyeOff} onClick={() => change(setHidden(latest.current, current, !p.slides[current].hidden))}>{p.slides[current].hidden ? 'Show slide' : 'Hide slide'}</Button>
                <Button pzId="proposal.slide.up" variant="tertiary" size="icon" icon={ArrowUp} aria-label="Move slide up" title="Move slide up" onClick={() => change(move(latest.current, current, -1))} />
                <Button pzId="proposal.slide.down" variant="tertiary" size="icon" icon={ArrowDown} aria-label="Move slide down" title="Move slide down" onClick={() => change(move(latest.current, current, 1))} />
              </div>
            )}
            {locked && (
              <div className="flex flex-wrap items-center gap-2 rounded-md bg-build-tint px-4 py-3 text-body text-heading">
                <Lock size={16} strokeWidth={1.5} aria-hidden="true" />
                <span className="flex-1">Approved, version {p.approval.version}. Read-only.</span>
              </div>
            )}
            <EditContext.Provider value={{ onEdit, locked: locked || gen }}>
              <div className="pzp">
                <Scaled label={`${slideMeta?.label} preview`}><Slide p={p} id={current} n={Math.max(1, shown.indexOf(current) + 1)} of={shown.length} /></Scaled>
              </div>
            </EditContext.Provider>
            {!locked && !gen && <p className="text-caption text-ink-soft">Click any text on the slide to edit it. The forms below change the rest; a change to a price or a date reaches every slide that uses it.</p>}
            <ProposalDetails id={current} p={p} set={set} setRates={setRates} disabled={locked || gen} />
          </div>

          <ReviewPanel p={p} onGo={setCurrent} onConfirm={(id, on) => change(confirmItem(latest.current, id, on))}
            exportError={exportError} onRetry={() => exportPdf()} />
        </div>
      )}
    </Dialog>
  )
}
