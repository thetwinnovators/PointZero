/**
 * Iterating with the model, in the place an editor puts it.
 *
 * Every message drives the same agent loop the build phases use — the same path
 * jail, the same approvals, the same limits, the same design linter afterwards.
 * So "make the header sticky" goes through exactly what "build the primitives"
 * went through, and an install still stops and asks.
 *
 * The reply names the files it touched. That is the difference between a chat
 * that changed something and one that described a change: a turn that wrote
 * nothing says so, and the panel shows no files.
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import { Send, Trash2, FileCode2, Sparkles } from 'lucide-react'
import { buildApi } from '../api.js'
import { Button, Problem, when } from './shared.jsx'
import '../tokens.extensions.css'

export default function ChatPanel({ runId, onChanged }) {
  const [messages, setMessages] = useState([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const endRef = useRef(null)

  const load = useCallback(async () => {
    try {
      const { messages: rows } = await buildApi.chatHistory(runId)
      setMessages(rows)
    } catch (e) {
      setError(e)
    }
  }, [runId])

  useEffect(() => { void load() }, [load])
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }) }, [messages, busy])

  const send = async () => {
    const text = draft.trim()
    if (!text || busy) return
    setDraft('')
    setBusy(true)
    setError(null)
    // Shown immediately; the stored copy replaces it when the turn returns.
    setMessages((prev) => [...prev, { id: `pending-${Date.now()}`, role: 'user', content: text, files: [], createdAt: new Date().toISOString() }])
    try {
      await buildApi.chatSend(runId, text)
      await load()
      onChanged?.()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="fcb-chat-panel flex h-full flex-col overflow-hidden" aria-label="Iterate with the model">
      <header className="fcb-chat-header flex shrink-0 items-center gap-2 px-4 py-3">
        <Sparkles size={14} className="text-[color:var(--color-creator)]" aria-hidden="true" />
        <h2 className="flex-1 text-sm font-medium text-[var(--color-text-primary)]">Iterate</h2>
        {messages.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            ariaLabel="Clear the conversation"
            onClick={async () => { await buildApi.chatClear(runId); await load() }}
            disabled={busy}
          >
            <Trash2 size={11} aria-hidden="true" />
          </Button>
        )}
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3" role="log" aria-live="polite">
        {messages.length === 0 && !busy && (
          <p className="text-xs leading-relaxed text-[var(--color-text-quaternary)]">
            Ask for a change and it will be made in the workspace — &ldquo;make the session list
            scannable&rdquo;, &ldquo;add an empty state to the bookings page&rdquo;. It reads the files first,
            and it stops to ask before installing anything.
          </p>
        )}

        {messages.map((m) => (
          <div key={m.id} className={m.role === 'user' ? 'text-right' : ''}>
            <div className={`inline-block max-w-full rounded-lg px-3 py-2 text-left text-xs leading-relaxed
              ${m.role === 'user'
                ? 'bg-[var(--color-accent-bg)] text-[var(--color-accent-text)]'
                : 'bg-[var(--color-surface-inset)] text-[var(--color-text-secondary)]'}`}>
              <p className="whitespace-pre-wrap break-words">{m.content}</p>
              {m.files?.length > 0 && (
                <ul className="mt-2 space-y-0.5 border-t border-[var(--color-border-subtle)] pt-2">
                  {m.files.map((f) => (
                    <li key={f} className="flex items-center gap-1.5 font-mono text-xs text-[var(--color-text-quaternary)]">
                      <FileCode2 size={10} className="shrink-0" aria-hidden="true" />
                      <span className="truncate">{f}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[var(--color-text-quaternary)]">{when(m.createdAt)}</p>
          </div>
        ))}

        {busy && (
          <div className="space-y-2" role="status">
            <p className="text-xs text-[var(--color-text-tertiary)]">
              Working in the workspace — the terminal shows each step.
            </p>
            <div className="fcb-progress" aria-hidden="true" />
          </div>
        )}

        {error && <Problem error={error} />}
        <div ref={endRef} />
      </div>

      <div className="fcb-chat-footer shrink-0 px-4 py-3">
        <label className="sr-only" htmlFor="build-chat-input">Ask for a change</label>
        <textarea
          id="build-chat-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends, Shift+Enter is a newline — the convention everywhere else.
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send() }
          }}
          rows={2}
          disabled={busy}
          placeholder="Ask for a change…"
          className="glass-input w-full resize-none text-xs"
        />
        <div className="mt-2 flex justify-end">
          <Button variant="primary" size="sm" onClick={send} disabled={busy || !draft.trim()}>
            <Send size={11} aria-hidden="true" /> Send
          </Button>
        </div>
      </div>
    </section>
  )
}
