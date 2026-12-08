// src/pointzero/views/client/GroupResearch.jsx — the actions beside each group
// title in the Information registry list (user, 2026-12-06: "Show me" and "Generate
// a research prompt"). Show me opens the phase. The research prompt is built on
// this computer and only copied to your clipboard.
import { useState } from 'react'
import { ArrowRight, Copy } from 'lucide-react'
import { PointIcon } from '../../design/components/Logo.jsx'
import Button from '../../design/components/Button.jsx'
import { researchPrompt } from '../../core/researchPrompt.js'
import { showToast } from '../../ui/toastStore.js'

function GroupHeading({ id, title, children }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <h3 id={id} className="text-h3 text-title">{title}</h3>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}

export default function GroupResearch({ item, title, items, onShow, headingId }) {
  const [open, setOpen] = useState(false)
  const prompt = open ? researchPrompt(item, { title, items }) : ''
  const copy = async () => {
    try { await navigator.clipboard.writeText(prompt); showToast({ severity: 'success', title: 'Research prompt copied', durationMs: 3000 }) }
    catch { showToast({ severity: 'error', title: 'Not copied', body: 'Select the text and copy it yourself.', durationMs: 4000 }) }
  }

  return (
    <div className="flex flex-col gap-3">
      <GroupHeading id={headingId} title={title}>
        <Button pzId="client.assumptions.show" variant="tertiary" size="sm" iconRight={ArrowRight} onClick={onShow}>Show me</Button>
        <Button pzId="client.assumptions.prompt" variant="agent" size="sm" icon={PointIcon} aria-expanded={open} onClick={() => setOpen((v) => !v)}>Generate a research prompt</Button>
      </GroupHeading>

      {open && (
        <div className="flex flex-col gap-3 rounded-xs bg-page p-4 shadow-card">
          <p className="text-body text-ink">Paste this into any research assistant. It asks for the data that would confirm or rule out each item, where to find it, and a source for every figure.</p>
          <textarea data-pz-id="client.assumptions.prompt.text" readOnly value={prompt} aria-label="Research prompt" rows={12}
            className="w-full resize-y rounded-xs border border-line-field bg-canvas p-3 font-data text-caption text-ink" />
          <div className="flex flex-wrap gap-2">
            <Button pzId="client.assumptions.prompt.copy" variant="primary" size="sm" icon={Copy} onClick={copy}>Copy prompt</Button>
          </div>
        </div>
      )}
    </div>
  )
}
