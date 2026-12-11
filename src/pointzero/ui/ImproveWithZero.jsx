// src/pointzero/ui/ImproveWithZero.jsx — "Improve with .0" beside Dictate in a
// long text box (user, 2026-12-10). The local model writes a draft under the
// box; you read it and select Apply, or Keep mine. Apply can be undone until
// you edit the box again. Nothing leaves this computer.

import { useEffect, useRef, useState } from 'react'
import { Check, Square, Undo2, RotateCw } from 'lucide-react'
import Button from '../design/components/Button.jsx'
import ChatMessage from './Markdown.jsx'
import { PointIcon } from '../design/components/Logo.jsx'
import { improveMessages, improveBudget, cleanDraft, cutNote, canImprove } from '../core/improveText.js'

const chat = () => import('../lib/llm/ollama.js')

/**
 * `value` is the box's text, `onApply(text)` replaces it. Returns the button
 * (for beside Dictate) and the draft (for under the box), so both stay inside
 * the box's own layout.
 */
export function useImprove({ value, label, onApply, disabled = false, pzId = 'field.improve', entityId }) {
  const [state, setState] = useState('idle')   // idle → writing → ready | failed; applied after Apply
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [before, setBefore] = useState(null)
  const ctrl = useRef(null)
  const [asked, setAsked] = useState('')

  useEffect(() => () => ctrl.current?.abort(), [])
  // Once you edit the box after applying, Undo would throw your edit away, so it goes.
  const shown = state === 'applied' && value !== draft ? 'idle' : state

  async function run() {
    ctrl.current?.abort()
    const c = new AbortController(); ctrl.current = c
    const text0 = String(value ?? '')
    setAsked(text0)
    setState('writing'); setDraft(''); setError('')
    try {
      const { streamChat } = await chat()
      let text = ''
      for await (const chunk of streamChat(improveMessages(text0, label), { signal: c.signal, num_predict: improveBudget(text0) })) {
        text += chunk; setDraft(text)
      }
      const out = cleanDraft(text)
      if (!out) { setState('failed'); setError('The model returned nothing. Check the model in Settings, then try again.'); return }
      setDraft(out); setState(out === text0.trim() ? 'same' : 'ready')
    } catch (e) {
      if (c.signal.aborted) { setState('idle'); setDraft(''); return }
      setState('failed'); setError(`.0 could not reach the local model: ${e?.message ?? e}. Check that Ollama is running, then try again.`)
    }
  }

  const stop = () => { ctrl.current?.abort(); setState('idle'); setDraft('') }
  const apply = () => { setBefore(asked); onApply(draft); setState('applied') }
  const keep = () => { setState('idle'); setDraft('') }
  const undo = () => { onApply(before ?? ''); setBefore(null); setState('idle'); setDraft('') }

  const button = (
    <Button pzId={pzId} data-pz-entity-id={entityId} variant="tertiary" size="sm" icon={PointIcon}
      onClick={run} disabled={disabled || state === 'writing' || !canImprove(value)}
      title={!canImprove(value) ? 'Write a sentence or two first.' : undefined}>
      Improve with .0
    </Button>
  )

  const panel = shown === 'idle' ? null : (
    <div role="region" aria-label="Draft from .0" aria-live="polite" data-pz-id="field.improve.draft" data-pz-entity-id={entityId}
      className="mt-2 flex flex-col gap-3 rounded-md border border-line bg-tray p-4">
      {shown === 'applied' ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-caption text-ink">Applied. The box now holds .0&apos;s draft.</p>
          <Button pzId="field.improve.undo" data-pz-entity-id={entityId} variant="tertiary" size="sm" icon={Undo2} onClick={undo}>Undo</Button>
        </div>
      ) : shown === 'failed' ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-caption text-ink">{error}</p>
          <Button pzId="field.improve.retry" data-pz-entity-id={entityId} variant="secondary" size="sm" icon={RotateCw} onClick={run}>Try again</Button>
          <Button pzId="field.improve.keep" data-pz-entity-id={entityId} variant="tertiary" size="sm" onClick={keep}>Close</Button>
        </div>
      ) : (
        <>
          <p className="text-caption font-semibold text-heading">{shown === 'writing' ? '.0 is writing a draft…' : 'Draft from .0'}</p>
          {/* Shown as the box's own read view shows it, so headings and lists read as they will. */}
          <div className="max-w-[80ch]">{draft ? <ChatMessage content={draft} /> : null}</div>
          {shown === 'same' && <p className="text-caption text-ink-soft">.0 found nothing to change.</p>}
          {shown === 'ready' && <p className="text-caption text-ink-soft">Your text stays as it is until you select Apply. {cutNote(asked)}</p>}
          <div className="flex flex-wrap gap-2">
            {shown === 'writing'
              ? <Button pzId="field.improve.stop" data-pz-entity-id={entityId} variant="destructive" size="sm" icon={Square} onClick={stop}>Stop</Button>
              : (
                <>
                  {shown === 'ready' && <Button pzId="field.improve.apply" data-pz-entity-id={entityId} variant="secondary" size="sm" icon={Check} onClick={apply}>Apply</Button>}
                  <Button pzId="field.improve.keep" data-pz-entity-id={entityId} variant="tertiary" size="sm" onClick={keep}>Keep mine</Button>
                </>
              )}
          </div>
        </>
      )}
    </div>
  )

  return { button, panel }
}
