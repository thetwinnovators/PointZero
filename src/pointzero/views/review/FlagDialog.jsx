// src/pointzero/views/review/FlagDialog.jsx — "Mark as incorrect" (unattended
// update RV-4). Select text in generated content, right-click, Mark as
// incorrect: say what is wrong (optionally the correction), see what depends
// on it, and it goes into the review queue. Nothing is changed here; the
// queue offers Ask Copilot to fix, edit, or re-run the affected stages.

import { useEffect, useRef, useState } from 'react'
import { Flag } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextArea } from '../../design/components/Field.jsx'
import { flagDetail, impactText, targetLabel } from '../../core/review.js'
import { auditCopilot } from '../../core/api.js'
import { showToast } from '../../ui/toastStore.js'

import { subscribeFlag, getFlag, closeFlag } from './flagStore.js'

export default function FlagDialog({ s, onFlagged }) {
  const [f, setF] = useState(getFlag)
  const [correction, setCorrection] = useState('')
  const box = useRef(null)
  useEffect(() => subscribeFlag((v) => { setF(v); setCorrection('') }), [])
  useEffect(() => { if (f) box.current?.focus() }, [f])
  if (!f) return null

  async function flag() {
    const { item, reviewItem } = flagDetail(s.latest.current, { target: f.target, quote: f.quote, correction: correction.trim() || null })
    await s.save(item)
    auditCopilot({ sprintId: item.id, action: 'review', outcome: 'flagged', args: { id: reviewItem.id, target: f.target }, detail: f.quote.slice(0, 200) })
    closeFlag()
    showToast({ severity: 'info', title: 'Marked as incorrect', body: 'It is in the review queue, with what depends on it.', durationMs: 6000 })
    onFlagged?.(reviewItem)
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Mark as incorrect" data-pz-id="review.flag.dialog" className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 px-4" onKeyDown={(e) => { if (e.key === 'Escape') closeFlag() }}>
      <div ref={box} tabIndex={-1} className="flex max-h-[90vh] w-full max-w-[520px] flex-col overflow-hidden rounded-md border border-line bg-page shadow-pop">
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-6 py-5">
          <h2 className="flex items-center gap-2 text-h3 text-heading"><Flag size={16} strokeWidth={1.5} className="text-drop-accent" aria-hidden="true" />Mark as incorrect</h2>
          <p className="text-caption font-normal text-ink-soft">In {targetLabel(f.target)}:</p>
          <blockquote className="max-h-32 overflow-y-auto rounded-sm bg-subtle px-3 py-2 text-body text-ink">{f.quote}</blockquote>
          <TextArea pzId="review.flag.correction" label="What is right instead (optional)" rows={3} value={correction} onChange={(e) => setCorrection(e.target.value)} />
          <p className="text-caption font-normal text-ink-soft">What depends on it: {impactText(f.target)}</p>
        </div>
        {/* A footer bar as in the shared Dialog, the main action last (user, 2026-12-10). */}
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line bg-page px-6 py-3">
          <Button pzId="review.flag.cancel" variant="tertiary" size="inner" onClick={closeFlag}>Cancel</Button>
          <Button pzId="review.flag.save" variant="primary" size="inner" onClick={flag}>Mark as incorrect</Button>
        </div>
      </div>
    </div>
  )
}
