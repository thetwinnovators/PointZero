// src/pointzero/views/copilot/MessageParts.jsx — the pieces around a message
// in the Agent .0 panel (chat formatting, phase 4): who wrote it and when, the
// files a reply is based on, and what to do after a stop, an error or an empty
// answer. Labels show on the first message of a run from the same side only
// (user, 2026-12-09); Copy is on every reply.

import { CircleAlert, FileText, RotateCcw, Settings } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { AiPill } from '../../design/components/Origin.jsx'
import { LogoMark } from '../../design/components/Logo.jsx'
import CopyButton from '../../ui/CopyButton.jsx'
import { replyPlainText } from '../../ui/chat/replyMarkdown.js'
import { timeOf, EMPTY_PREFIX } from './messageText.js'

const Time = ({ at }) => (timeOf(at) ? <time dateTime={at} className="text-caption font-normal text-ink-soft">{timeOf(at)}</time> : null)

/** Copies the reply as it reads (lists with "-" and "1.", tables tab-separated), never the action block. */
export function CopyReply({ text }) {
  return <CopyButton pzId="copilot.reply.copy" text={replyPlainText(text)} label="Copy reply" />
}

/** Agent .0, the AI pill, the time, and Copy (or "writing" while it streams). */
export function AgentHeader({ at, writing = false, text = '' }) {
  return (
    <div className="flex min-h-8 items-center gap-2">
      <LogoMark size={16} />
      <span className="text-caption font-semibold text-heading">Agent .0</span>
      <AiPill />
      <Time at={at} />
      {writing && <span className="text-caption font-normal text-ink-soft">writing</span>}
      {!writing && text && <span className="ml-auto"><CopyReply text={text} /></span>}
    </div>
  )
}

/** Your message: the bubble on the right, with "You" and the time over the first of a run. */
export function UserMessage({ m, first }) {
  return (
    <div className={`flex flex-col items-end gap-1 ${first ? 'mt-3 first:mt-0' : ''}`}>
      {first && (
        <div className="flex items-center gap-2">
          <span className="text-caption font-semibold text-heading">You</span>
          <Time at={m.at} />
        </div>
      )}
      <p className="max-w-[85%] whitespace-pre-wrap rounded-md bg-page px-3 py-2 text-body text-ink shadow-card [overflow-wrap:anywhere]">{m.text}</p>
    </div>
  )
}

/** The files a reply cites, under it; each opens the passage (same route as before). */
export function BasedOn({ citations, onOpen }) {
  if (!citations?.length) return null
  return (
    <div className="flex flex-col gap-1 border-t border-line pt-2">
      <p className="text-caption font-normal text-ink-soft">Based on</p>
      <ol className="flex flex-col gap-1">
        {citations.map((c) => (
          <li key={c.tag}>
            <button type="button" data-pz-id="copilot.citation" data-pz-entity-id={c.attachmentId} onClick={() => onOpen(c)}
              className="inline-flex items-start gap-1.5 text-left text-caption font-semibold text-primary underline underline-offset-2 hover:text-primary-hover">
              <span className="inline-flex h-5 shrink-0 items-center rounded-xs border border-line bg-page px-1.5 font-medium no-underline">{c.tag}</span>
              <FileText size={14} strokeWidth={1.5} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span className="[overflow-wrap:anywhere]">{c.name}, passage {c.n + 1}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  )
}

/**
 * After a stop, an error or an empty answer: what happened, in words, and the
 * way on (no dead ends). `onRetry` asks the same question again.
 */
export function ReplyNotice({ m, onRetry, onSettings, busy }) {
  if (m.error) {
    return (
      <div role="alert" className="flex flex-col gap-2 rounded-xs border border-line bg-drop-tint px-3 py-2">
        <p className="flex items-center gap-2 text-body font-semibold text-heading">
          <CircleAlert size={16} strokeWidth={1.5} className="shrink-0 text-drop-accent" aria-hidden="true" />Agent .0 could not answer
        </p>
        <p className="text-caption font-normal text-ink">{m.error}</p>
        {m.question && <div><Button pzId="copilot.reply.retry" variant="secondary" size="sm" icon={RotateCcw} disabled={busy} onClick={onRetry}>Try again</Button></div>}
      </div>
    )
  }
  if (m.stopped) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-caption font-normal text-ink-soft">{m.text ? 'Stopped. The answer above is incomplete.' : 'Stopped before Agent .0 answered.'}</p>
        {m.question && <Button pzId="copilot.reply.ask-again" variant="tertiary" size="sm" icon={RotateCcw} disabled={busy} onClick={onRetry}>Ask again</Button>}
      </div>
    )
  }
  if (m.source === 'none' && String(m.text ?? '').startsWith(EMPTY_PREFIX)) {
    return (
      <div className="flex flex-wrap gap-2">
        <Button pzId="copilot.reply.model-settings" variant="secondary" size="sm" icon={Settings} onClick={onSettings}>Open model settings</Button>
        {m.question && <Button pzId="copilot.reply.retry" variant="tertiary" size="sm" icon={RotateCcw} disabled={busy} onClick={onRetry}>Try again</Button>}
      </div>
    )
  }
  return null
}
