// src/pointzero/views/copilot/DraftCard.jsx — one proposed action (PRD §9.5:
// Suggest, Preview, Apply). Nothing happens until Apply; text drafts can be
// edited first; every reversible apply can be undone. Copilot's purple marks
// it as a draft, distinct from confirmed content.

import { useEffect, useState } from 'react'
import { PointIcon } from '../../design/components/Logo.jsx'
import { Check, X, Undo2, Pencil, AlertTriangle, Wand2, Square, Lock, RotateCcw } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import ImageResults from './ImageResults.jsx'
import { getImageQuota } from '../../core/api.js'

const RISK = { low: 'Low risk', medium: 'Medium risk', high: 'High risk' }
const GATE = {
  'start-run': 'Starts a long model run.',
  'send-queries-off-machine': 'Sends search queries off this computer.',
  'generate-report': 'Makes a report file.',
}

/** The generate_image card's own part: the request, the final prompt, where it goes, what is left today. */
function ImagePreview({ p, editing, value, setValue, done }) {
  const [quota, setQuota] = useState(null)
  useEffect(() => { if (!done) getImageQuota().then(setQuota).catch(() => null) }, [done])
  return (
    <>
      {p.original && p.original !== value && <p className="text-caption font-normal text-ink-soft"><span className="font-medium">You asked for: </span>{p.original}</p>}
      <p className="text-caption text-ink-soft">Prompt{p.style ? ` · style: ${p.style}` : ''} · {p.aspect_ratio} · {p.count} image{p.count === 1 ? '' : 's'}</p>
      {editing ? (
        <textarea data-pz-id="copilot.image.edit-prompt" aria-label="Edit the image prompt" value={value} maxLength={1000}
          onChange={(e) => setValue(e.target.value)} rows={Math.min(8, Math.max(3, Math.ceil(value.length / 50)))}
          className="w-full rounded-none border border-line-field bg-page px-2 py-1 text-body text-ink" />
      ) : (
        <p className="whitespace-pre-wrap rounded-sm pz-ai-wash p-2 text-body text-ink">{value}</p>
      )}
      {!done && (
        <p className="flex items-start gap-1.5 text-caption font-normal text-ink-soft">
          {p.local
            ? <><Lock size={12} strokeWidth={1.5} className="mt-px flex-shrink-0" aria-hidden="true" />Made by {p.provider}; the prompt stays on this computer.</>
            : <><AlertTriangle size={12} strokeWidth={1.5} className="mt-px flex-shrink-0 text-park-accent" aria-hidden="true" />Sends this prompt, and nothing else from your project, to {p.provider}.</>}
        </p>
      )}
      {!done && quota && <p className="text-caption font-normal text-ink-soft" data-pz-id="copilot.image.remaining">{quota.remaining} of {quota.cap} images left today{quota.remaining < p.count ? `: ask for ${quota.remaining || 'none'} or try after 00:00 UTC` : ''}.</p>}
    </>
  )
}

export default function DraftCard({ plan, status, message, onApply, onDiscard, onUndo, onCancel, images, onOpenImage, initialEditing = false }) {
  const [editing, setEditing] = useState(initialEditing)
  const p = plan.preview ?? {}
  const isImage = p.kind === 'image'
  const [value, setValue] = useState((isImage ? p.prompt : plan.preview?.after) ?? '')
  const done = status && status !== 'proposed'
  const editable = p.kind === 'text' || isImage
  function applyNow() {
    if (p.kind === 'text') onApply({ ...plan, args: { ...plan.args, value }, edited: value !== (plan.preview?.after ?? '') })
    else if (isImage) onApply({ ...plan, args: { ...plan.args, prompt: value.trim() }, edited: value.trim() !== p.prompt })
    else onApply(plan)
  }
  return (
    <div className="flex flex-col gap-2 rounded-md border border-copilot bg-page p-3" data-pz-entity="copilot-draft" data-pz-entity-id={plan.action}>
      <p className="flex items-center gap-1.5 text-caption text-copilot-dark">
        <PointIcon size={14} />
        Agent .0 draft: {plan.label}<span className="font-normal"> · {RISK[plan.risk]}{plan.reversible ? ' · can be undone' : ' · cannot be undone'}</span>
      </p>
      {p.kind === 'text' && (
        <>
          <p className="text-caption text-ink-soft">{p.label}{p.overwrites ? ' (replaces the current text)' : ''}</p>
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
            <p className="max-h-60 overflow-auto whitespace-pre-wrap rounded-sm pz-ai-wash p-2 text-body text-ink">{value}</p>
          )}
          {p.overwrites && !editing && <details><summary data-pz-id="copilot.draft.before" className="cursor-pointer text-caption text-primary">Current text</summary><p className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap text-caption font-normal text-ink-soft">{p.before}</p></details>}
        </>
      )}
      {p.kind === 'evidence' && (
        <div className="rounded-sm bg-copilot-tint p-2 text-body text-ink">
          <p><span className="font-medium">{p.pillar}: </span>{p.claim}</p>
          {p.howToCheck && <p className="text-caption font-normal">How to check: {p.howToCheck}</p>}
        </div>
      )}
      {isImage && <ImagePreview p={p} editing={editing && !done} value={value} setValue={setValue} done={done} />}
      {p.text && !(isImage && done) && <p className="text-caption font-normal text-ink-soft">{p.text}</p>}
      {plan.gates?.filter((g) => GATE[g]).map((g) => (
        <p key={g} className="flex items-center gap-1.5 text-caption font-normal text-ink-soft"><AlertTriangle size={12} strokeWidth={1.5} className="text-park-accent" aria-hidden="true" />{GATE[g]}</p>
      ))}
      {message && <p className="text-caption font-normal text-ink-soft" role="status">{message}</p>}
      {!done && (
        <div className="flex flex-wrap gap-2">
          <Button pzId="copilot.draft.apply" data-pz-entity-id={plan.action} variant="primary" size="sm" icon={isImage ? Wand2 : Check} disabled={isImage && value.trim().length < 3} onClick={applyNow}>
            {isImage ? 'Generate' : plan.gates?.includes('start-run') ? 'Start' : plan.gates?.includes('send-queries-off-machine') ? 'Send queries' : 'Apply'}
          </Button>
          {editable && <Button pzId="copilot.draft.edit" variant="tertiary" size="sm" icon={Pencil} onClick={() => setEditing((v) => !v)}>{editing ? 'Done' : 'Edit'}</Button>}
          <Button pzId="copilot.draft.discard" variant="tertiary" size="sm" icon={X} onClick={onDiscard}>Discard</Button>
        </div>
      )}
      {status === 'running' && (
        <div className="flex flex-col gap-2" role="status">
          <p className="text-caption font-normal text-ink-soft">Making {p.count} image{p.count === 1 ? '' : 's'}… This can take up to a minute each.</p>
          <div className="h-1 overflow-hidden rounded-xs bg-line" aria-hidden="true"><div className="pz-progress-bar h-full rounded-xs bg-copilot" /></div>
          {onCancel && <Button pzId="copilot.image.cancel" variant="tertiary" size="sm" icon={Square} onClick={onCancel} className="self-start">Cancel</Button>}
        </div>
      )}
      {isImage && images?.length > 0 && <ImageResults images={images} onOpen={onOpenImage} />}
      {status === 'applied' && plan.reversible && onUndo && <Button pzId="copilot.draft.undo" variant="tertiary" size="sm" icon={Undo2} onClick={onUndo} className="self-start">Undo</Button>}
      {status && status !== 'proposed' && status !== 'running' && <p className="text-caption text-ink-soft">{{ applied: isImage ? 'Generated.' : 'Applied.', discarded: 'Discarded.', undone: 'Undone.', failed: isImage ? 'Not generated.' : 'Not applied.', cancelled: 'Cancelled.' }[status]}</p>}
      {/* A failed apply keeps its way forward: the same draft can be applied again, or dropped. */}
      {status === 'failed' && (
        <div className="flex flex-wrap gap-2">
          <Button pzId="copilot.draft.retry" data-pz-entity-id={plan.action} variant="secondary" size="sm" icon={RotateCcw} onClick={applyNow}>Try again</Button>
          <Button pzId="copilot.draft.discard" variant="tertiary" size="sm" icon={X} onClick={onDiscard}>Discard</Button>
        </div>
      )}
    </div>
  )
}
