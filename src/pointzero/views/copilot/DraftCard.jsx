// src/pointzero/views/copilot/DraftCard.jsx — one proposed action (PRD §9.5:
// Suggest, Preview, Apply). Nothing happens until Apply; text drafts can be
// edited first; every reversible apply can be undone. Copilot's purple marks
// it as a draft, distinct from confirmed content.

import { useState } from 'react'
import { Check, X, Undo2, Pencil, AlertTriangle, Sparkles } from 'lucide-react'
import Button from '../../design/components/Button.jsx'

const RISK = { low: 'Low risk', medium: 'Medium risk', high: 'High risk' }
const GATE = {
  'start-run': 'Starts a long model run.',
  'send-queries-off-machine': 'Sends search queries off this computer.',
  'generate-report': 'Makes a report file.',
}

export default function DraftCard({ plan, status, message, onApply, onDiscard, onUndo }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(plan.preview?.after ?? '')
  const p = plan.preview ?? {}
  const done = status && status !== 'proposed'
  return (
    <div className="flex flex-col gap-2 rounded-md border border-copilot border-l-4 bg-page p-3" data-pz-entity="copilot-draft" data-pz-entity-id={plan.action}>
      <p className="flex items-center gap-1.5 text-caption text-copilot-dark">
        <Sparkles size={14} strokeWidth={1.5} aria-hidden="true" />
        Copilot draft: {plan.label}<span className="font-normal"> · {RISK[plan.risk]}{plan.reversible ? ' · can be undone' : ' · cannot be undone'}</span>
      </p>
      {p.kind === 'text' && (
        <>
          <p className="text-caption text-ink">{p.label}{p.overwrites ? ' (replaces the current text)' : ''}</p>
          {editing ? (
            <textarea
              data-pz-id="copilot.draft.edit-text"
              aria-label={`Edit the draft ${p.label}`}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              rows={Math.min(14, Math.max(3, value.split('\n').length + 1))}
              className="w-full rounded-md border border-ink-muted bg-page px-2 py-1 text-body text-ink"
            />
          ) : (
            <p className="max-h-60 overflow-auto whitespace-pre-wrap rounded-sm bg-copilot-tint p-2 text-body text-ink">{value}</p>
          )}
          {p.overwrites && !editing && <details><summary data-pz-id="copilot.draft.before" className="cursor-pointer text-caption text-primary">Current text</summary><p className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap text-caption font-normal text-ink">{p.before}</p></details>}
        </>
      )}
      {p.kind === 'evidence' && (
        <div className="rounded-sm bg-copilot-tint p-2 text-body text-ink">
          <p><span className="font-medium">{p.pillar}: </span>{p.claim}</p>
          {p.howToCheck && <p className="text-caption font-normal">How to check: {p.howToCheck}</p>}
        </div>
      )}
      {p.text && <p className="text-caption font-normal text-ink">{p.text}</p>}
      {plan.gates?.filter((g) => GATE[g]).map((g) => (
        <p key={g} className="flex items-center gap-1.5 text-caption font-normal text-ink"><AlertTriangle size={12} strokeWidth={1.5} className="text-park-accent" aria-hidden="true" />{GATE[g]}</p>
      ))}
      {message && <p className="text-caption font-normal text-ink" role="status">{message}</p>}
      {!done && (
        <div className="flex flex-wrap gap-2">
          <Button pzId="copilot.draft.apply" data-pz-entity-id={plan.action} variant="primary" size="sm" icon={Check} onClick={() => onApply(p.kind === 'text' ? { ...plan, args: { ...plan.args, value }, edited: value !== (plan.preview?.after ?? '') } : plan)}>
            {plan.gates?.includes('start-run') ? 'Start' : plan.gates?.includes('send-queries-off-machine') ? 'Send queries' : 'Apply'}
          </Button>
          {p.kind === 'text' && <Button pzId="copilot.draft.edit" variant="tertiary" size="sm" icon={Pencil} onClick={() => setEditing((v) => !v)}>{editing ? 'Done' : 'Edit'}</Button>}
          <Button pzId="copilot.draft.discard" variant="tertiary" size="sm" icon={X} onClick={onDiscard}>Discard</Button>
        </div>
      )}
      {status === 'applied' && plan.reversible && onUndo && <Button pzId="copilot.draft.undo" variant="tertiary" size="sm" icon={Undo2} onClick={onUndo} className="self-start">Undo</Button>}
      {status && status !== 'proposed' && <p className="text-caption text-ink">{{ applied: 'Applied.', discarded: 'Discarded.', undone: 'Undone.', failed: 'Not applied.' }[status]}</p>}
    </div>
  )
}
