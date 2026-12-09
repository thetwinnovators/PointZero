// src/pointzero/views/proposal/ProposalCard.jsx — the Client proposal
// container on Build, to the right of Readiness (user, 2026-12-07). It says
// where the proposal stands and opens the modal.

import { useEffect, useMemo, useRef, useState } from 'react'
import { FileSignature, Download } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Card } from '../../design/components/Misc.jsx'
import { Section } from '../sprint/parts.jsx'
import { proposalStateText } from '../../core/proposal.js'
import ProposalModal from './ProposalModal.jsx'
import { downloadProposalPdf } from './proposalPrint.js'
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

export default function ProposalCard({ s }) {
  const { item } = s
  const [open, setOpen] = useState(false)
  const p = item.proposal ?? null
  async function download() {
    try { const r = await downloadProposalPdf(p); showToast({ severity: 'success', title: 'PDF saved', body: r.name }) } catch (e) {
      showToast({ severity: 'error', title: 'The PDF could not be made', body: `${e?.message ?? e}. It is printed by the PointZero server; check that it is running.`,
        actions: [{ label: 'Try again', onClick: (id) => { dismissToast(id); download() } }] })
    }
  }
  return (
    <Section id="build-proposal" title="Client proposal" icon={FileSignature}>
      <div className="flex h-full flex-col gap-3">
        {/* The words sit to the right of the cover (user, 2026-12-08). */}
        <div className="flex items-start gap-4">
          {p?.slides?.cover && <div className="w-1/2 shrink-0"><CoverThumb p={p} /></div>}
          <p className="min-w-0 text-body text-ink">A client-ready proposal deck from this project. You review and approve it before any PDF is made; nothing is sent.</p>
        </div>
        <p className="text-caption text-ink-soft" data-pz-id="build.proposal.state">{proposalStateText(p)}</p>
        <div className="mt-auto flex flex-wrap gap-2">
          <Button pzId="build.proposal.open" variant="agent" icon={FileSignature} onClick={() => setOpen(true)}>
            {p ? 'Open client proposal' : 'Build client proposal PDF'}
          </Button>
          {p?.status === 'approved' && <Button pzId="build.proposal.download" variant="secondary" icon={Download} onClick={download}>PDF</Button>}
        </div>
      </div>
      {open && (
        <ProposalModal open item={item} proposal={p} onClose={() => setOpen(false)}
          onSave={(next) => s.editField('proposal', next)} />
      )}
    </Section>
  )
}
