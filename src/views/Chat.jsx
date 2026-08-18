import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom'
import { Plus, Send, MessageSquare, Sparkles, Loader2, Trash2, FileText, AlertCircle, Copy, Check, ChevronUp, ChevronDown, ChevronRight, Pencil, NotebookPen, Compass, Pin, PinOff, Mic, MicOff, Square, Hash, X, Image, Video, Volume, Volume2, VolumeX, Settings2, Radio, RotateCcw, Bookmark, BookmarkCheck } from 'lucide-react'
import { Button } from '../components/ui/Button.jsx'
import { LoadingSpinner } from '../components/ui/Loading.jsx'
import { ContextMenu } from '../components/ui/ContextMenu.jsx'
import { useContextMenu } from '../hooks/useContextMenu.js'
import { generateImage, generateVideo, subscribeJobEvents, getProviderStatus } from '../lib/mediaGeneration.js'
import { useMicTranscription } from '../lib/voice/useMicTranscription.js'
import { useStore, useStoreSelector } from '../store/useStore.js'
import { useSeed } from '../store/useSeed.js'
import { OLLAMA_CONFIG, setOllamaModel } from '../lib/llm/ollamaConfig.js'
import { streamChat, probeOllama } from '../lib/llm/ollama.js'
import { retrieveDocuments, buildSystemMessage, classifyIntent, looksMultiStep, retrieveWithPipeline } from '../lib/chat/retrieve.js'
import { getCurrentRouteContext } from '../context/RouteContextProvider.jsx'
import { buildProductKnowledgeBlock } from '../lib/flowAI/flowAgentKnowledgeBase.js'
import { localSignalsStorage } from '../signals/storage/localSignalsStorage.js'
import { useConfirm } from '../components/ui/ConfirmProvider.jsx'
import { VOICE_CONFIG, setVoiceEnabled, setVoiceSpeed, SPEED_PRESETS } from '../lib/voice/voiceConfig.js'
import { WAKE_WORD_CONFIG, setWakeWordEnabled } from '../lib/voice/wakeWordConfig.js'
import { isWakeWordSupported } from '../lib/voice/voiceCapability.js'
import VoiceSettingsPanel from '../components/chat/VoiceSettingsPanel.jsx'
import { playTtsForReply, stopVoice, subscribeVoicePlaying, unlockAudio, replayLast, subscribeReplayAvailable, muteMessage, unmuteMessage, isMessageMuted } from '../lib/voice/player.js'
import ConversationalModeButton from '../components/chat/ConversationalModeButton.jsx'
import { useConversationalVoice, CONV_STATE } from '../hooks/useConversationalVoice.js'
import { generateFollowUps } from '../flow-ai/services/followUpService.js'
import SuggestedPrompts from '../components/chat/SuggestedPrompts.jsx'
import StarterPromptGrid from '../components/chat/StarterPromptGrid.jsx'
import ChatMessage from '../components/chat/ChatMessage.jsx'
import AgentRunTimeline from '../components/chat/AgentRunTimeline.jsx'
import { runAgentLoop } from '../flow-ai/services/agentLoopService.js'
import { getActiveMCPTools, buildToolSystemBlock, processToolCalls } from '../lib/chat/mcpTools.js'
import { fetchDaemonTools, buildDaemonToolMap, daemonToolToMCPShape } from '../lib/chat/daemonTools.js'
import { localMCPStorage } from '../mcp/storage/localMCPStorage.js'
import ToolMentionPicker from '../components/chat/ToolMentionPicker.jsx'
import { mark, measure } from '../lib/perf.js'
import { addDocumentDirect } from '../store/directDocumentStorage.js'
import MemoryPermissionInbox from '../flow-memory/MemoryPermissionInbox.jsx'

function relativeDate(iso) {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const diff = Math.floor((Date.now() - t) / 1000)
  if (diff < 60) return 'just now'
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

// Collapsible context panel rendered below assistant messages — shows
// exactly what the model received in its system prompt for that turn:
// document excerpts (with title + snippet), active memory entries, and
// topics from the user's library. Lets the user audit "where did the
// answer come from?" without diving into devtools.
function MessageContextPanel({ context }) {
  const [open, setOpen] = useState(false)
  if (!context) return null
  const retrieved = context.retrieved || []
  const memory = context.memory || []
  const topics = context.topics || []
  const notes = context.notes || []
  const total = retrieved.length + memory.length + topics.length + notes.length
  if (total === 0) return null

  const summary = [
    retrieved.length ? `${retrieved.length} excerpt${retrieved.length === 1 ? '' : 's'}` : null,
    memory.length ? `${memory.length} memory` : null,
    topics.length ? `${topics.length} topic${topics.length === 1 ? '' : 's'}` : null,
    notes.length ? `${notes.length} note${notes.length === 1 ? '' : 's'}` : null,
  ].filter(Boolean).join(' · ')

  return (
    <div className="max-w-[75%] mt-1 mb-4">
      <button
        onClick={() => setOpen((o) => !o)}
        className="text-[11px] text-slate-400 hover:text-slate-700 inline-flex items-center gap-1 transition-colors"
        aria-expanded={open}
      >
        {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        Context · {summary}
      </button>
      {open ? (
        <div className="mt-2 p-3 rounded-lg bg-slate-100 border border-slate-200 text-[12px] space-y-3">
          {memory.length ? (
            <div>
              <div className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wide text-slate-400 font-semibold mb-1.5">
                <NotebookPen size={10} /> Memory
              </div>
              <ul className="space-y-1">
                {memory.map((m, i) => (
                  <li key={i} className="text-slate-600 leading-relaxed">
                    <span className="text-slate-400 mr-1">[{String(m.category || 'note').replace(/_/g, ' ')}]</span>
                    {m.content}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {topics.length ? (
            <div>
              <div className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wide text-slate-400 font-semibold mb-1.5">
                <Compass size={10} /> Topics
              </div>
              <ul className="space-y-1">
                {topics.map((t, i) => (
                  <li key={i} className="text-slate-600 leading-relaxed">
                    <span className="font-medium text-slate-800">{t.name}</span>
                    {t.isUser ? <span className="text-teal-600 text-[10px] ml-1.5">· saved</span> : t.followed ? <span className="text-teal-600 text-[10px] ml-1.5">· followed</span> : null}
                    {t.summary ? <span className="text-slate-400"> — {t.summary}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {notes.length ? (
            <div>
              <div className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wide text-slate-400 font-semibold mb-1.5">
                <NotebookPen size={10} className="text-amber-500" /> My notes
              </div>
              <ul className="space-y-1">
                {notes.map((n, i) => (
                  <li key={i} className="text-slate-600 leading-relaxed">
                    <span className="text-white/40 mr-1">on [{n.type ? `${n.type}: ` : ''}{n.title}]:</span>
                    {n.content}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {retrieved.length ? (
            <div>
              <div className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wide text-slate-400 font-semibold mb-1.5">
                <FileText size={10} /> Document excerpts
              </div>
              <ul className="space-y-2">
                {retrieved.map((r, i) => (
                  <li key={i}>
                    <Link
                      to={`/documents/${r.id}`}
                      className="font-medium text-teal-700 hover:underline"
                    >
                      {r.title}
                    </Link>
                    <div className="text-slate-500 italic mt-0.5">{r.snippet}</div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

// Parse [label](url), bare https:// URLs, and bare internal paths into
// React elements. The bare-path branch is defense-in-depth: small models
// often skip the markdown wrapper and just emit "/documents/doc_xyz" inline,
// and we still want those to navigate. Whitelisted to known FlowAgent routes
// so we don't false-match arbitrary slashes.
function renderContent(text) {
  if (!text) return null
  const re = /\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>"')\]]+)|(\/(?:topics|documents|discover|memory|chat|education|search)(?:\/[A-Za-z0-9_-]+)?|\/topic\/[A-Za-z0-9_-]+)/g
  const parts = []
  let last = 0
  let key = 0
  for (const m of text.matchAll(re)) {
    if (m.index > last) parts.push(text.slice(last, m.index))
    if (m[1] != null) {
      // Markdown link [label](url)
      const label = m[1]
      const href = m[2]
      if (href.startsWith('/')) {
        parts.push(
          <Link key={key++} to={href} onClick={(e) => e.stopPropagation()}
            className="underline text-[color:var(--color-article)] hover:text-white transition-colors">
            {label}
          </Link>
        )
      } else {
        parts.push(
          <a key={key++} href={href} target="_blank" rel="noopener noreferrer"
            className="underline text-[color:var(--color-creator)] hover:text-white transition-colors">
            {label}
          </a>
        )
      }
    } else if (m[3] != null) {
      // Bare external URL
      const href = m[3]
      parts.push(
        <a key={key++} href={href} target="_blank" rel="noopener noreferrer"
          className="underline text-[color:var(--color-creator)]/70 hover:text-[color:var(--color-creator)] transition-colors break-all">
          {href}
        </a>
      )
    } else {
      // Bare internal path — render as SPA <Link>
      const href = m[4]
      parts.push(
        <Link key={key++} to={href} onClick={(e) => e.stopPropagation()}
          className="underline text-[color:var(--color-article)]/80 hover:text-[color:var(--color-article)] transition-colors break-all">
          {href}
        </Link>
      )
    }
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts.length > 0 ? parts : text
}

function GenerationCard({ message }) {
  const done  = message.generationStatus === 'done'
  const error = message.generationStatus === 'error'
  const isImg = message.generationType === 'image'

  function openPanel() {
    if (!message.generationJobId) return
    window.dispatchEvent(new CustomEvent('flow-create:open', {
      detail: { tab: message.generationType, jobId: message.generationJobId }
    }))
  }

  return (
    <div className="flex flex-col mb-4 items-start">
      <div
        className="rounded-xl border overflow-hidden"
        style={{
          width: 260,
          background: 'rgba(255,255,255,0.03)',
          borderColor: done ? 'rgba(139,92,246,0.25)' : error ? 'rgba(239,68,68,0.25)' : 'var(--color-border-subtle)',
        }}
      >
        {/* Status header */}
        <div className="flex items-center gap-2 px-3 py-2 border-b" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
          {isImg ? <Image size={13} className="text-violet-400/70" /> : <Video size={13} className="text-violet-400/70" />}
          <span className="text-[12px] text-white/60 font-medium flex-1">
            {done ? (isImg ? 'Image generated' : 'Video generated')
              : error ? 'Generation failed'
              : isImg ? 'Generating image…' : 'Generating video…'}
          </span>
          {!done && !error && (
            <span className="w-3 h-3 rounded-full border-2 border-violet-400/50 border-t-transparent animate-spin" />
          )}
        </div>

        {/* Thumbnail or spinner */}
        {done && message.generationThumbnail ? (
          <img src={message.generationThumbnail} alt="" className="w-full h-32 object-cover" />
        ) : done && !message.generationThumbnail ? (
          <div className="w-full h-16 flex items-center justify-center bg-white/[0.03]">
            <Check size={16} className="text-emerald-400/60" />
          </div>
        ) : error ? (
          <div className="px-3 py-2">
            <p className="text-[11px] text-red-400/70 leading-relaxed">{message.generationError ?? 'Unknown error'}</p>
          </div>
        ) : (
          <div className="w-full h-16 flex items-center justify-center bg-white/[0.03]">
            <span className="w-5 h-5 rounded-full border-2 border-violet-400/40 border-t-transparent animate-spin" />
          </div>
        )}

        {/* Open button */}
        {done && message.generationJobId && (
          <div className="px-3 py-2 border-t" style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
            <button
              onClick={openPanel}
              className="text-[11px] text-violet-400/80 hover:text-violet-300 transition-colors"
            >
              View in Flow Create →
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

// Floating pill that appears in the bottom-right corner while the assistant is
// speaking via TTS. Lets the user stop playback or nudge the playback speed
// without having to scroll back to the Composer.
// Note: speed changes take effect on the NEXT message — ElevenLabs audio is
// pre-encoded so mid-stream rate cannot be changed.
// Step values derived from the canonical SPEED_PRESETS in voiceConfig.js so the
// pill automatically tracks any future preset additions.
const PILL_SPEED_STEPS = SPEED_PRESETS.map((p) => p.value)

function NowSpeakingPill() {
  const [playing, setPlaying]  = useState(false)
  const [speed,   setSpeedUI]  = useState(() => VOICE_CONFIG.speed)

  useEffect(() => subscribeVoicePlaying(setPlaying), [])

  if (!playing) return null

  function stepSpeed(dir) {
    // Read from VOICE_CONFIG (always fresh) to avoid stale-closure bugs on
    // rapid clicks. Mirror into React state only for the display.
    const current = VOICE_CONFIG.speed
    const idx  = PILL_SPEED_STEPS.indexOf(current)
    const next = PILL_SPEED_STEPS[Math.max(0, Math.min(PILL_SPEED_STEPS.length - 1, idx + dir))]
    if (next === current) return
    setSpeedUI(next)
    setVoiceSpeed(next)
  }

  return (
    <div
      className="fixed bottom-28 right-4 z-50 flex items-center gap-2.5 px-3 py-2 rounded-full select-none"
      style={{
        background:      'rgba(8,10,18,0.88)',
        border:          '1px solid rgba(45,212,191,0.25)',
        backdropFilter:  'blur(16px)',
        boxShadow:       '0 4px 24px rgba(0,0,0,0.5)',
      }}
    >
      <Volume2 size={13} className="text-teal-400 flex-shrink-0 animate-pulse" aria-hidden="true" />
      <span className="text-[12px] text-white/75 font-medium whitespace-nowrap">Speaking…</span>

      {/* Speed step control */}
      <div className="flex items-center gap-0.5 ml-0.5" role="group" aria-label="Playback speed">
        <button
          onClick={() => stepSpeed(-1)}
          disabled={speed <= PILL_SPEED_STEPS[0]}
          className="w-5 h-5 rounded flex items-center justify-center text-[11px] text-white/45 hover:text-white/80 hover:bg-white/[0.08] transition-colors disabled:opacity-25"
          title="Slower"
          aria-label="Decrease playback speed"
        >−</button>
        {/* aria-live so screen readers announce the new speed after each click */}
        <span aria-live="polite" className="text-[11px] tabular-nums text-white/50 min-w-[30px] text-center">
          {speed === 1 ? '1×' : `${speed}×`}
        </span>
        <button
          onClick={() => stepSpeed(+1)}
          disabled={speed >= PILL_SPEED_STEPS[PILL_SPEED_STEPS.length - 1]}
          className="w-5 h-5 rounded flex items-center justify-center text-[11px] text-white/45 hover:text-white/80 hover:bg-white/[0.08] transition-colors disabled:opacity-25"
          title="Faster"
          aria-label="Increase playback speed"
        >+</button>
      </div>

      {/* Stop button */}
      <button
        onClick={stopVoice}
        className="ml-0.5 w-5 h-5 rounded flex items-center justify-center text-white/40 hover:text-white/85 hover:bg-white/[0.08] transition-colors"
        title="Stop speaking"
        aria-label="Stop speaking"
      >
        <X size={11} />
      </button>
    </div>
  )
}

// Hover button that lets the user mute/unmute TTS for a specific completed
// assistant message. State is module-level (player.js _mutedMessages Set) so
// a mute survives re-renders; local React state mirrors it for reactivity.
function MuteToggle({ msgId }) {
  const [muted, setMuted] = useState(() => isMessageMuted(msgId))
  function toggle(e) {
    e.stopPropagation()
    if (muted) { unmuteMessage(msgId); setMuted(false) }
    else        { muteMessage(msgId);  setMuted(true)  }
  }
  return (
    <button
      onClick={toggle}
      title={muted ? 'Unmute this message' : 'Mute this message'}
      aria-label={muted ? 'Unmute this message' : 'Mute this message'}
      className={`self-end mb-1 rounded-lg p-1.5 transition-all flex-shrink-0 ${
        muted
          ? 'opacity-100 text-amber-500 hover:text-amber-600 hover:bg-slate-200/60'
          : 'opacity-0 group-hover:opacity-100 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60'
      }`}
    >
      {/* Volume (cone only, no waves) when muted — visually distinct from the
          StopTtsButton's VolumeX (speaker+X) and MuteToggle's Volume2 (waves). */}
      {muted ? <Volume size={13} /> : <Volume2 size={13} />}
    </button>
  )
}

function MessageBubble({ message }) {
  const isUser = message.role === 'user'
  const [copied, setCopied] = useState(false)
  const [saved, setSaved] = useState(false)
  const msgMenu = useContextMenu()

  // Generation cards bypass normal bubble rendering
  if (message.generationType) {
    return <GenerationCard message={message} />
  }

  function handleSaveToKB() {
    const text = message.content || ''
    if (!text || saved) return
    addDocumentDirect({
      title: text.slice(0, 60).replace(/\n/g, ' ') + (text.length > 60 ? '…' : ''),
      plainText: text,
      normalizedMarkdown: text,
      sourceType: 'chat',
      tags: ['chat'],
    })
    setSaved(true)
    setTimeout(() => setSaved(false), 2_000)
  }

  async function handleCopy() {
    const text = message.content || ''
    // Try Clipboard API first; if it throws (permission denied, document not
    // focused, non-HTTPS dev context), immediately fall through to execCommand.
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      try {
        const el = document.createElement('textarea')
        el.value = text
        el.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0'
        document.body.appendChild(el)
        el.focus()
        el.select()
        document.execCommand('copy')
        document.body.removeChild(el)
      } catch { /* truly blocked — still show feedback */ }
    }
    // Always show the visual confirmation regardless of which path ran.
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  const CopyButton = (
    <button
      onClick={handleCopy}
      className={`self-end mb-1 rounded-lg flex items-center gap-1 transition-all flex-shrink-0
        ${copied
          ? 'px-2 py-1 bg-emerald-500/15 border border-emerald-400/25 text-emerald-600 opacity-100'
          : 'p-1.5 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60'
        }`}
      title={copied ? 'Copied!' : 'Copy message'}
      aria-label="Copy message"
    >
      {copied ? (
        <>
          <Check
            size={12}
            className="text-emerald-400"
            style={{ animation: 'copiedPop 0.2s cubic-bezier(0.34,1.56,0.64,1) both' }}
          />
          <span
            className="text-[11px] font-medium leading-none"
            style={{ animation: 'copiedFade 0.2s ease both' }}
          >
            Copied
          </span>
        </>
      ) : (
        <Copy size={13} />
      )}
    </button>
  )

  const StopTtsButton = !isUser ? (
    <button
      onClick={(e) => { e.stopPropagation(); stopVoice() }}
      className="self-end mb-1 rounded-lg p-1.5 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-all flex-shrink-0"
      title="Stop speaking"
      aria-label="Stop TTS"
    >
      <VolumeX size={13} />
    </button>
  ) : null

  const SaveKBButton = !isUser ? (
    <button
      onClick={handleSaveToKB}
      className={`self-end mb-1 rounded-lg flex items-center gap-1 transition-all flex-shrink-0
        ${saved
          ? 'px-2 py-1 bg-indigo-500/15 border border-indigo-400/25 text-indigo-500 opacity-100'
          : 'p-1.5 opacity-0 group-hover:opacity-100 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60'
        }`}
      title={saved ? 'Saved to Knowledge Base!' : 'Save to Knowledge Base'}
      aria-label="Save to Knowledge Base"
    >
      {saved ? (
        <>
          <BookmarkCheck size={12} className="text-indigo-400" />
          <span className="text-[11px] font-medium leading-none">Saved</span>
        </>
      ) : (
        <Bookmark size={13} />
      )}
    </button>
  ) : null

  function buildMsgItems() {
    const base = [
      { label: 'Copy text',    icon: Copy,     onClick: () => handleCopy() },
      { label: 'Save to KB',   icon: Bookmark, onClick: () => handleSaveToKB() },
    ]
    if (message.role === 'user') {
      // no extra user-specific items needed for now
    }
    return base
  }

  return (
    <div
      className={`flex flex-col mb-4 ${isUser ? 'items-end' : 'items-start'}`}
      onContextMenu={(e) => msgMenu.open(e, buildMsgItems())}
    >
      <div className={`group flex items-end gap-1 ${isUser ? 'justify-end' : 'justify-start'}`}>
        {isUser ? CopyButton : null}
        <div
          className={`max-w-[75%] rounded-xl px-4 py-2.5 leading-relaxed ${
            isUser
              ? 'text-[14px] whitespace-pre-wrap bg-slate-200 text-slate-800'
              : ''
          }`}
        >
          {isUser
            ? (message.content ? renderContent(message.content) : <span className="text-white/40 italic">empty</span>)
            : (message.content ? <ChatMessage content={message.content} /> : <span className="text-white/40 italic">empty</span>)
          }
        </div>
        {!isUser ? <>{CopyButton}{StopTtsButton}{SaveKBButton}{message.id ? <MuteToggle msgId={message.id} /> : null}</> : null}
      </div>
      {!isUser && message.context ? <MessageContextPanel context={message.context} /> : null}
      <ContextMenu {...msgMenu} open={msgMenu.isOpen} onClose={msgMenu.close} />
    </div>
  )
}

function Sidebar({ activeId, onNew }) {
  const navigate = useNavigate()
  const { allConversationsSorted, updateConversation, deleteConversation } = useStore()
  const confirm = useConfirm()
  const conversations = allConversationsSorted()

  function togglePin(e, c) {
    e.preventDefault()
    e.stopPropagation()
    updateConversation(c.id, { pinned: !c.pinned })
  }

  async function askDelete(e, c) {
    e.preventDefault()
    e.stopPropagation()
    const ok = await confirm({
      title: `Delete "${c.title}"?`,
      message: 'This deletes the conversation and all its messages. This cannot be undone.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    deleteConversation(c.id)
    if (activeId === c.id) navigate('/chat', { replace: true })
  }

  return (
    <aside
      className="w-[260px] flex-shrink-0 border-r border-[color:var(--color-border-subtle)] flex flex-col"
      style={{ background: 'linear-gradient(160deg, #0d0f1c 0%, #07090f 100%)' }}
    >
      <div className="p-3">
        <Button variant="primary" size="md" onClick={onNew} className="w-full justify-center">
          <Plus size={13} /> New conversation
        </Button>
      </div>
      <div className="flex-1 overflow-auto px-2 pb-3 space-y-1">
        {conversations.length === 0 ? (
          <p className="text-[12px] text-[color:var(--color-text-tertiary)] px-2 py-3">
            No conversations yet. Start one with the button above.
          </p>
        ) : (() => {
          const pinned   = conversations.filter(c => c.pinned)
          const unpinned = conversations.filter(c => !c.pinned)
          const hasBoth  = pinned.length > 0 && unpinned.length > 0

          function renderLink(c) {
            return (
              <Link
                key={c.id}
                data-fm-entity="chat-session"
                data-fm-entity-id={c.id}
                data-fm-entity-label={c.title}
                to={`/chat/${c.id}`}
                className={`group relative block pl-3 pr-2 py-2 rounded-lg text-sm transition-colors ${
                  activeId === c.id
                    ? 'bg-white/[0.06] text-white'
                    : 'text-[color:var(--color-text-secondary)] hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                <div className="flex items-center gap-1.5 pr-14">
                  {c.pinned ? (
                    <Pin size={11} className="text-[color:var(--color-creator)] flex-shrink-0 -rotate-45" />
                  ) : null}
                  <div className="truncate">{c.title}</div>
                </div>
                <div className="text-[11px] text-[color:var(--color-text-tertiary)] mt-0.5">{relativeDate(c.updatedAt)}</div>
                <div className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5">
                  <button
                    onClick={(e) => togglePin(e, c)}
                    className="p-1 rounded-lg text-[color:var(--color-text-tertiary)] hover:text-white hover:bg-white/[0.08]"
                    aria-label={c.pinned ? 'Unpin conversation' : 'Pin conversation'}
                    title={c.pinned ? 'Unpin' : 'Pin to top'}
                  >
                    {c.pinned ? <PinOff size={12} /> : <Pin size={12} />}
                  </button>
                  <button
                    onClick={(e) => askDelete(e, c)}
                    className="p-1 rounded-lg text-[color:var(--color-text-tertiary)] hover:text-rose-300 hover:bg-rose-500/10"
                    aria-label="Delete conversation"
                    title="Delete conversation"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </Link>
            )
          }

          return (
            <>
              {hasBoth && (
                <div className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--color-text-tertiary)] opacity-50">
                  Pinned
                </div>
              )}
              {pinned.map(renderLink)}
              {hasBoth && (
                <div className="px-2 pt-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--color-text-tertiary)] opacity-50">
                  Other
                </div>
              )}
              {unpinned.map(renderLink)}
            </>
          )
        })()}
      </div>
    </aside>
  )
}

// Custom drop-UP picker — native <select> can't be forced to open upward,
// and the chat composer sits at the bottom of the viewport, so options are
// always rendered above the trigger.
function ModelPicker({ value, options, disabled, onChange }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    function onDoc(e) { if (!ref.current?.contains(e.target)) setOpen(false) }
    function onKey(e) { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const isEmpty = options.length === 0

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => !disabled && !isEmpty && setOpen((v) => !v)}
        disabled={disabled || isEmpty}
        className="inline-flex items-center gap-1.5 px-3 h-10 rounded-lg border border-[color:var(--color-border-subtle)] bg-[color:var(--color-bg-input)] text-xs text-white/85 hover:bg-white/[0.06] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        title={isEmpty ? 'No models discovered — pull one with `docker exec ollama ollama pull …`' : 'Model used for the next message'}
      >
        <Sparkles size={11} className="text-[color:var(--color-text-tertiary)] flex-shrink-0" />
        <span className="truncate max-w-[200px]">{value}</span>
        <ChevronUp size={11} className={`flex-shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && !isEmpty ? (
        <div
          role="listbox"
          className="absolute left-0 bottom-full mb-1 z-30 min-w-[200px] max-h-[240px] overflow-auto rounded-lg border border-white/10 py-1"
          style={{
            background: 'linear-gradient(160deg, rgba(15,17,28,0.96) 0%, rgba(8,10,18,0.98) 100%)',
            backdropFilter: 'blur(40px) saturate(180%)',
            WebkitBackdropFilter: 'blur(40px) saturate(180%)',
            boxShadow: '0 12px 32px rgba(0,0,0,0.55), inset 0 1px 0 var(--color-bg-glass-strong)',
          }}
        >
          {options.map((m) => {
            const active = m === value
            return (
              <button
                key={m}
                onClick={() => { onChange(m); setOpen(false) }}
                className={`w-full px-3 py-1.5 text-xs text-left flex items-center gap-2 hover:bg-white/[0.06] transition-colors ${
                  active ? 'text-[color:var(--color-creator)]' : 'text-white/85'
                }`}
              >
                <Check size={11} className={active ? 'opacity-100' : 'opacity-0'} />
                <span className="truncate">{m}</span>
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

function Composer({
  onSend, onStop, disabled, busy, voicePlaying, replayAvailable,
  // conversational voice
  convActive, convState, convInterim, onConvToggle,
}) {
  const [text, setText] = useState('')

  // Pick up pre-fill from Smart Paste "Chat about this"
  useEffect(() => {
    const prefill = sessionStorage.getItem('fm.chat.prefill')
    if (prefill) {
      setText(prefill)
      sessionStorage.removeItem('fm.chat.prefill')
    }
  }, [])

  const [model, setModel] = useState(OLLAMA_CONFIG.model)
  const [voiceOn,           setVoiceOn]           = useState(VOICE_CONFIG.enabled)
  const [voiceSettingsOpen, setVoiceSettingsOpen] = useState(false)
  const [wakeWordOn,        setWakeWordOn]        = useState(WAKE_WORD_CONFIG.enabled)
  const voiceSettingsBtnRef = useRef(null)
  const [availableModels, setAvailableModels] = useState([])
  const [allTools,    setAllTools]    = useState([])
  const [toolQuery,   setToolQuery]   = useState('')
  const [pickerOpen,  setPickerOpen]  = useState(false)
  const [pickerIdx,   setPickerIdx]   = useState(0)
  const [pinnedTools, setPinnedTools] = useState([])
  const ref = useRef(null)

  // Local Whisper STT — same pipeline as QuickChatLauncher, hook-shared.
  const mic = useMicTranscription({
    getDraft: () => text,
    setDraft: setText,
  })

  // Discover what's pulled in Ollama so the user can swap models per-message.
  // Re-fetches when the disabled state flips (i.e. when Ollama gets toggled on).
  useEffect(() => {
    if (disabled) return
    let cancelled = false
    fetch('/api/ollama/api/tags')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled) return
        const names = (json?.models || []).map((m) => m.name).sort()
        setAvailableModels(names)
      })
      .catch(() => { /* offline — picker shows just the configured model */ })
    return () => { cancelled = true }
  }, [disabled])

  // Load tool catalog once on mount so the # picker has data immediately.
  useEffect(() => { setAllTools(localMCPStorage.listTools()) }, [])

  function onChangeModel(name) {
    setOllamaModel(name, { explicit: true })
    setModel(name)
  }

  // ── Tool picker helpers ────────────────────────────────────────────────────

  function selectTool(tool) {
    const el     = ref.current
    const cursor = el?.selectionStart ?? text.length
    const before = text.slice(0, cursor)
    const after  = text.slice(cursor)
    setText(before.replace(/#\w*$/, '') + after)
    setPinnedTools((prev) => prev.find((t) => t.id === tool.id) ? prev : [...prev, tool])
    setPickerOpen(false)
    setToolQuery('')
    setTimeout(() => ref.current?.focus(), 0)
  }

  function removePinnedTool(toolId) {
    setPinnedTools((prev) => prev.filter((t) => t.id !== toolId))
  }

  function submit() {
    const t = text.trim()
    if (!t || busy) return
    if (mic.listening) mic.cancelMic()
    onSend(t, pinnedTools.map((pt) => pt.id))
    setText('')
    setPinnedTools([])
    mic.rebase('')
  }

  function onKey(e) {
    if (pickerOpen) {
      if (e.key === 'ArrowDown')  { e.preventDefault(); setPickerIdx((i) => i + 1); return }
      if (e.key === 'ArrowUp')    { e.preventDefault(); setPickerIdx((i) => Math.max(i - 1, 0)); return }
      if (e.key === 'Enter') {
        const q = toolQuery.toLowerCase()
        const filtered = allTools
          .filter((t) => !q || t.toolName.toLowerCase().includes(q) || t.displayName.toLowerCase().includes(q))
          .slice(0, 9)
        const tool = filtered[pickerIdx]
        if (tool) { e.preventDefault(); selectTool(tool); return }
      }
      if (e.key === 'Escape') { e.preventDefault(); setPickerOpen(false); return }
    }
    // Enter sends, Shift+Enter inserts a newline.
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      submit()
    }
  }

  useEffect(() => { ref.current?.focus() }, [])

  return (
    <div className="p-4">
      {mic.error ? (
        <p className="mb-2 text-[11px] text-amber-300/80">{mic.error}</p>
      ) : null}
      <div className="relative">
        {/* Tool picker dropdown — floats above the input box */}
        {pickerOpen && (
          <ToolMentionPicker
            tools={allTools}
            query={toolQuery}
            activeIdx={pickerIdx}
            onSelect={selectTool}
          />
        )}
        {/* Gradient glow behind the input */}
        <div
          className="absolute -inset-2 rounded-xl blur-2xl pointer-events-none"
          style={{
            background: 'radial-gradient(ellipse 80% 60% at 50% 80%, rgba(99,102,241,0.28) 0%, rgba(217,70,239,0.18) 45%, transparent 75%)',
            opacity: 0.85,
          }}
        />
        {/* Unified input box — textarea + toolbar inside one glass container */}
        <div className="relative glass-input p-0 flex flex-col focus-within:border-[color:var(--color-border-strong)] transition-colors" style={{ background: 'rgba(6,8,16,0.82)' }}>
          {/* Pinned tool chips */}
          {pinnedTools.length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-3.5 pt-2.5">
              {pinnedTools.map((tool) => (
                <div
                  key={tool.id}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-500/25 text-[11px] text-indigo-300"
                >
                  <Hash size={9} className="flex-shrink-0" />
                  <span className="font-medium">{tool.toolName}</span>
                  <button
                    onClick={() => removePinnedTool(tool.id)}
                    className="ml-0.5 text-indigo-300/50 hover:text-indigo-200 transition-colors"
                    aria-label={`Remove ${tool.toolName}`}
                  >
                    <X size={9} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <textarea
            ref={ref}
            value={text}
            onChange={(e) => {
              const val = e.target.value
              setText(val)
              mic.rebase(val)
              const cursor = e.target.selectionStart ?? val.length
              const before = val.slice(0, cursor)
              const match  = before.match(/#(\w*)$/)
              if (match) {
                // Refresh catalog on every open so newly-connected integrations
                // appear without requiring a page reload.
                setAllTools(localMCPStorage.listTools())
                setToolQuery(match[1].toLowerCase())
                setPickerOpen(true)
                setPickerIdx(0)
              } else {
                setPickerOpen(false)
                setToolQuery('')
              }
            }}
            onKeyDown={onKey}
            placeholder={
              disabled ? 'Enable Ollama in the gear menu to chat.'
              : mic.listening ? 'Listening… click mic again to transcribe'
              : mic.transcribing ? 'Refining transcript with Whisper…'
              : pinnedTools.length
                ? `Message with ${pinnedTools.map((t) => '#' + t.toolName).join(', ')} pinned…`
                : 'Ask anything… type # to pin a tool (Enter to send, Shift+Enter for newline)'
            }
            disabled={disabled}
            rows={4}
            className="w-full bg-transparent text-sm resize-none disabled:opacity-50 px-3.5 pt-3.5 pb-2 outline-none placeholder:text-white/25"
          />
          {/* Toolbar row */}
          <div className="flex items-center justify-between gap-2 px-3 pb-3 pt-1">
            <ModelPicker
              value={model}
              options={availableModels}
              disabled={disabled}
              onChange={onChangeModel}
            />
            <div className="flex items-center gap-2 flex-shrink-0">
              {/* Mic transcription button only */}
              {mic.supported ? (
                <button
                  onClick={mic.toggleMic}
                  disabled={disabled || busy || mic.transcribing}
                  className={`h-10 w-10 flex items-center justify-center rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                    mic.listening
                      ? 'bg-rose-500/25 text-rose-200 hover:bg-rose-500/35'
                      : 'text-white/50 hover:text-white hover:bg-white/[0.08]'
                  }`}
                  aria-label={mic.listening ? 'Stop dictation' : 'Start dictation'}
                  title={mic.listening ? 'Stop dictation' : 'Speak to type (local Whisper)'}
                >
                  {mic.listening ? (
                    <span className="relative inline-flex">
                      <Mic size={14} />
                      <span className="absolute -inset-1 rounded-full bg-rose-400/40 animate-ping" />
                    </span>
                  ) : mic.transcribing ? (
                    <LoadingSpinner size="sm" />
                  ) : (
                    <Mic size={14} />
                  )}
                </button>
              ) : (
                <button
                  disabled
                  className="h-10 w-10 flex items-center justify-center rounded-lg text-white/30 cursor-not-allowed"
                  aria-label="Mic unavailable"
                  title="This browser doesn't support MediaRecorder"
                >
                  <MicOff size={14} />
                </button>
              )}
              {busy || voicePlaying ? (
                <button
                  onClick={onStop}
                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium text-rose-100 bg-rose-500/25 hover:bg-rose-500/35 transition-colors"
                  title={busy ? 'Stop generating (Esc)' : 'Stop voice (Esc)'}
                  aria-label="Stop"
                >
                  <Square size={13} fill="currentColor" />
                  Stop
                </button>
              ) : (
                <Button
                  variant="primary"
                  size="md"
                  icon={Send}
                  onClick={submit}
                  disabled={disabled || !text.trim()}
                  className="h-10 w-10 p-0 aspect-square"
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function CitedDocsHint({ retrieved }) {
  if (!retrieved || retrieved.length === 0) return null
  return (
    <div className="text-[11px] text-[color:var(--color-text-tertiary)] mb-3 inline-flex items-center gap-2 flex-wrap">
      <Sparkles size={11} /> Grounded in:
      {retrieved.map((r) => (
        <Link
          key={r.meta.id}
          to={`/documents/${r.meta.id}`}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-white/10 bg-white/[0.03] hover:bg-white/[0.06] text-white/80"
        >
          <FileText size={10} /> {r.meta.title.slice(0, 40)}
        </Link>
      ))}
    </div>
  )
}

// ── Navigate-action guard constants — exported for unit tests ─────────────────
// Navigate only fires when the user's message contains an explicit nav verb.
// Expanded to include "open up", "head to", "bring up", "pull up" vs the
// earlier in-component version.
export const NAV_VERB_RE = /\b(take me to|go to|open(?: up)?|show me|navigate to|jump to|switch to|let'?s go to|head to|bring up|pull up)\b/i

// A question starter (with optional leading discourse marker) marks the turn
// as informational — block navigate even if the model fires one. Supports
// "so is today X?", "well, when is X?" etc. via the optional filler prefix.
export const FACTUAL_LOOKUP_RE = /^(?:(?:so|but|and|well|then|okay|ok|actually|right|now|hey|also|hmm|hm|yeah)\s+)?(when|what|who|where|how|why|which|is|are|was|were|does|do|did|will|can|could|should|would)\b/i

export default function Chat() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const confirm = useConfirm()
  const {
    isMemoryDismissed, isFollowing,
    createConversation, updateConversation, deleteConversation, addChatMessage, patchChatMessage,
    conversationById, chatMessagesFor,
    addMemory, addUserTopic,
    recentSearches,
  } = useStore()
  // Selector subscriptions — stable references so useMemo deps don't invalidate
  // on unrelated store writes (e.g. a new save doesn't invalidate [documents]).
  const documents        = useStoreSelector(s => s.documents)
  const documentContents = useStoreSelector(s => s.documentContents)
  const folders          = useStoreSelector(s => s.folders)
  const manualContent    = useStoreSelector(s => s.manualContent)
  const saves            = useStoreSelector(s => s.saves)
  const memoryEntries    = useStoreSelector(s => s.memoryEntries)
  const userTopics       = useStoreSelector(s => s.userTopics)
  const userNotes        = useStoreSelector(s => s.userNotes)
  const { seedMemory, topics: seedTopics, contentById } = useSeed()

  const conversation = id ? conversationById(id) : null
  const messages = id ? chatMessagesFor(id) : []
  const allDocs = useMemo(() => Object.values(documents || {}), [documents])
  const allUserTopics = useMemo(() => Object.values(userTopics || {}), [userTopics])
  const starterSearches = useMemo(() => recentSearches(6), [recentSearches])

  // Pre-built context arrays — memoized so handleSend re-uses the cached value
  // instead of rebuilding on every chat submission. Only recomputes when the
  // underlying slice actually changes (thanks to selector-stable references).
  const allMemory = useMemo(() => [
    ...(seedMemory || []).filter((m) => !isMemoryDismissed(m.id)),
    ...Object.values(memoryEntries || {}).filter((m) => m.forgotten !== true),
  ], [seedMemory, memoryEntries, isMemoryDismissed])

  const allTopics = useMemo(() => [
    ...(seedTopics || []).map((t) => ({
      id: t.id, name: t.name, slug: t.slug,
      summary: t.summary || t.description, isUser: false, followed: isFollowing(t.id),
    })),
    ...Object.values(userTopics || {}).map((t) => ({
      id: t.id, name: t.name, slug: t.slug, summary: t.summary, isUser: true, followed: !!t.followed,
    })),
  ], [seedTopics, userTopics, isFollowing])
  const starterSignals = useMemo(() => localSignalsStorage.listSignals(), [])

  // Normalized pool of non-document saved content for retrieval scoring.
  // Includes manually added URLs and bookmarked items (saves with stored snapshots).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const contentPool = useMemo(() => {
    const pool = []
    const seenIds = new Set()
    for (const entry of Object.values(manualContent || {})) {
      const it = entry.item
      if (!it?.id || seenIds.has(it.id)) continue
      seenIds.add(it.id)
      pool.push({ id: it.id, title: it.title || '', summary: it.summary || it.excerpt || '', url: it.url || null, type: it.type || 'article', _kind: 'content' })
    }
    for (const [sid, entry] of Object.entries(saves || {})) {
      if (seenIds.has(sid)) continue
      seenIds.add(sid)
      const it = entry.item || contentById?.(sid) || null
      if (!it) continue
      pool.push({ id: it.id || sid, title: it.title || '', summary: it.summary || it.excerpt || '', url: it.url || null, type: it.type || 'article', _kind: 'content' })
    }
    return pool
  }, [manualContent, saves]) // contentById is stable seed data — safe to omit

  const searchablePool = useMemo(() => [...allDocs, ...contentPool], [allDocs, contentPool])

  const [streamingText, setStreamingText] = useState('')
  const [busy, setBusy] = useState(false)
  const [retrievedHint, setRetrievedHint] = useState([])
  const [editingTitle, setEditingTitle] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  // Track whether ElevenLabs TTS is currently speaking — drives the Stop
  // button and Esc hotkey when there's no active stream but voice is alive.
  const [voicePlaying, setVoicePlaying] = useState(false)
  useEffect(() => subscribeVoicePlaying(setVoicePlaying), [])
  const [replayAvailable, setReplayAvailable] = useState(false)
  useEffect(() => subscribeReplayAvailable(setReplayAvailable), [])
  const [suggestions, setSuggestions] = useState(null)
  // Ref so the action handler can read the latest assistant text without stale closure
  const latestAssistantRef = useRef('')
  const abortRef = useRef(null)
  const scrollRef = useRef(null)

  const [agentSteps, setAgentSteps] = useState([])
  const [pendingApproval, setPendingApproval] = useState(null)
  const approvalResolveRef = useRef(null)
  const [actionQueue, setActionQueue] = useState([])

  // Daemon (Docker MCP) tools — loaded once on mount, refreshed lazily
  const [daemonMCPTools, setDaemonMCPTools] = useState([])
  const daemonToolMapRef = useRef(new Map())
  useEffect(() => {
    fetchDaemonTools().then((tools) => {
      setDaemonMCPTools(tools)
      daemonToolMapRef.current = buildDaemonToolMap(tools)
    }).catch(() => {})
  }, [])

  // Probe Ollama on mount (and whenever enabled flips) so we can surface a
  // helpful banner early rather than waiting for a send to fail.
  // 'ok' | 'no-instance' | 'no-model' | 'disabled' | null (probing)
  const [ollamaProbe, setOllamaProbe] = useState(null)
  useEffect(() => {
    if (!OLLAMA_CONFIG.enabled) { setOllamaProbe('disabled'); return }
    setOllamaProbe(null) // probing
    probeOllama().then(setOllamaProbe).catch(() => setOllamaProbe('no-instance'))
  }, []) // run once on mount; re-runs if user reloads after toggling

  function onApproveHandler() {
    approvalResolveRef.current?.approve()
    approvalResolveRef.current = null
    setPendingApproval(null)
  }

  function onDenyHandler() {
    approvalResolveRef.current?.deny()
    approvalResolveRef.current = null
    setPendingApproval(null)
  }

  // Single-shot interrupt — cancels the in-flight Ollama stream (whatever
  // text was generated so far stays in the chat) and silences any TTS.
  function stopAll() {
    if (abortRef.current) {
      try { abortRef.current.abort() } catch {}
      abortRef.current = null
    }
    stopVoice()
  }

  // ── Conversational voice mode ────────────────────────────────────────────
  // Keep a stable ref to handleSend so the hook doesn't re-create its onSend
  // callback on every render (handleSend captures the component closure).
  const handleSendRef = useRef(null)
  // Ref is assigned later, after handleSend is defined.

  const {
    isActive:          convActive,
    convState,
    interimTranscript: convInterim,
    toggle:            toggleConv,
  } = useConversationalVoice(handleSendRef, stopAll)

  // Esc hotkey at the chat root — only active while there's actually
  // something to stop. Doesn't interfere with the textarea otherwise.
  useEffect(() => {
    if (!busy && !voicePlaying) return
    function onKey(e) { if (e.key === 'Escape') stopAll() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, voicePlaying])

  // Sync the title draft whenever the active conversation changes (or its
  // title changes externally — e.g. when the auto-title from the first message
  // lands).
  useEffect(() => {
    setTitleDraft(conversation?.title || '')
    setEditingTitle(false)
  }, [conversation?.id, conversation?.title])

  function commitTitle() {
    if (!conversation) { setEditingTitle(false); return }
    const next = titleDraft.trim()
    if (!next) { setTitleDraft(conversation.title); setEditingTitle(false); return }
    if (next !== conversation.title) updateConversation(conversation.id, { title: next })
    setEditingTitle(false)
  }

  // Reset visible streaming state when switching conversation. Crucially we
  // DON'T abort the in-flight request here — when handleSend auto-creates a
  // conversation it triggers an id change milliseconds after kicking off the
  // stream, and aborting it would cancel the answer we just asked for. Any
  // in-flight stream finishes and writes to the conversation it started in.
  useEffect(() => {
    setStreamingText('')
    setRetrievedHint([])
    setActionQueue([])
    // Only clear `busy` if the stream was tied to the previous conversation;
    // when we auto-navigate to a new convo mid-send, busy should stay true.
  }, [id])

  // Abort any in-flight stream only when the Chat view unmounts (e.g. user
  // navigates to a different page). Same-page id changes do NOT abort.
  useEffect(() => () => abortRef.current?.abort(), [])

  // Auto-scroll on new messages or streamed text
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages.length, streamingText])

  function newConversation() {
    abortRef.current?.abort()
    const conv = createConversation()
    navigate(`/chat/${conv.id}`)
  }

  async function askDelete() {
    if (!conversation) return
    const ok = await confirm({
      title: `Delete "${conversation.title}"?`,
      message: 'This deletes the conversation and all its messages.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (ok) {
      deleteConversation(conversation.id)
      navigate('/chat')
    }
  }

  // ── FlowAgent action parser ─────────────────────────────────────────────────
  // Parses <fm-action> blocks from the AI reply WITHOUT executing them.
  // Returns { displayText, actions } — callers route actions through the
  // permission gate before committing them to the store.
  // navigate is NO LONGER executed here — it is queued so the outer keyword
  // gate can apply NAV_VERB_RE and FACTUAL_LOOKUP_RE before honoring it.
  function parseAssistantActions(rawText) {
    const re = /[<\[(]\s*fm-action\s*[>\])]([\s\S]*?)[<\[(]\s*\/\s*fm-action\s*[>\])]/gi
    const actions = []
    let foundAddTopic = false
    let m
    while ((m = re.exec(rawText)) !== null) {
      let action
      try { action = JSON.parse(m[1].trim()) } catch { continue }
      if (action.type === 'add_topic' && action.name) {
        foundAddTopic = true
        actions.push({ type: 'add_topic', name: String(action.name).trim(), summary: action.summary ? String(action.summary).trim() : 'Added via FlowAgent AI.' })
      } else if (action.type === 'save_memory' && action.content) {
        actions.push({ type: 'save_memory', content: String(action.content).trim(), category: action.category || 'research_note' })
      } else if (action.type === 'navigate' && action.path) {
        // Queue the navigate — the outer gate (NAV_VERB_RE + FACTUAL_LOOKUP_RE)
        // decides whether to honor it based on the user's actual message.
        actions.push({ type: 'navigate', path: String(action.path) })
      }
    }
    // Fallback: model verbally confirmed a topic without emitting the fm-action block
    if (!foundAddTopic) {
      const m1 = rawText.match(/[Ii]['']ve (?:created|added) (?:a new topic[:\s]+)["""'']([^"""'']+)["""'']/i)
      const m2 = rawText.match(/[Ii]['']ve (?:created|added) (?:the )["""'']([^"""'']+)["""''] topic/i)
      const topicName = (m1?.[1] || m2?.[1] || '').trim()
      if (topicName) actions.push({ type: 'add_topic', name: topicName, summary: 'Added via FlowAgent AI.' })
    }
    // Strip fm-action blocks AND false "Done — I've added/saved..." confirmation
    // claims from the display. The small model hallucinates these confirmations
    // even when no action block was emitted, so we always strip them — if a
    // real action was queued, the permission gate UI surfaces it below.
    let displayText = rawText
      // Strip properly-closed <fm-action>...</fm-action> blocks
      .replace(/<fm-action>[\s\S]*?<\/fm-action>/gi, '')
      // Strip UNCLOSED <fm-action> blocks (model forgot the closing tag —
      // typically a hallucinated action type like "search_flights").
      .replace(/<fm-action>[^\n<]*/gi, '')
      .replace(/^\s*Done\s*.{0,6}I.{0,2}ve (?:added|created|saved|updated|noted)\b[^\n]*/gim, '')
      .replace(/^\s*The new topic is now available[^\n]*/gim, '')
      .replace(/^\s*I.{0,2}ve (?:added|created|saved|noted) (?:a new topic|the fact|that)[^\n]*/gim, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim()

    if (!displayText && actions.length > 0) {
      displayText = '_Waiting for your approval — see below._'
    } else if (!displayText) {
      // Model produced only hallucinated confirmations with no real content
      displayText = '_(no response — try rephrasing your question)_'
    }

    return { displayText, actions }
  }

  function handleActionAllow() {
    const action = actionQueue[0]
    if (!action) return
    if (action.type === 'add_topic') {
      addUserTopic({ name: action.name, summary: action.summary, source: 'chat-ai', query: action.name })
    } else if (action.type === 'save_memory') {
      addMemory({ category: action.category, content: action.content, source: 'chat-ai' })
    }
    setActionQueue((q) => q.slice(1))
  }

  function handleActionDeny() {
    setActionQueue((q) => q.slice(1))
  }

  // Keep conversational voice ref current on every render so the hook's
  // onSend callback always calls the latest closure.
  // This assignment runs before handleSend body, but the ref is only
  // read asynchronously so the value is always up-to-date by then.

  async function handleSend(text, pinnedToolIds = [], { onToken, onStreamEnd } = {}) {
    // Unlock Web Audio Context while still in the user-gesture frame so TTS
    // can play even if the AI reply arrives several seconds later.
    unlockAudio()
    let convId = id
    // Auto-create conversation on first message
    if (!convId) {
      const conv = createConversation()
      convId = conv.id
      navigate(`/chat/${conv.id}`, { replace: true })
    }
    addChatMessage(convId, { role: 'user', content: text })

    // ── /about command — explains the current page ────────────────────────────
    const isAboutCommand = text.trim() === '/about' || /^explain\s+this\s+page$/i.test(text.trim())
    if (isAboutCommand) {
      const aboutRc = getCurrentRouteContext()
      const aboutSystem = `You are FlowAI, the resident expert on the FlowAgent app.
The user wants you to explain the current page.
${aboutRc ? `They are on: ${aboutRc.viewName} (${aboutRc.pathname}).` : ''}
Use the CURRENT PAGE block in your context window. Cover in under 200 words:
1. What this page does
2. What the user can do here right now
3. Related features worth knowing
4. Any gotchas or limitations
Be concrete, not generic. Reference the actual feature name.`

      setBusy(true)
      const msgId = crypto.randomUUID()
      addChatMessage(convId, {
        id: msgId, role: 'assistant', content: '',
        streaming: true, streamDone: false,
      })

      try {
        let reply = ''
        for await (const chunk of streamChat(
          [
            { role: 'system', content: aboutSystem },
            { role: 'user', content: 'Explain this page.' },
          ],
          { model },
        )) {
          reply += chunk
          patchChatMessage(convId, msgId, { content: reply })
        }
        patchChatMessage(convId, msgId, { content: reply, streaming: false, streamDone: true })
      } catch (err) {
        patchChatMessage(convId, msgId, {
          content: 'Sorry, I could not explain this page right now.',
          streaming: false, streamDone: true,
        })
      } finally {
        setBusy(false)
      }
      return
    }
    // ── End /about command ────────────────────────────────────────────────────

    // ── Media generation commands ─────────────────────────────────────────────
    const imgMatch = text.match(/^#generate-image\s+(.+)/is)
    const vidMatch = text.match(/^#generate-video\s+(.+)/is)

    if (imgMatch || vidMatch) {
      const isImage = Boolean(imgMatch)
      const prompt  = (imgMatch?.[1] ?? vidMatch?.[1]).trim()
      const msgId   = crypto.randomUUID()

      addChatMessage(convId, {
        id: msgId,
        role: 'assistant',
        content: '',
        generationType: isImage ? 'image' : 'video',
        generationStatus: 'generating',
        generationJobId: null,
        generationThumbnail: null,
        generationError: null,
      })

      setBusy(true)
      try {
        let job
        if (isImage) {
          job = await generateImage({
            prompt,
            model: 'black-forest-labs/FLUX.1-schnell',
            width: 1024, height: 1024,
          })
        } else {
          job = await generateVideo({
            prompt,
            sourceImageUrl: null,
            model: 'fal-ai/wan/v2.1/1.3b/text-to-video',
            mode: 'text-to-video',
          })
          // Wait for terminal state via SSE push updates instead of polling.
          if (job.status === 'generating' || job.status === 'queued') {
            const ctrl = new AbortController()
            await new Promise((resolve) => {
              subscribeJobEvents(job.id, (updated) => {
                if (updated && (updated.status === 'done' || updated.status === 'error' || updated.status === 'cancelled')) {
                  job = updated
                  ctrl.abort()
                  resolve()
                }
              }, ctrl.signal)
            })
          }
        }

        patchChatMessage(convId, msgId, {
          generationStatus: job?.status === 'done' ? 'done' : 'error',
          generationJobId: job?.id ?? null,
          generationThumbnail: job?.thumbnailUrl ?? null,
          generationError: job?.error ?? null,
        })

        if (job?.status === 'done') {
          window.dispatchEvent(new CustomEvent('flow-create:open', {
            detail: { tab: isImage ? 'image' : 'video', jobId: job.id }
          }))
        }
      } catch (err) {
        patchChatMessage(convId, msgId, {
          generationStatus: 'error',
          generationError: err.message ?? String(err),
        })
      } finally {
        setBusy(false)
        abortRef.current = null
      }
      return // bypass Ollama
    }
    // ── (end media generation commands) ─────────────────────────────────────────

    // Classify intent first — skip retrieval entirely for casual chat so the
    // model never responds to "hey" with retrieval-failure language.
    const intent = classifyIntent(text)

    // Upgrade to tool_use when the message explicitly names a connected tool
    // (e.g. "Use generate-video-from-script with script=…"). classifyIntent
    // pattern-matches on action phrases only; it can't know what tools exist.
    // Guard: long messages (>60 words) are never agent-loop tasks — tool-use
    // commands are short action phrases; long analytical/diagnostic prompts may
    // coincidentally contain integration keywords and must not be rerouted.
    // Exception: explicit Docker video/code phrases are always tool_use.
    const DOCKER_EXPLICIT = /\b(generate|create|make|produce)\s+(?:a\s+)?(?:short\s+)?video\b|\brun\s+(?:this\s+)?(?:python|script|code)\b|\bexecute\s+(?:this\s+)?(?:code|script)\b/i
    const resolvedIntent = (() => {
      const wordCount = text.split(/\s+/).filter(Boolean).length
      // Work that needs more than one pass belongs in the agent loop whether or
      // not it names a tool — and length must not disqualify it. The 60-word
      // guard below exists because long analytical prompts can *coincidentally*
      // contain an integration keyword; a request that explicitly describes
      // sequenced or repeated work is not a coincidence, so it is checked first.
      if (looksMultiStep(text)) return 'tool_use'
      if (wordCount > 60 && !DOCKER_EXPLICIT.test(text)) return 'task_request'
      if (intent === 'tool_use') return 'tool_use'
      const msgLower = text.toLowerCase()
      const hasToolName = localMCPStorage.listTools().some(
        (t) => t.toolName && msgLower.includes(t.toolName.toLowerCase()),
      )
      return hasToolName ? 'tool_use' : intent
    })()

    // Create the abort controller early — shared across pipeline retrieval and
    // the Ollama stream so Esc / Stop cancels both at once.
    const ctrl = new AbortController()
    abortRef.current = ctrl

    // ── Retrieval ─────────────────────────────────────────────────────────────
    // Try the flow-ai hybrid pipeline first (semantic + keyword + multi-signal
    // reranking). Falls back to keyword-only when Ollama is off, the pipeline
    // errors, or it finds nothing above the relevance threshold.
    // Clear suggestions from the previous last assistant message so they don't
    // linger once the user has moved on to a new query.
    const prevMessages = chatMessagesFor(convId || id)
    const prevLast = prevMessages.length ? prevMessages[prevMessages.length - 1] : null
    if (prevLast?.role === 'assistant' && prevLast?.followUpSuggestions) {
      patchChatMessage(convId || id, prevLast.id, { followUpSuggestions: null })
    }
    setSuggestions(null)
    latestAssistantRef.current = ''

    // ── Agent loop (tool_use intent) ────────────────────────────────────────
    if (resolvedIntent === 'tool_use') {
      const agentMemory = [
        ...(seedMemory || []).filter((m) => !isMemoryDismissed(m.id)),
        ...Object.values(memoryEntries || {}),
      ]
        .filter((m) => (m.status || 'active') === 'active' && m.content)
        .map((m) => ({ category: String(m.category || 'note'), content: String(m.content) }))

      setBusy(true)
      setAgentSteps([])
      setPendingApproval(null)

      const onAgentEvent = (event) => {
        if (event.type === 'awaiting_approval') {
          setPendingApproval(event.pendingApproval)
          approvalResolveRef.current = { approve: event.approve, deny: event.deny }
          return
        }
        setAgentSteps((prev) => [...prev, event])
      }

      try {
        const { steps, finalAnswer } = await runAgentLoop(text, {
          ctrl,
          memoryContext: agentMemory,
          pinnedToolIds,
          onEvent: onAgentEvent,
        })
        addChatMessage(convId, { role: 'assistant', content: finalAnswer, agentSteps: steps })
      } finally {
        setBusy(false)
        setPendingApproval(null)
        approvalResolveRef.current = null
        abortRef.current = null
      }
      return
    }
    // ── Normal retrieval path continues ─────────────────────────────────────

    let pipelineResult = null
    let retrieved = []

    if (resolvedIntent !== 'casual_chat') {
      pipelineResult = await retrieveWithPipeline(
        {
          query:            text,
          documents,
          documentContents,
          memoryEntries,
          saves,
          views:            {},           // TODO: wire useStore.views when available
          userTopics,
          seedTopics,
          signals:          localSignalsStorage.listSignals(),
          userNotes,
        },
        ctrl.signal,
      )

      if (pipelineResult) {
        // Map the doc/save results to the { meta, snippet } shape that CitedDocsHint
        // and the addChatMessage context block expect.
        retrieved = pipelineResult.legacyRetrieved.map((r) => ({
          meta: { id: r.id, title: r.title },
          snippet: r.snippet,
        }))
      } else {
        // Keyword-only fallback — used when Ollama is off or pipeline returned nothing.
        retrieved = retrieveDocuments(text, searchablePool, documentContents, 7)
      }
    }

    setRetrievedHint(retrieved)
    // allMemory and allTopics are memoized at the component level — reuse the cached values.
    // Per-item notes — flatten the userNotes map and resolve each itemId
    // back to a display title so the model knows what the note is about.
    // Falls back to the raw id when no item is found (deleted seeds, etc).
    const allNotes = []
    for (const [itemId, raw] of Object.entries(userNotes || {})) {
      const entries = Array.isArray(raw) ? raw : (raw?.content ? [raw] : [])
      if (entries.length === 0) continue
      const item = (contentById && contentById(itemId)) || documents?.[itemId] || null
      const title = item?.title || `item ${itemId}`
      const type = item?.type || ''
      for (const n of entries) {
        if (n?.content && String(n.content).trim()) {
          allNotes.push({ title, type, content: n.content })
        }
      }
    }
    // Compute allRecent BEFORE buildSystemMessage so we can pass recentMessages
    const allRecent = chatMessagesFor(convId) // includes the user msg we just added
    const rc = getCurrentRouteContext()
    const productKnowledge = buildProductKnowledgeBlock(rc)
    const systemMessage = buildSystemMessage(
      retrieved, text, allMemory, allTopics, allNotes, resolvedIntent, folders,
      pipelineResult?.contextText ?? null,
      allDocs,
      allRecent.slice(-4, -1),
      rc,
      productKnowledge,
    )

    // Construct the message array for Ollama: system + recent history + new user msg.
    // Cap history at MAX_HISTORY to keep total prompt within small-model context windows
    // (~4k tokens). The system message alone can be 2–3k tokens (memory, topics, docs,
    // excerpts), so we only have room for the last few turns of dialogue.
    const MAX_HISTORY = 12 // 6 user+assistant pairs
    const recent = allRecent.length > MAX_HISTORY ? allRecent.slice(-MAX_HISTORY) : allRecent
    // ── Media generation tools (Higgsfield) ──────────────────────────────────
    const providerStatus = await getProviderStatus()
    const higgsfieldOk = providerStatus.higgsfield
    const mediaTools = []
    if (higgsfieldOk) {
      mediaTools.push({ toolName: 'generate_image', description: 'Generate an image from a text prompt using Higgsfield AI. Args: prompt (string, required).' })
      mediaTools.push({ toolName: 'generate_video', description: 'Generate a short video clip from a text prompt using Higgsfield AI. Args: prompt (string, required).' })
    }

    // Local document tools — always available, no external service required.
    const localGenTools = [
      { toolName: 'generate_pdf', description: 'Create a downloadable PDF document for the user. Args: title (string, required), sections (array of { heading, body } objects, required). Use whenever the user asks for a PDF, report, brief, or document export.' },
    ]

    // Build custom handlers so processToolCalls can invoke media generation
    const customHandlers = new Map()
    if (higgsfieldOk) {
      customHandlers.set('generate_image', async (args) => {
        const imgPrompt = args.prompt ?? args.text ?? ''
        if (!imgPrompt) return { success: false, error: 'No prompt provided' }
        const imgMsgId = crypto.randomUUID()
        addChatMessage(convId, {
          id: imgMsgId, role: 'assistant', content: '',
          generationType: 'image', generationStatus: 'generating',
          generationJobId: null, generationThumbnail: null, generationError: null,
        })
        try {
          const job = await generateImage({ prompt: imgPrompt, model: 'black-forest-labs/FLUX.1-schnell', width: 1024, height: 1024 })
          patchChatMessage(convId, imgMsgId, {
            generationStatus: job?.status === 'done' ? 'done' : 'error',
            generationJobId: job?.id ?? null,
            generationThumbnail: job?.thumbnailUrl ?? null,
            generationError: job?.error ?? null,
          })
          return { success: true, output: 'Image generated and displayed above in the chat.' }
        } catch (err) {
          patchChatMessage(convId, imgMsgId, { generationStatus: 'error', generationError: err.message ?? String(err) })
          return { success: false, error: err.message ?? String(err) }
        }
      })
    }
    if (higgsfieldOk) {
      customHandlers.set('generate_video', async (args) => {
        const vidPrompt = args.prompt ?? args.text ?? ''
        if (!vidPrompt) return { success: false, error: 'No prompt provided' }
        const vidMsgId = crypto.randomUUID()
        addChatMessage(convId, {
          id: vidMsgId, role: 'assistant', content: '',
          generationType: 'video', generationStatus: 'generating',
          generationJobId: null, generationThumbnail: null, generationError: null,
        })
        try {
          const job = await generateVideo({ prompt: vidPrompt, sourceImageUrl: null, model: 'higgsfield-ai/dop/lite', mode: 'image-to-video' })
          patchChatMessage(convId, vidMsgId, {
            generationStatus: job?.status ?? 'generating',
            generationJobId: job?.id ?? null,
            generationThumbnail: job?.thumbnailUrl ?? null,
            generationError: job?.error ?? null,
          })
          return { success: true, output: `Video generation started. The result will appear in the chat when ready.` }
        } catch (err) {
          patchChatMessage(convId, vidMsgId, { generationStatus: 'error', generationError: err.message ?? String(err) })
          return { success: false, error: err.message ?? String(err) }
        }
      })
    }

    // Local PDF generation — browser-side, mirrors the generate_image/_video
    // custom handlers. Backed by a dynamically-imported pdf-lib module so the
    // dependency stays out of the main bundle.
    customHandlers.set('generate_pdf', async (args) => {
      try {
        const title = String(args.title ?? args.name ?? args.heading ?? 'Document').slice(0, 200)
        let sections = args.sections ?? args.body ?? args.content ?? args.text ?? []
        if (typeof sections === 'string') {
          try { const parsed = JSON.parse(sections); sections = Array.isArray(parsed) ? parsed : [{ heading: '', body: sections }] }
          catch { sections = [{ heading: '', body: sections }] }
        }
        if (!Array.isArray(sections)) sections = [{ heading: '', body: String(sections) }]
        sections = sections.map((s) => (typeof s === 'string'
          ? { heading: '', body: s }
          : { heading: s?.heading ?? s?.title ?? '', body: s?.body ?? s?.text ?? s?.content ?? '' }))
        const { generatePdfBlob } = await import('../lib/pdf/generatePdf.js')
        const blob = await generatePdfBlob({ title, sections })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `${title.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'document'}.pdf`
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
        return { success: true, output: `PDF "${title}" generated and downloaded to the user's device.` }
      } catch (err) {
        return { success: false, error: err?.message ?? String(err) }
      }
    })

    const mcpTools = [
      ...getActiveMCPTools(),
      ...daemonMCPTools.map(daemonToolToMCPShape),
      ...mediaTools,
      ...localGenTools,
    ]
    // Skip the tool block entirely for casual chat — greeting turns never need
    // tools, and injecting 90+ MCP tool descriptions overflows the 4 096-token
    // context window causing Ollama to return an empty response. buildToolSystemBlock
    // also has its own char budget cap for all other intents.
    const toolBlock = resolvedIntent !== 'casual_chat' ? buildToolSystemBlock(mcpTools) : ''
    const llmMessages = [
      { role: 'system', content: toolBlock ? `${systemMessage}\n\n${toolBlock}` : systemMessage },
      ...recent.map((m) => ({ role: m.role, content: m.content })),
    ]

    setBusy(true)
    // Signal the embedding worker to pause while the LLM stream is in flight
    // so Ollama's single-request queue isn't contended by embedding jobs.
    window.dispatchEvent(new CustomEvent('fm-chat-stream-start'))
    setStreamingText('')
    let assistantText = ''
    mark('llm.request_start')
    let firstToken = true
    // Coalesce streaming re-renders to ~60 fps so the main thread isn't flooded
    // by a setStreamingText call per token (~20–80 tokens/s from Ollama).
    let _rafId = null
    const _flushStream = () => { _rafId = null; setStreamingText(assistantText) }
    try {
      try {
        for await (const chunk of streamChat(llmMessages, { signal: ctrl.signal })) {
          if (firstToken) {
            measure('llm.first_token', 'llm.request_start')
            firstToken = false
          }
          assistantText += chunk
          if (_rafId === null) _rafId = requestAnimationFrame(_flushStream)
          onToken?.(chunk)   // feed conversational voice sentence splitter
        }
      } catch { /* devWarn already fired in adapter */ }
      // Guarantee the final chunk is painted even if rAF hasn't fired yet
      if (_rafId !== null) { cancelAnimationFrame(_rafId); _rafId = null }
      setStreamingText(assistantText)
      onStreamEnd?.()        // flush sentence splitter remainder

      // ── MCP tool-call round ────────────────────────────────────────────────
      // If the model emitted <tool_call> blocks, run them and do one follow-up
      // stream so the final reply can incorporate the results. Mirrors the same
      // approach used in QuickChatLauncher. Tool errors are non-fatal.
      if (mcpTools.length > 0 && assistantText.includes('<tool_call>') && !ctrl.signal.aborted) {
        setStreamingText('')
        try {
          const { hasToolCalls, processedText, toolResultBlock } = await processToolCalls(assistantText, daemonToolMapRef.current, customHandlers)
          if (hasToolCalls) {
            const ctrl2 = new AbortController()
            abortRef.current = ctrl2
            const followUp = [
              ...llmMessages,
              { role: 'assistant', content: processedText },
              { role: 'user', content: `${toolResultBlock}\n\nPlease answer using the tool results above.` },
            ]
            let followUpText = ''
            try {
              for await (const chunk of streamChat(followUp, { signal: ctrl2.signal })) {
                followUpText += chunk
                setStreamingText(followUpText)
              }
            } catch {}
            if (followUpText) assistantText = followUpText
          }
        } catch { /* tool errors are non-fatal */ }
      }

      if (assistantText.trim()) {
        const { displayText, actions: parsedActions } = parseAssistantActions(assistantText)
        // Keyword gate — applies to every action type.
        // The small model fires actions on almost any message; enforce intent
        // checks in code rather than relying on prompt instructions alone.
        const ACTION_REQUESTED = /\b(create|add|track|follow)\b.{0,30}\btopic\b|\b(save|remember|note|keep)\b.{0,40}\b(that|this|fact|memory)\b/i
        const userAskedForAction   = ACTION_REQUESTED.test(text)
        const userAskedToNavigate  = NAV_VERB_RE.test(text) && !FACTUAL_LOOKUP_RE.test(text)

        // Log blocked navigates in dev so we can audit model hallucination rate.
        if (import.meta.env.DEV) {
          for (const a of parsedActions) {
            if (a.type === 'navigate' && !userAskedToNavigate) {
              console.warn('[chat] blocked hallucinated navigate', { path: a.path, userText: text })
            }
          }
        }

        const actions = parsedActions.filter((a) => {
          if (a.type === 'add_topic' || a.type === 'save_memory') return userAskedForAction
          if (a.type === 'navigate') return userAskedToNavigate
          return false
        })

        // Execute approved navigate actions (800 ms delay so user can read the
        // "Done — taking you to X" confirmation line before the route changes).
        for (const a of actions) {
          if (a.type === 'navigate') setTimeout(() => navigate(a.path), 800)
        }

        // add_topic / save_memory still go through the permission queue.
        const queueable = actions.filter((a) => a.type !== 'navigate')
        if (queueable.length > 0) setActionQueue(queueable)
        const addedMsg = addChatMessage(convId, {
          role: 'assistant',
          content: displayText,
          citedDocumentIds: retrieved.map((r) => r.meta.id),
          context: {
            retrieved: retrieved.map((r) => ({ id: r.meta.id, title: r.meta.title, snippet: r.snippet })),
            memory: allMemory
              .filter((m) => (m.status || 'active') === 'active' && m.content)
              .map((m) => ({ category: m.category, content: m.content })),
            topics: allTopics.map((t) => ({ name: t.name, summary: t.summary, isUser: t.isUser, followed: t.followed })),
            notes: allNotes,
          },
        })
        // In conversational voice mode the orchestrator plays TTS sentence-by-sentence
        // via _drainTts → playTtsAndWait. Firing playTtsForReply here would call
        // cancelCurrent() and abort the in-progress sentence fetch. Skip it.
        // Pass messageId so playTtsForReply respects per-message mutes.
        if (VOICE_CONFIG.enabled && !convActive) {
          playTtsForReply(displayText, { messageId: addedMsg?.id }).catch(() => { /* logged inside */ })
        }
      } else {
        addChatMessage(convId, {
          role: 'assistant',
          content: '_No response from Ollama. Make sure the container is running and the configured model is pulled — check the dev console for details._',
        })
      }
    } finally {
      // Always reset busy — even if an unexpected error occurs above,
      // so the Composer never gets permanently locked.
      setStreamingText('')
      setBusy(false)
      abortRef.current = null
      // Lift the embedding gate — any deferred ingest work can now proceed.
      window.dispatchEvent(new CustomEvent('fm-chat-stream-end'))
    }

    // Generate follow-up suggestions and persist them on the assistant message
    // so they survive page reloads. Cleared when user sends another message or clicks one.
    if (assistantText.trim()) {
      const cleanedForSuggestions = assistantText
        .replace(/<fm-action>[\s\S]*?<\/fm-action>/gi, '')
        .replace(/<fm-action>[^\n<]*/gi, '')
        .trim()
      latestAssistantRef.current = cleanedForSuggestions
      const latestMessages = chatMessagesFor(convId)
      const assistantMsg = latestMessages[latestMessages.length - 1]
      generateFollowUps(text, cleanedForSuggestions, intent).then((result) => {
        setSuggestions(result)
        if (assistantMsg?.id && result) {
          patchChatMessage(convId, assistantMsg.id, { followUpSuggestions: result })
        }
      }).catch(() => {})
    }
  }

  // Keep handleSendRef current so conversational voice always calls
  // the latest closure (handleSend captures component state).
  handleSendRef.current = handleSend

  // Auto-send when arriving from "Enhance with FlowAI" on Opportunity Radar
  const autoSendFiredRef = useRef(false)
  useEffect(() => {
    const msg = location.state?.autoSend
    if (!msg || !id || autoSendFiredRef.current) return
    autoSendFiredRef.current = true
    // Clear state so back-navigation doesn't re-trigger
    navigate(location.pathname, { replace: true, state: {} })
    handleSend(msg)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  function handleSuggestionAction(action) {
    if (action === 'save-as-note') {
      const text = latestAssistantRef.current.trim()
      if (!text) return
      addMemory({
        category: 'research_note',
        content: text.slice(0, 600),
        source: 'chat-ai',
      })
      setSuggestions(null)
      return
    }
    const FOLLOW_UP_TEXT = {
      'generate-summary':       'Generate a summary of this',
      'generate-content-ideas': 'Generate content ideas based on this',
    }
    const followUpText = FOLLOW_UP_TEXT[action]
    if (followUpText) {
      setSuggestions(null)
      handleSend(followUpText)
    }
  }

  const ollamaOff = !OLLAMA_CONFIG.enabled

  return (
    // viewport - TopBar height - main's m-3 margins. Calc lets the composer
    // sit exactly at the bottom of the visible content area; flex-col below
    // pins it there while the messages list scrolls.
    <div className="flex" style={{ height: 'calc(100vh - 100px)' }}>
      <main className="flex-1 flex flex-col min-w-0">
        <header className="border-b border-[color:var(--color-border-subtle)] px-6 py-3 flex items-center gap-3">
          <Sparkles size={16} className="text-[color:var(--color-text-tertiary)]" />
          {editingTitle && conversation ? (
            <input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); commitTitle() }
                if (e.key === 'Escape') { setTitleDraft(conversation.title); setEditingTitle(false) }
              }}
              className="glass-input text-base font-semibold tracking-tight flex-1"
            />
          ) : (
            <div className="group/title flex-1 min-w-0 flex items-center gap-1.5">
              <h1
                onDoubleClick={() => conversation && setEditingTitle(true)}
                className="text-base font-semibold tracking-tight truncate cursor-text min-w-0"
                title={conversation ? 'Double-click to rename — drag to select text' : ''}
              >
                {conversation?.title || 'Ask Flow.AI'}
              </h1>
              {conversation ? (
                <>
                  <button
                    onClick={async () => {
                      try { await navigator.clipboard.writeText(conversation.title || '') } catch { /* ignore */ }
                    }}
                    className="opacity-0 group-hover/title:opacity-100 p-1 rounded-lg hover:bg-white/[0.06] text-[color:var(--color-text-tertiary)] hover:text-white transition-opacity flex-shrink-0"
                    aria-label="Copy title"
                    title="Copy title"
                  >
                    <Copy size={12} />
                  </button>
                  <button
                    onClick={() => setEditingTitle(true)}
                    className="opacity-0 group-hover/title:opacity-100 p-1 rounded-lg hover:bg-white/[0.06] text-[color:var(--color-text-tertiary)] hover:text-white transition-opacity flex-shrink-0"
                    aria-label="Rename"
                    title="Rename"
                  >
                    <Pencil size={12} />
                  </button>
                </>
              ) : null}
            </div>
          )}
          {conversation ? (
            <>
              <button
                onClick={() => updateConversation(conversation.id, { pinned: !conversation.pinned })}
                className={`p-2 rounded-lg transition-colors flex-shrink-0 ${
                  conversation.pinned
                    ? 'text-[color:var(--color-creator)] bg-white/[0.06]'
                    : 'text-[color:var(--color-text-tertiary)] hover:text-white hover:bg-white/[0.06]'
                }`}
                aria-label={conversation.pinned ? 'Unpin conversation' : 'Pin conversation'}
                title={conversation.pinned ? 'Unpin from top' : 'Pin to top'}
              >
                {conversation.pinned ? <PinOff size={14} /> : <Pin size={14} />}
              </button>
              <Button variant="danger" size="sm" onClick={askDelete}>
                <Trash2 size={13} /> Delete
              </Button>
            </>
          ) : null}
        </header>

        {ollamaOff ? (
          <div className="m-4 px-4 py-3 rounded-lg border border-amber-500/30 bg-amber-500/5 text-amber-200/90 text-[12px] inline-flex items-start gap-2">
            <AlertCircle size={13} className="flex-shrink-0 mt-0.5" />
            <span>
              Ollama is off — open the gear menu (⚙ top right) to enable it. You'll also need a running container: <code className="text-white/70">docker run -d -p 11434:11434 -v ollama:/root/.ollama --name ollama ollama/ollama</code>
            </span>
          </div>
        ) : ollamaProbe === 'no-instance' ? (
          <div className="m-4 px-4 py-3 rounded-lg border border-rose-500/30 bg-rose-500/5 text-rose-200/90 text-[12px] inline-flex items-start gap-2">
            <AlertCircle size={13} className="flex-shrink-0 mt-0.5" />
            <span>
              Ollama is enabled but the container isn't reachable on port 11434.
              Start it: <code className="text-white/70">docker start ollama</code> (or <code className="text-white/70">docker run -d -p 11434:11434 -v ollama:/root/.ollama --name ollama ollama/ollama</code> if first run).
            </span>
          </div>
        ) : ollamaProbe === 'no-model' ? (
          <div className="m-4 px-4 py-3 rounded-lg border border-amber-500/30 bg-amber-500/5 text-amber-200/90 text-[12px] inline-flex items-start gap-2">
            <AlertCircle size={13} className="flex-shrink-0 mt-0.5" />
            <span>
              Ollama is running but model <code className="text-white/70">{OLLAMA_CONFIG.model}</code> isn't pulled.
              Run: <code className="text-white/70">docker exec -it ollama ollama pull {OLLAMA_CONFIG.model}</code>
            </span>
          </div>
        ) : null}

        {(!conversation && messages.length === 0) ? (
          /* ── Centered empty state ──────────────────────────────────────── */
          <div
            className="flex-1 flex flex-col items-center justify-center px-6 overflow-auto"
            style={{ background: 'radial-gradient(ellipse 40% 30% at 50% 30%, rgba(20,184,166,0.07) 0%, transparent 70%), linear-gradient(160deg, #0d0f1c 0%, #07090f 100%)' }}
          >
            <div className="w-full max-w-[780px] flex flex-col items-center gap-5 pb-10">
              {/* Branding */}
              <div className="flex flex-col items-center gap-2 mb-2">
                <h1 className="text-4xl font-light tracking-tight">What would you like to research?</h1>
                <p className="text-sm text-[color:var(--color-text-tertiary)] text-center max-w-lg">
                  Ask anything across your documents, topics, signals, and saved content.
                </p>
              </div>

              {/* Permission requests sit directly above the input, in BOTH
                  chat modes. Rendering them only in conversation mode meant a
                  request was invisible until the user happened to start a
                  conversation — which is the same as never having asked. */}
              <div className="w-full mb-3"><MemoryPermissionInbox max={3} /></div>

              {/* Composer — centered */}
              <div className="w-full">
                <Composer
                  onSend={handleSend}
                  onStop={stopAll}
                  disabled={ollamaOff}
                  busy={busy}
                  voicePlaying={voicePlaying}
                  replayAvailable={replayAvailable}
                  convActive={convActive}
                  convState={convState}
                  convInterim={convInterim}
                  onConvToggle={toggleConv}
                />
              </div>

              {/* Starter prompts */}
              <StarterPromptGrid
                docs={allDocs}
                userTopics={allUserTopics}
                searches={starterSearches}
                signals={starterSignals}
                onSend={handleSend}
              />

              {allDocs.length === 0 ? (
                <p className="text-[12px] text-[color:var(--color-text-tertiary)]">
                  Add documents first via the <Link to="/documents" className="underline text-white">Documents page</Link>.
                </p>
              ) : null}
            </div>
          </div>
        ) : (
          /* ── Conversation mode ─────────────────────────────────────────── */
          <>
            <div
              ref={scrollRef}
              className="flex-1 overflow-auto py-6"
              style={{ background: '#f8fafc' }}
            >
              <div className="max-w-3xl mx-auto px-6">
              {messages.map((m, i) => (
                <React.Fragment key={m.id}>
                  <MessageBubble message={m} />
                  {m.role === 'assistant' && m.agentSteps?.length > 0 ? (
                    <AgentRunTimeline
                      steps={m.agentSteps}
                      pendingApproval={null}
                      onApprove={() => {}}
                      onDeny={() => {}}
                    />
                  ) : null}
                  {m.role === 'assistant' && (m.followUpSuggestions || (i === messages.length - 1 && suggestions)) ? (
                    <SuggestedPrompts
                      questions={(m.followUpSuggestions || suggestions)?.questions}
                      actions={(m.followUpSuggestions || suggestions)?.actions}
                      onSend={(q) => {
                        patchChatMessage(id, m.id, { followUpSuggestions: null })
                        setSuggestions(null)
                        handleSend(q)
                      }}
                      onAction={handleSuggestionAction}
                    />
                  ) : null}
                </React.Fragment>
              ))}
              {/* Live agent run — shown while the loop is executing */}
              {busy && agentSteps.length > 0 ? (
                <AgentRunTimeline
                  steps={agentSteps}
                  pendingApproval={pendingApproval}
                  onApprove={onApproveHandler}
                  onDeny={onDenyHandler}
                  isRunning={true}
                />
              ) : null}
              {streamingText ? <MessageBubble message={{ role: 'assistant', content: streamingText }} /> : null}
              {busy && !streamingText && agentSteps.length === 0 ? (
                <div className="flex justify-start mb-4">
                  <div className="rounded-xl px-4 py-3 bg-slate-200/70">
                    <div className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-slate-400 typing-dot" style={{ animationDelay: '0ms' }} />
                      <span className="w-2 h-2 rounded-full bg-slate-400 typing-dot" style={{ animationDelay: '180ms' }} />
                      <span className="w-2 h-2 rounded-full bg-slate-400 typing-dot" style={{ animationDelay: '360ms' }} />
                    </div>
                  </div>
                </div>
              ) : null}
              {retrievedHint.length > 0 && (busy || streamingText) ? <CitedDocsHint retrieved={retrievedHint} /> : null}
              {actionQueue.length > 0 && (() => {
                const action = actionQueue[0]
                const label = action.type === 'add_topic'
                  ? `Add topic "${action.name}"`
                  : `Save to memory: "${action.content.slice(0, 80)}${action.content.length > 80 ? '…' : ''}"`
                return (
                  <div className="flex justify-start mb-4">
                    <div className="max-w-[75%] rounded-lg border border-indigo-400/20 bg-indigo-500/[0.06] px-4 py-3">
                      <p className="text-[11px] text-indigo-300/70 mb-1.5 flex items-center gap-1.5">
                        <Sparkles size={10} /> Flow AI wants to perform an action
                      </p>
                      <p className="text-sm text-white/80 mb-3">{label}</p>
                      <div className="flex gap-2">
                        <button
                          onClick={handleActionAllow}
                          className="px-3 py-1.5 rounded-lg text-xs bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 hover:bg-indigo-500/30 transition-colors"
                        >
                          Allow
                        </button>
                        <button
                          onClick={handleActionDeny}
                          className="px-3 py-1.5 rounded-lg text-xs text-white/40 hover:text-white/60 transition-colors"
                        >
                          Deny
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })()}
              </div>
            </div>

            <div className="max-w-3xl mx-auto w-full">
              <div className="mb-3 px-6"><MemoryPermissionInbox max={3} /></div>
              <Composer
                onSend={handleSend}
                onStop={stopAll}
                disabled={ollamaOff}
                busy={busy}
                voicePlaying={voicePlaying}
                replayAvailable={replayAvailable}
                convActive={convActive}
                convState={convState}
                convInterim={convInterim}
                onConvToggle={toggleConv}
              />
            </div>
          </>
        )}
        {/* Floating "Now speaking" pill — only visible while TTS is active */}
        <NowSpeakingPill />
      </main>
    </div>
  )
}
