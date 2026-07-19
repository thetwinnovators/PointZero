// src/components/moneyFlow/v2/AdvisorRail.jsx
//
// Flow AI advisor rail (Redesign Spec §3.2 / §9). Two tabs: Insights (greeting +
// up to 3 observations) and Flow AI chat (an in-rail conversation with an input;
// links out to the full chat for depth). Collapsible. Default open on Dashboard.

import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { PanelRightClose, Sparkles, Send } from 'lucide-react'
import { getAgentProfile } from '../../../lib/flowAI/agentProfiles.js'
import RailMessage from './RailMessage.jsx'
import RailObservation from './RailObservation.jsx'
import { openChatWithMessage } from '../../../lib/chatPanelState.js'
import { composeReply } from '../../../lib/flowAI/composeReply.js'
import { isOnTopic, buildPivotReply } from '../../../lib/flowAI/pivotGuard.js'
import { reactToLaugh } from '../../../lib/flowAI/reactToLaugh.js'
import { shouldSuppressLaughReaction } from '../../../lib/flowAI/laughGuards.js'
import {
  getLastJokeContext,
  getLastJokeAt,
  getVolleyDepth,
  registerLaughVolley,
  resetVolley,
  bumpOffTopic,
  resetOffTopic,
  VOLLEY_CAP,
} from '../../../lib/flowAI/jokeSession.js'
import { useInsights, dismiss as dismissInsight } from '../../../lib/flowAI/insights/store.js'

// Substance the FlowAI rail returns for an on-topic question. The cadence layer
// (composeReply) wraps an opener/closer around this per the hybrid spec §2.
const CHAT_BODY =
  "Good question. I'm working from your in-app data here. Open the full chat and I'll dig into the numbers and cite sources."

// Map a live §5/§6 insight (insightsStore) into the rail's observation shape.
// summary = the coach message, detail = the "Why?" reasoning trail, to = the
// route from an open_view suggested action. Triggers emit params.view (a Money
// Flow section name like 'goals' / 'transactions' / 'finance-plan'); accept a
// pre-built params.route too for any future emitters. (Audit small-bug fix —
// reading only params.route left every "See details" dead.)
function insightToObservation(i) {
  let to
  if (i.suggested_action?.type === 'open_view') {
    const p = i.suggested_action.params || {}
    const view = p.view || p.route
    if (view) {
      const v = String(view)
      to = v.startsWith('/') ? v : v === 'dashboard' ? '/money-flow' : `/money-flow/${v}`
    }
  }
  return { id: i.id, summary: i.insight, detail: i.reasoning || undefined, to }
}

const TABS = [
  { value: 'insights', label: 'Insights' },
  { value: 'chat', label: 'Flow AI chat' },
]
// Quick-reply prompts the user can tap instead of typing.
const SUGGESTIONS = [
  'How much should I save?',
  'Am I on track for retirement?',
  'Where can I cut back?',
  'Build my emergency fund',
]

export default function AdvisorRail({
  greeting = "Morning. You're on pace this week, want the highlight?",
  observations,
  onCollapse,
  onDismiss,
  userState = {},
  chatOnly = false,
  suggestions = SUGGESTIONS,
  welcome = '',
}) {
  const navigate = useNavigate()
  // Page-context pill (same concept as the floating chat): on Money Flow this is
  // the teal "Money Flow" coach chip.
  const location = useLocation()
  const pageProfile = getAgentProfile(location.pathname)
  // Live §5/§6 insights surface here unless the caller passes explicit observations
  // (onboarding passes []). MoneyShell passes none → real engine output, dismiss
  // routes back to the store so the lifecycle (§6) sees it.
  const liveInsights = useInsights()
  const usingLive = observations === undefined
  const shownObs = usingLive
    ? liveInsights.filter((i) => i.status === 'active').map(insightToObservation)
    : observations
  const dismissObs = usingLive ? dismissInsight : onDismiss
  const [tab, setTab] = useState(chatOnly ? 'chat' : 'insights')
  // `thread` is just the user/assistant exchange; the greeting renders as a live
  // first bubble (derived from the prop) so per-step guidance updates in chat too.
  const [thread, setThread] = useState([])
  const [draft, setDraft] = useState('')

  // Replay = re-read the greeting aloud via the browser's speech synthesis.
  const replayGreeting = () => {
    try {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel()
        window.speechSynthesis.speak(new window.SpeechSynthesisUtterance(greeting))
      }
    } catch {
      /* speech synthesis unavailable — ignore */
    }
  }

  // Compose Flow.AI's reply per the spec inbound flow: laugh reaction first
  // (universal-jokes §3), then off-topic pivot (hybrid §3), then the cadence
  // composer wraps the substance with an opener/closer (hybrid §2 / §8.3).
  const composeRailReply = (text) => {
    const suppress = shouldSuppressLaughReaction({
      userMessage: text,
      lastJokeAt: getLastJokeAt(),
      hasErrorState: false,
    })
    const laughReply =
      !suppress && getVolleyDepth() < VOLLEY_CAP ? reactToLaugh(text, getLastJokeContext()) : null
    if (laughReply) {
      registerLaughVolley()
      return laughReply
    }

    resetVolley()
    if (!isOnTopic(text)) {
      return buildPivotReply(text, userState, bumpOffTopic())
    }
    resetOffTopic()
    return composeReply({
      body: CHAT_BODY,
      ctx: { openerUseCase: 'thoughtful_question' },
      userState,
    })
  }

  const sendText = (raw) => {
    const text = (raw || '').trim()
    if (!text) return
    const reply = composeRailReply(text)
    setThread((t) => [
      ...t,
      { id: t.length, role: 'user', text },
      { id: t.length + 1, role: 'assistant', text: reply },
    ])
    setDraft('')
  }
  const send = () => sendText(draft)

  // A CoachNote (or any message) elsewhere on the page can ask to continue in
  // chat. Open the chat tab, seed the draft with the note's context, and focus.
  const inputRef = useRef(null)
  useEffect(() => {
    const onReply = (e) => {
      const text = (e.detail?.text || '').slice(0, 240)
      if (chatOnly) {
        setTab('chat')
        if (text) setDraft(`About this: ${text}`)
        setTimeout(() => inputRef.current?.focus(), 60)
      } else {
        // Chat now lives in the unified docked panel — route there instead of the rail.
        window.dispatchEvent(new CustomEvent('fm-chat-inject', { detail: { message: text ? `About this: ${text}` : 'Tell me more about this.' } }))
      }
    }
    window.addEventListener('mf2:reply-to-flowai', onReply)
    return () => window.removeEventListener('mf2:reply-to-flowai', onReply)
  }, [chatOnly])

  return (
    <aside className="hidden w-80 shrink-0 flex-col border-l border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] lg:flex lg:h-full lg:min-h-0">
      <div className="flex shrink-0 items-center justify-between border-b border-[rgba(255,255,255,0.08)] px-4 py-3" style={{ background: 'rgba(255,255,255,0.03)' }}>
        <span className="flex items-center gap-1.5 text-sm font-semibold text-white">
          <Sparkles size={16} className="text-[color:var(--color-creator)]" />
          {chatOnly ? 'Ask Flow.AI' : 'Insights'}
        </span>
        {onCollapse ? (
          <button onClick={onCollapse} aria-label="Collapse advisor" className="text-[rgba(255,255,255,0.4)] transition-colors hover:text-white">
            <PanelRightClose size={16} />
          </button>
        ) : null}
      </div>

      {/* Single-purpose Insights card — no tab bar (chat lives in the unified panel) */}

      {tab === 'insights' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
          {/* Coach intro — a brief line, not a chat bubble. This panel is for
              insights; conversation happens in the docked Ask Flow AI panel. */}
          {greeting ? (
            <p className="text-sm leading-relaxed text-[rgba(255,255,255,0.72)]" style={{ fontFamily: 'var(--font-chat)' }}>
              {greeting}
            </p>
          ) : null}
          {shownObs.length > 0 ? (
            <>
              <p className="meta-text uppercase tracking-wide pt-3">Observations</p>
              <div className="mt-2 space-y-2">
                {shownObs.slice(0, 3).map((o) => (
                  <RailObservation
                    key={o.id}
                    summary={o.summary}
                    detail={o.detail}
                    ring={o.ring}
                    onDismiss={dismissObs ? () => dismissObs(o.id) : undefined}
                    onSeeDetails={o.to ? () => navigate(o.to) : undefined}
                  />
                ))}
              </div>
            </>
          ) : usingLive ? (
            <p className="meta-text pt-3">No new observations right now. I&apos;ll flag things as they come up.</p>
          ) : null}
          <button
            type="button"
            onClick={() => openChatWithMessage('')}
            className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[rgba(217,70,239,0.35)] bg-[rgba(217,70,239,0.1)] px-3 py-2 text-sm font-medium text-[#e9a6f5] transition-colors hover:bg-[rgba(217,70,239,0.18)]"
          >
            <Sparkles size={14} /> Ask Flow AI
          </button>
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
            {welcome ? <RailMessage role="assistant">{welcome}</RailMessage> : null}
            <RailMessage role="assistant" onReplay={replayGreeting}>{greeting}</RailMessage>
            {thread.map((m) => (
              <RailMessage key={m.id} role={m.role}>
                {m.text}
              </RailMessage>
            ))}
          </div>
          <div className="shrink-0 border-t border-[rgba(255,255,255,0.08)] p-3">
            {/* Page-context pill — same concept as the floating chat */}
            <div className="mb-2">
              <span
                className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full"
                style={{ background: `${pageProfile.accent}1f`, color: pageProfile.accent, border: `1px solid ${pageProfile.accent}3a` }}
                title="Flow.AI is tuned for this page"
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: pageProfile.accent }} aria-hidden="true" />
                {pageProfile.label}
              </span>
            </div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => sendText(s)}
                  className="rounded-full border border-[rgba(217,70,239,0.3)] bg-[rgba(217,70,239,0.1)] px-2.5 py-1 text-xs text-[#e9a6f5] transition-colors hover:bg-[rgba(217,70,239,0.18)]"
                >
                  {s}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') send()
                }}
                placeholder="Ask Flow AI…"
                className="glass-input flex-1 text-sm"
              />
              <button
                type="button"
                onClick={send}
                disabled={!draft.trim()}
                aria-label="Send"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#a855f7] text-white transition-opacity hover:bg-[#9333ea] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Send size={15} />
              </button>
            </div>
            <p className="mt-2 text-[11px] leading-snug text-[rgba(255,255,255,0.4)]">
              Flow AI can get things wrong. Double-check any figures against your accounts, and confirm tax or investment decisions
              with a licensed professional before acting.
            </p>
          </div>
        </>
      )}
    </aside>
  )
}
