// src/pointzero/views/proposal/ProposalCard.jsx — the Client proposal
// container on Build's Export tab, to the right of Export (user, 2026-12-10). It says
// where the proposal stands, which slides you have edited, and opens the modal.

import { useEffect, useMemo, useRef, useState } from 'react'
import { FileSignature, Download, Presentation, CheckCircle2, Circle } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Card } from '../../design/components/Misc.jsx'
import { Section } from '../sprint/parts.jsx'
import { proposalStateText, slidesEdited } from '../../core/proposal.js'
import ProposalModal from './ProposalModal.jsx'
import { downloadProposalPdf, downloadProposalPptx } from './proposalPrint.js'
import { showToast, dismissToast } from '../../ui/toastStore.js'
import { Slide } from './Slides.jsx'
import { EditContext } from './editContext.js'
import { proposalCss } from './proposalStyle.js'

/** A small picture of the cover (user, 2026-12-07), as wide as its box. */
function CoverThumb({ p }) {
  const box = useRef(null)
  const [w, setW] = useState(0)
  const css = useMemo(() => proposalCss({ accent: p.company?.accent }), [p.company?.accent])
  useEffect(() => {
    const el = box.current
    if (!el) return undefined
    const set = () => setW(el.clientWidth)
    set()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <Card ref={box} radius="none" className="aspect-video w-full overflow-hidden border border-line" aria-hidden="true">
      <style>{css}</style>
      {w > 0 && (
        <div className="pzp" style={{ width: 1280, transform: `scale(${w / 1280})`, transformOrigin: 'top left' }}>
          <EditContext.Provider value={null}><Slide p={p} id="cover" n={1} of={1} /></EditContext.Provider>
        </div>
      )}
    </Card>
  )
}

/**
 * The slides in the deck, in order (user, 2026-12-10): a check for each one you
 * have edited, an outline circle for each still as drafted.
 */
function SlideList({ p }) {
  const rows = slidesEdited(p)
  if (!rows.length) return null
  const n = rows.filter((r) => r.edited).length
  return (
    <div className="flex flex-col gap-2 rounded-xs border border-line-field p-4">
      <p className="text-caption text-ink-soft">{n} of {rows.length} slides edited by you</p>
      <ul className="grid gap-x-4 gap-y-1.5 pg-sm:grid-cols-2">
        {rows.map((r) => (
          <li key={r.id} className="flex items-start gap-2 text-caption text-ink">
            {r.edited
              ? <CheckCircle2 size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-build" aria-hidden="true" />
              : <Circle size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-ink-muted" aria-hidden="true" />}
            <span>{r.label}<span className="sr-only">{r.edited ? ', edited by you' : ', not edited'}</span></span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function ProposalCard({ s }) {
  const { item } = s
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(null)
  const p = item.proposal ?? null
  const approved = p?.status === 'approved'
  // The same exports as the project report (user, 2026-12-10), for the approved proposal only: nothing is exported before a person approves it.
  async function exportAs(kind) {
    setBusy(kind)
    try {
      const r = kind === 'pdf' ? await downloadProposalPdf(p) : await downloadProposalPptx(p)
      showToast({ severity: 'success', title: kind === 'pdf' ? 'PDF saved' : 'PowerPoint saved', body: r.name })
    } catch (e) {
      const why = kind === 'pdf' ? '. It is printed by the PointZero server; check that it is running.' : '.'
      showToast({ severity: 'error', title: kind === 'pdf' ? 'The PDF could not be made' : 'The PowerPoint could not be made', body: `${e?.message ?? e}${why}`,
        actions: [{ label: 'Try again', onClick: (id) => { dismissToast(id); exportAs(kind) } }] })
    } finally { setBusy(null) }
  }
  return (
    <Section id="build-proposal" title="Client proposal" icon={FileSignature}>
      <div className="flex h-full flex-col gap-3">
        {/* The buttons sit at the top of the container, as on Export (user, 2026-12-10). */}
        <div className="flex flex-wrap gap-2">
          <Button pzId="build.proposal.download" variant="secondary" size="sm" icon={Download} loading={busy === 'pdf'} aria-label="Proposal PDF" disabled={!approved || !!busy} onClick={() => exportAs('pdf')}>PDF</Button>
          <Button pzId="build.proposal.pptx" variant="secondary" size="sm" icon={Presentation} loading={busy === 'pptx'} aria-label="Proposal PowerPoint" disabled={!approved || !!busy} onClick={() => exportAs('pptx')}>PowerPoint</Button>
          <Button pzId="build.proposal.open" variant="secondary" size="sm" icon={FileSignature} onClick={() => setOpen(true)}>Open proposal editor</Button>
        </div>
        {!approved && <p className="text-caption text-ink-soft">{p ? 'Approve the proposal in the editor to export it.' : 'Open the editor to draft the proposal from this project.'}</p>}
        {/* The words sit under the cover (user, 2026-12-10; was to its right since 2026-12-08). */}
        {p?.slides?.cover && <div className="w-1/2"><CoverThumb p={p} /></div>}
        <p className="text-body text-ink">A client-ready proposal deck from this project. You review and approve it before any PDF or PowerPoint is made; nothing is sent.</p>
        <p className="text-caption text-ink-soft" data-pz-id="build.proposal.state">{proposalStateText(p)}</p>
        <SlideList p={p} />
      </div>
      {open && (
        <ProposalModal open item={item} proposal={p} onClose={() => setOpen(false)}
          onSave={(next) => s.editField('proposal', next)} />
      )}
    </Section>
  )
}
