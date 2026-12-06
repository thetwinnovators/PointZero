// src/pointzero/views/copilot/AnswerFeedback.jsx — feedback on a help answer
// (Copilot update §6.8): Helpful, Not helpful, or "Doesn't match what I see",
// which counts as help drift for the guide entries the answer used. Logged
// locally in the audit log; Help's Guide health adds it up.

import { useState } from 'react'
import { ThumbsUp, ThumbsDown, EyeOff, Copy, Check } from 'lucide-react'
import { auditCopilot } from '../../core/api.js'
import { FEEDBACK } from '../../core/guideHealth.js'

const ICON = { helpful: ThumbsUp, 'not-helpful': ThumbsDown, mismatch: EyeOff }

export default function AnswerFeedback({ message, sprintId }) {
  const [given, setGiven] = useState(null)
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try { await navigator.clipboard.writeText(String(message.text ?? '')); setCopied(true); setTimeout(() => setCopied(false), 1600) } catch { /* no clipboard: nothing to do */ }
  }
  const copyButton = (
    <button type="button" data-pz-id="copilot.answer.copy" onClick={copy} title="Copy the answer" aria-label={copied ? 'Copied' : 'Copy the answer'}
      className="inline-flex h-6 items-center gap-1 rounded-sm px-1.5 text-caption font-normal text-ink-soft hover:bg-subtle">
      {copied ? <Check size={12} strokeWidth={1.5} aria-hidden="true" /> : <Copy size={12} strokeWidth={1.5} aria-hidden="true" />}{copied ? 'Copied' : 'Copy'}
    </button>
  )
  if (given) return <div className="flex flex-wrap items-center gap-1">{copyButton}<p className="text-caption font-normal text-ink-soft" role="status">Thanks: noted as “{FEEDBACK[given]}”.</p></div>
  const send = (outcome) => {
    setGiven(outcome)
    auditCopilot({ sprintId: sprintId ?? null, action: 'help.feedback', outcome, args: { refs: message.refs ?? [], source: message.source ?? null }, detail: String(message.text ?? '').slice(0, 300) })
  }
  return (
    <div className="flex flex-wrap items-center gap-1" aria-label="Was this answer right?" role="group">
      {copyButton}
      {Object.entries(FEEDBACK).map(([k, label]) => {
        const Icon = ICON[k]
        return (
          <button key={k} type="button" data-pz-id="copilot.feedback" data-pz-entity-id={k} onClick={() => send(k)} title={label} aria-label={label}
            className="inline-flex h-6 items-center gap-1 rounded-sm px-1.5 text-caption font-normal text-ink-soft hover:bg-subtle">
            <Icon size={12} strokeWidth={1.5} aria-hidden="true" />{k === 'mismatch' ? label : null}
          </button>
        )
      })}
    </div>
  )
}
