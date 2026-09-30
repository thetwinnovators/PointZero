import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Sparkles, Send, X, Loader2, Mic, MicOff, Square, ChevronDown, Check, Copy, Bot, PanelRight, Minimize2, Zap, Hash, AudioLines } from 'lucide-react'
import { renderInlineText } from '../chat/ChatMessage.jsx'
import { setChatPanelState, loadPanelPrefs, savePanelPrefs } from '../../lib/chatPanelState.js'
import { loadVsConcepts, saveVsConcept } from '../../venture-scope/storage/ventureScopeStorage.js'
import { parseConceptUpdate } from '../../venture-scope/utils/parseConceptUpdate.js'
import { useStore, useStoreSelector, getState as getStoreState } from '../../store/useStore.js'
import { useSeed } from '../../store/useSeed.js'
import { streamChat } from '../../lib/llm/ollama.js'
import { OLLAMA_CONFIG, setOllamaModel } from '../../lib/llm/ollamaConfig.js'
import { mark, measure } from '../../lib/perf.js'
import { retrieveDocuments, buildSystemMessage, classifyIntent, looksMultiStep, needsTools } from '../../lib/chat/retrieve.js'
import { fetchWebContext, webFailureMessage } from '../../lib/chat/webSearch.js'
import { runAgentLoop } from '../../flow-ai/services/agentLoopService.js'
import { getCurrentRouteContext, useRouteContext } from '../../context/RouteContextProvider.jsx'
import { getConversation, replaceConversation, getLastMessagePageKey } from '../../lib/flowAI/chatHistoryStore.js'
import { getAgentProfile, getAgentPersonaBlock } from '../../lib/flowAI/agentProfiles.js'
import { buildProductKnowledgeBlock, FEATURE_BY_KEY } from '../../lib/flowAI/flowAgentKnowledgeBase.js'
import { locateFromQuery, locationReply } from '../../lib/flowAI/locate.js'
import { pickJoke } from '../../lib/flowAI/pickJoke.js'
import { canTellJoke, noteJokeShown, getLastJokeContext, getLastJokeAt, getVolleyDepth, registerLaughVolley, resetVolley, VOLLEY_CAP } from '../../lib/flowAI/jokeSession.js'
import { reactToLaugh } from '../../lib/flowAI/reactToLaugh.js'
import { shouldSuppressLaughReaction } from '../../lib/flowAI/laughGuards.js'
import { buildMoneyFlowProfileBlock, buildMoneyFlowPlanBlock, isMoneyFlowRoute } from '../../lib/moneyFlow/moneyFlowSystemPrompt.js'
import { routeMoneyResponse } from '../../lib/money/responseRouter.js'
import { VOICE_CONFIG, VOICE_PRESETS, setVoiceEnabled, setVoiceId, setSilenceMs } from '../../lib/voice/voiceConfig.js'
import { WAKE_WORD_CONFIG, setWakeWordEnabled, setWakeWord } from '../../lib/voice/wakeWordConfig.js'
import { getWakeWordStatus } from '../../lib/voice/useWakeWord.js'
import { isWakeWordSupported } from '../../lib/voice/voiceCapability.js'
import { playTtsForReply, stopVoice, subscribeVoicePlaying, unlockAudio } from '../../lib/voice/player.js'
import { useMicTranscription } from '../../lib/voice/useMicTranscription.js'
import { getActiveMCPTools, buildToolSystemBlock, processToolCalls, stripUnrunnableToolCalls } from '../../lib/chat/mcpTools.js'
import { getFlowAIToolDescriptors, getFlowAIToolHandlers, isDataShapedQuestion, planAndRunFlowAITools } from '../../lib/chat/flowAITools.js'
import { ACTIONS, looksLikeActionCommand, detectActionPlan } from '../../lib/flowAI/actions/index.js'
import { fetchDaemonTools, buildDaemonToolMap, daemonToolToMCPShape } from '../../lib/chat/daemonTools.js'
import { localMCPStorage } from '../../mcp/storage/localMCPStorage.js'
import ToolMentionPicker from '../chat/ToolMentionPicker.jsx'
import MemoryPermissionInbox from '../../flow-memory/MemoryPermissionInbox.jsx'
import { usePendingMemoryCount } from '../../flow-memory/usePendingMemoryCount.js'

// Persistent AudioContext for chime playback.
// MUST be created inside a user-gesture frame (the send() click), not after
// an async LLM call — browsers suspend contexts created outside user gestures.
// warmChimeCtx() is called at the top of send() to lock in audio permission.
let _chimeCtx = null

// Dedup guard for proactive messages.
// React StrictMode double-invokes effects in dev (mount → cleanup → remount),
// which fires fm-chat-proactive twice. Track the last message + timestamp and
// suppress duplicates within a 2-second window.
let _lastProactiveMsg = ''
let _lastProactiveAt  = 0
function warmChimeCtx() {
  try {
    if (!_chimeCtx || _chimeCtx.state === 'closed') {
      _chimeCtx = new (window.AudioContext || window.webkitAudioContext)()
    }
    if (_chimeCtx.state === 'suspended') _chimeCtx.resume()
  } catch { /* unsupported — ignore */ }
}

// Schedule the two chime notes on an already-running AudioContext.
function _scheduleChimeNotes(ctx) {
  const t = ctx.currentTime + 0.02  // 20ms lookahead so scheduling is never in the past
  for (const [i, freq] of [[0, 1047], [1, 1319]]) {
    const osc  = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.type = 'sine'
    osc.frequency.value = freq
    const s = t + i * 0.09           // stagger: note 1 at +20ms, note 2 at +110ms
    gain.gain.setValueAtTime(0.001, s)                    // avoid ramp-from-zero quirks
    gain.gain.exponentialRampToValueAtTime(0.3, s + 0.02) // quick attack
    gain.gain.exponentialRampToValueAtTime(0.001, s + 0.6) // natural decay
    osc.start(s)
    osc.stop(s + 0.61)
  }
}

// Gentle two-note ascending chime (C6 → E6) played when Flow.AI delivers a
// response. Synthesised via Web Audio API — no asset file required.
// Skipped when TTS voice response is active (voice playback IS the notification).
function playResponseChime() {
  if (VOICE_CONFIG.enabled) return
  try {
    // Create context lazily if warmChimeCtx() wasn't called first (e.g. proactive path)
    if (!_chimeCtx || _chimeCtx.state === 'closed') {
      _chimeCtx = new (window.AudioContext || window.webkitAudioContext)()
    }
    const ctx = _chimeCtx
    if (ctx.state === 'suspended') {
      // resume() is async — schedule notes AFTER the context is actually running
      ctx.resume().then(() => _scheduleChimeNotes(ctx)).catch(() => {})
    } else {
      _scheduleChimeNotes(ctx)
    }
  } catch { /* AudioContext unavailable or blocked — ignore */ }
}

// Parse the user's Personal Stack memory entries for their preferred address form
// (e.g. "Mr. Anusiem", "Sir"). Used by the deterministic greeting handler so the
// identity rules from the Personal Stack are applied without relying on the LLM
// to read a system prompt — local models override that for 1-word greetings.
function getPreferredAddressFrom(memoryEntries) {
  // Reads the user's preferred address form from their Personal Stack memory
  // entries — the correct per-user store for a multi-user app.
  // Priority 1: formal title + surname (Mr. Anusiem, Dr. Smith…)
  const stack = (memoryEntries || []).filter(m =>
    m.category === 'personal_stack' &&
    (m.status || 'active') === 'active' &&
    m.forgotten !== true &&
    m.content
  )
  for (const m of stack) {
    const mr = String(m.content).match(/\b(Mr\.?|Mrs\.?|Ms\.?|Dr\.?|Prof\.?)\s+([A-Za-z]+)/i)
    if (mr) return `${mr[1].endsWith('.') ? mr[1] : mr[1] + '.'} ${mr[2]}`
  }
  // Priority 2: standalone honorific (Sir, Ma'am)
  for (const m of stack) {
    if (/\bSir\b/.test(m.content)) return 'Sir'
    if (/\bMa'am\b/i.test(m.content)) return "Ma'am"
  }
  // Priority 3: "call me X" / "my name is X" / "address me as X" — capital names only
  for (const m of stack) {
    const nameMatch = String(m.content).match(
      /(?:call me|my name is|name's|i(?:'m| am)|address me as)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/
    )
    if (nameMatch) return nameMatch[1]
  }
  return null
}

// Wake-word status → what the voice panel shows under the toggle. 'listening'
// is rendered dynamically (includes the phrase); 'off'/'unsupported' render
// nothing (the toggle/pill already covers those).
const WAKE_STATUS_UI = {
  starting:            { text: 'Starting mic…', cls: 'text-white/40' },
  'mic-busy':          { text: 'Waiting for the mic — another voice mode is using it', cls: 'text-amber-300/80' },
  'permission-denied': { text: 'Microphone blocked — allow mic access for this site in your browser; listening resumes automatically once granted', cls: 'text-red-400/90' },
  'no-mic':            { text: 'No microphone detected', cls: 'text-red-400/90' },
  unavailable:         { text: 'Speech service unreachable — wake word needs Chrome or Edge with an internet connection', cls: 'text-red-400/90' },
}

// "Talk to FlowAgent" launcher — a fixed pill at the bottom-center of the
// FlowAgent page that expands into an inline chat panel. Ephemeral by design
// (no sidebar conversation entry) so quick "what is this node?" / "tell me
// about my Claude topic" probes don't clutter the persistent chat list.
//
// Reuses the same pipeline as /chat: retrieve docs → build system prompt
// (memory + topics + excerpts) → stream from Ollama → auto-speak via TTS.
// That means everything tied to that pipeline (graph edge glow, captions
// panel) lights up here too.
export default function QuickChatLauncher() {
  const rc = useRouteContext()
  const profile = getAgentProfile(rc?.pathname)  // page-aware persona (money coach, creative studio, …)
  // Opens the way it was last left, rather than reopening itself every reload.
  const [open, setOpen] = useState(() => loadPanelPrefs().open)
  // Idle launcher bubble: a greeting joke once per session (shared joke budget,
  // hybrid spec §5 / universal-jokes §1), otherwise the steady butler line.
  // pickJoke returns a { context, text } object.
  const [idleBubble] = useState(() => {
    const fallback = 'Good day, Sir. I am here to assist you whenever you\'re ready.'
    if (!canTellJoke()) return fallback
    const joke = pickJoke({ context: 'greeting' })
    if (!joke?.text) return fallback
    noteJokeShown('greeting')
    return joke.text
  })
  const [draft, setDraft] = useState('')
  const [messages, setMessages] = useState(() => getConversation().messages)  // hydrate persisted thread
  const [streaming, setStreaming] = useState('')
  const [busy, setBusy] = useState(false)
  // Conversation mode = mic stays open, every utterance auto-sends on the
  // user pausing, and the mic auto-pauses while the AI is speaking. Toggled
  // on by clicking the launcher pill (instead of just opening the chat).
  const [conversationMode, setConversationMode] = useState(false)
  const [voicePlaying, setVoicePlaying] = useState(false)
  const [voiceOn, setVoiceOn] = useState(VOICE_CONFIG.enabled)
  const [wakeWordOn,     setWakeWordOn]     = useState(WAKE_WORD_CONFIG.enabled)
  const [wakeWordPhrase, setWakeWordPhrase] = useState(WAKE_WORD_CONFIG.word)
  const [wakeWordStatus, setWakeWordStatus] = useState(getWakeWordStatus())
  const [voicePresetId,  setVoicePresetId]  = useState(VOICE_CONFIG.voiceId)
  const [silenceMs,      setSilenceMsState] = useState(VOICE_CONFIG.silenceMs)
  const [minimized, setMinimized] = useState(() => loadPanelPrefs().minimized)
  const pendingMemoryCount = usePendingMemoryCount()
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false)
  const [panelMode, setPanelMode] = useState(() => loadPanelPrefs().mode) // 'floating' | 'side'
  const [sideWidth, setSideWidth] = useState(() => {
    const v = Number(localStorage.getItem('flowagent.chat.sideWidth'))
    return v >= 320 && v <= 900 ? v : 400 // default docked width (persists on resize)
  })
  const [model, setModel] = useState(OLLAMA_CONFIG.model)
  const [availableModels, setAvailableModels] = useState([])
  const [modelPickerOpen, setModelPickerOpen] = useState(false)
  const modelPickerRef = useRef(null)
  const voiceMenuRef = useRef(null)
  const [conceptTarget, setConceptTarget] = useState(null)  // { conceptId, clusterId, displayName }
  const [pendingAction, setPendingAction] = useState(null)  // §9 — { type, confidence, params } awaiting approval
  const [applyStatus, setApplyStatus] = useState(null)      // null | 'success' | 'error'
  const [allTools,    setAllTools]    = useState([])
  const [toolQuery,   setToolQuery]   = useState('')
  const [pickerOpen,  setPickerOpen]  = useState(false)
  const [pickerIdx,   setPickerIdx]   = useState(0)
  const [pinnedTools, setPinnedTools] = useState([])
  const abortRef = useRef(null)
  const daemonToolMapRef = useRef(new Map())
  const pendingInjectRef = useRef(null)   // message injected from another page (VS "Enhance with Flow.AI")
  const pendingProactiveRef = useRef(null) // AI-side proactive message — no user turn, no AI call
  const systemOverrideRef = useRef(null) // VS system prompt — replaces FlowAgent retrieval pipeline when set
  const sendRef = useRef(null)            // mirror of send() so effects can call it without stale closure
  const inputRef = useRef(null)
  const scrollRef = useRef(null)
  const atBottomRef = useRef(true) // true while the scroll container is near the bottom
  const conversationModeRef = useRef(false)   // mirror for use inside SR callbacks
  const pendingMicRef = useRef(false)         // set when Ctrl+T opens the panel from closed state
  const openRef = useRef(false)               // mirrors `open` state for use in [] effects
  const openedByWakeWordRef = useRef(false)   // true when panel opened via wake word trigger
  conversationModeRef.current = conversationMode
  openRef.current = open

  const {
    isMemoryDismissed, isFollowing,
    addUserTopic, addMemory,
    addSpendEntry, addMoneyFlowGoal, updateMoneyFlowGoal, deleteMoneyFlowGoal, addDocument,   // §9 — approval-gated command mutations
  } = useStore()
  const documents        = useStoreSelector(s => s.documents)
  const documentContents = useStoreSelector(s => s.documentContents)
  const memoryEntries    = useStoreSelector(s => s.memoryEntries)
  const userTopics       = useStoreSelector(s => s.userTopics)
  const userNotes        = useStoreSelector(s => s.userNotes)
  const moneyFlowOnboarding    = useStoreSelector(s => s.moneyFlowOnboarding)
  const moneyFlowAdvisorPlan   = useStoreSelector(s => s.moneyFlowAdvisorPlan)
  const moneyFlowGoals         = useStoreSelector(s => s.moneyFlowGoals)
  const moneyFlowCheckIns      = useStoreSelector(s => s.moneyFlowCheckIns)
  const { seedMemory, topics: seedTopics, contentById } = useSeed()

  const allDocs = useMemo(() => Object.values(documents || {}), [documents])

  // Pre-built context arrays for prompt assembly — memoized at component level
  // so handleSend re-uses the cached value between sends.
  const allMemory = useMemo(() => [
    ...(seedMemory || []).filter((m) => !isMemoryDismissed(m.id)),
    ...Object.values(memoryEntries || {}),
  ], [seedMemory, memoryEntries, isMemoryDismissed])

  const allTopics = useMemo(() => [
    ...(seedTopics || []).map((t) => ({
      id: t.id, name: t.name, summary: t.summary || t.description, isUser: false, followed: isFollowing(t.id),
    })),
    ...Object.values(userTopics || {}).map((t) => ({
      id: t.id, name: t.name, summary: t.summary, isUser: true, followed: !!t.followed,
    })),
  ], [seedTopics, userTopics, isFollowing])

  // Auto-focus the input when the panel opens; auto-scroll to bottom on
  // each new chunk during streaming — but only when the user hasn't scrolled up.
  useEffect(() => { if (open) inputRef.current?.focus() }, [open])
  useEffect(() => {
    if (atBottomRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, streaming])

  function onScrollMessages(e) {
    const el = e.currentTarget
    // Consider "at bottom" when within 100 px of the end (covers rounding/sub-pixel gaps).
    atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 100
  }

  // Subscribe to TTS playing state so the Stop button can react to voice-only
  // activity (e.g. a finished stream that's still being read aloud).
  useEffect(() => subscribeVoicePlaying(setVoicePlaying), [])

  // Stay in sync with SettingsMenu (and any other component) that calls
  // setVoiceEnabled() — the setter fires fm-voice-enabled-change so both
  // controls always agree without needing a shared context or store.
  useEffect(() => {
    function onVoiceChange(e) { setVoiceOn(Boolean(e.detail)) }
    window.addEventListener('fm-voice-enabled-change', onVoiceChange)
    return () => window.removeEventListener('fm-voice-enabled-change', onVoiceChange)
  }, [])

  // Load tool catalog for # picker once on mount.
  useEffect(() => { setAllTools(localMCPStorage.listTools()) }, [])

  // Load Docker MCP tools from the daemon once on mount so the model can call
  // them via <tool_call> instead of hallucinating <fm-action> fetch blocks.
  const [daemonMCPTools, setDaemonMCPTools] = useState([])
  useEffect(() => {
    fetchDaemonTools().then((tools) => {
      setDaemonMCPTools(tools)
      daemonToolMapRef.current = buildDaemonToolMap(tools)
    }).catch(() => {})
  }, [])

  // Discover pulled Ollama models for the inline model picker.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    fetch('/api/ollama/api/tags')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled) return
        const names = (json?.models || []).map((m) => m.name).sort()
        setAvailableModels(names)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [open])

  // Close model picker on outside click.
  useEffect(() => {
    if (!modelPickerOpen) return
    function onDoc(e) { if (!modelPickerRef.current?.contains(e.target)) setModelPickerOpen(false) }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [modelPickerOpen])

  // Close voice menu on outside click.
  useEffect(() => {
    if (!voiceMenuOpen) return
    function onDoc(e) { if (!voiceMenuRef.current?.contains(e.target)) setVoiceMenuOpen(false) }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [voiceMenuOpen])

  function onChangeModel(name) {
    setOllamaModel(name, { explicit: true })
    setModel(name)
    setModelPickerOpen(false)
  }

  // ── useMicTranscription hook ──────────────────────────────────────────────
  const draftRef = useRef(draft)
  draftRef.current = draft
  const getDraft = useCallback(() => draftRef.current, [])

  const {
    listening,
    transcribing,
    error: micError,
    audioLevel,
    supported: speechSupported,
    toggleMic,
    startMic,
    stopMic,
    cancelMic,
    rebase: rebaseMic,
  } = useMicTranscription({ getDraft, setDraft })

  // Pending auto-send: set when Enter is pressed while recording; fires once
  // Whisper finishes (transcribing + listening both become false).
  const pendingAutoSendRef = useRef(false)
  useEffect(() => {
    if (!pendingAutoSendRef.current || transcribing || listening) return
    pendingAutoSendRef.current = false
    sendRef.current?.()
  }, [transcribing, listening])

  // Global keyboard shortcuts:
  //   Ctrl+T  → if closed: open panel + start mic immediately
  //             if open: toggle mic (start/stop)
  //   Escape  → (open only) stop generation/voice, or close panel
  useEffect(() => {
    function onKey(e) {
      if (e.key === 't' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        if (!open) {
          // Open the panel and flag that mic should auto-start once rendered.
          pendingMicRef.current = true
          setOpen(true)
        } else if (!busy && !transcribing) {
          toggleMic()
        }
        return
      }
      if (!open) return
      if (e.key === 'Escape') {
        if (busy || voicePlaying) {
          if (busy && abortRef.current) abortRef.current.abort()
          stopVoice()
        } else {
          setOpen(false)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, busy, voicePlaying, listening, transcribing])

  // When the panel just opened via Ctrl+T, auto-start the mic after it renders.
  useEffect(() => {
    if (!open || !pendingMicRef.current) return
    pendingMicRef.current = false
    const tid = setTimeout(startMic, 150)
    return () => clearTimeout(tid)
  }, [open])

  function stopAll() {
    if (busy && abortRef.current) {
      try { abortRef.current.abort() } catch {}
    }
    stopVoice()
  }

  // ── Tool picker helpers ──────────────────────────────────────────────────────

  function selectTool(tool) {
    const el     = inputRef.current
    const cursor = el?.selectionStart ?? draft.length
    const before = draft.slice(0, cursor)
    const after  = draft.slice(cursor)
    setDraft(before.replace(/#\w*$/, '') + after)
    rebaseMic(before.replace(/#\w*$/, '') + after)
    setPinnedTools((prev) => prev.find((t) => t.id === tool.id) ? prev : [...prev, tool])
    setPickerOpen(false)
    setToolQuery('')
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  function removePinnedTool(toolId) {
    setPinnedTools((prev) => prev.filter((t) => t.id !== toolId))
  }

  // Pure greeting ("hi", "hey", "hello", "yo", "sup", "good morning/evening/day").
  // Local models ignore any system prompt for 1-word greetings — their RLHF
  // training fires the generic "Hello! How can I assist you?" regardless of
  // instruction length or positioning. This regex matches ONLY standalone greetings
  // with no trailing question or task so longer messages ("hey, can you find…")
  // still reach the normal pipeline.
  const PURE_GREETING_RE = /^(hi+|hey+|hello+|yo+|sup|hiya|howdy|good\s+(?:morning|afternoon|evening|day))\b[.!?\s]*$/i

  async function send(overrideText) {
    const text = String(overrideText ?? draft).trim()
    if (!text || busy) return
    // Unlock Web Audio contexts NOW while we're still in a user-gesture frame,
    // before the async AI+TTS round-trip that can take several seconds.
    unlockAudio()
    warmChimeCtx()

    // (A redirect used to sit here, refusing video and code requests with "open
    // the main Chat — Quick Chat doesn't have access to those tools". It fired
    // before anything else and so caught exactly the requests that most need
    // the loop. This panel now runs the loop itself, so the refusal was false
    // and is gone; classifyIntent routes these to tool_use and the agent path
    // below picks them up.)

    // Identity: answer "what's your name / who are you" deterministically as
    // Flow.AI. Local models confabulate "I'm Claude" regardless of the system
    // prompt (the casual prompt also overflows the default Ollama context window,
    // truncating the persona), so this guarantees the right identity.
    if (/^\s*(?:who are you|what are you|what'?s your name|what is your name|what should i call you|introduce yourself)\s*[?.!]*\s*$|\bare you (?:claude|chatgpt|gpt|gemini|qwen|llama|an ai|a (?:language )?model)\b/i.test(text)) {
      // Role adapts to the page — Flow.AI is one assistant that changes hats per surface.
      const p = getCurrentRouteContext()?.pathname || ''
      const role =
        /\/money/.test(p) ? 'your money coach'
        : /\/(create|flow-create)/.test(p) ? 'your creative studio assistant'
        : /\/(globe|flow-globe)/.test(p) ? 'your travel and markets assistant'
        : /\/flow-trade/.test(p) ? 'your markets assistant'
        : 'your assistant inside FlowAgent'
      const where = getCurrentRouteContext()?.viewName ? ` You're on ${getCurrentRouteContext().viewName} right now, so I'm geared for that.` : ''
      const reply = `I'm Flow.AI, ${role}.${where} Tell me what you'd like to do.`
      setMessages((m) => [...m, { role: 'user', content: text }, { role: 'assistant', content: reply }])
      setDraft('')
      if (VOICE_CONFIG.enabled) playTtsForReply(reply).catch(() => {})
      else playResponseChime()
      return
    }

    // "Where is X" — go there and put a light round it.
    //
    // Deterministic, like the identity answer above, and for a stronger reason:
    // the route is already known exactly. Every feature has a name and a path,
    // so matching one in a sentence is something a regular expression does
    // correctly and instantly, where a local model does it slowly and sometimes
    // invents a page. Asking to be shown where a thing lives should not cost a
    // model call, and the answer is the navigation rather than the sentence.
    const located = locateFromQuery(text)
    if (located) {
      window.dispatchEvent(new CustomEvent('flowai:navigate', {
        detail: { path: located.route, highlight: true, selector: located.selector },
      }))
      const reply = locationReply(located)
      setMessages((m) => [...m, { role: 'user', content: text }, { role: 'assistant', content: reply }])
      setDraft('')
      if (VOICE_CONFIG.enabled) playTtsForReply(reply).catch(() => {})
      else playResponseChime()
      return
    }

    // Deterministic greeting handler — bypass the LLM entirely for pure
    // greetings. Local models override any system prompt for single-word greetings;
    // their RLHF training always fires "Hello! How can I assist you today?"
    // Greeting is assembled from live data (time-of-day + name from memory) so
    // it works correctly for any user without hardcoded phrasing.
    if (PURE_GREETING_RE.test(text)) {
      const addr = getPreferredAddressFrom(allMemory)
      const hour = new Date().getHours()
      const salutation = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
      const openers  = ['What are we working on?', "What are we looking at today?", "What's the move?", 'Ready when you are.', 'How can I help?']
      const followUp = openers[Math.floor(Math.random() * openers.length)]
      const reply = addr ? `${salutation}, ${addr}. ${followUp}` : `${salutation}. ${followUp}`
      setMessages((m) => [...m, { role: 'user', content: text }, { role: 'assistant', content: reply }])
      setDraft('')
      if (VOICE_CONFIG.enabled) playTtsForReply(reply).catch(() => {})
      else playResponseChime()
      return
    }

    // Date/time awareness: answer date and time questions deterministically from
    // the live clock. Small local models override the system-prompt date block
    // with their "I don't have real-time access" training regardless of how the
    // rule is phrased — the only reliable fix is bypassing the model entirely,
    // same as the greeting and page-awareness handlers above.
    if (/\b(?:what(?:'s|\s+is|\s+was)?|today'?s?|current|right\s+now)\b[^?]*\b(?:date|day|time|clock|month|year)\b|\bwhat\s+time\s+is\s+it\b|\bwhat(?:'s|\s+is)\s+today\b/i.test(text)) {
      const _now = new Date()
      const dateStr = _now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
      const timeStr = _now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
      const reply = `It's ${timeStr} on ${dateStr}.`
      setMessages((m) => [...m, { role: 'user', content: text }, { role: 'assistant', content: reply }])
      setDraft('')
      if (VOICE_CONFIG.enabled) playTtsForReply(reply).catch(() => {})
      else playResponseChime()
      return
    }

    // Page-awareness: answer "what page am I on" deterministically from the live
    // route context. Small local models (llama3.2:3b) ignore the prompt's page
    // block, so this guarantees a correct answer regardless of which model loads.
    if (/\b(?:what|which)\s+(?:page|screen|view|tab|section)\b[^?]*\b(?:am\s+i|are\s+we|is\s+this)\b|\bwhere\s+am\s+i\b/i.test(text)) {
      const rcNow = getCurrentRouteContext()
      if (rcNow?.viewName) {
        const feat = FEATURE_BY_KEY[rcNow.viewKey]
        const reply = `You're on the **${rcNow.viewName}** page right now.${feat?.purpose ? ` ${feat.purpose}` : ''}`
        setMessages((m) => [...m, { role: 'user', content: text }, { role: 'assistant', content: reply }])
        setDraft('')
        if (VOICE_CONFIG.enabled) playTtsForReply(`You're on the ${rcNow.viewName} page right now.`).catch(() => {})
        else playResponseChime()
        return
      }
    }

    // §9: approval-gated commands. Detect "log $40 lunch", "start a vacation
    // goal", etc., propose the action, and only mutate after the user approves.
    // Multi-step work skips the single-action detector, which sits earlier in
    // this function and would otherwise claim the request first.
    //
    // "Find a product idea ... and add it to venture flow. It has to score above
    // 80%" was grabbed here: the detector saw "add ... to venture flow", fired
    // add_venture_idea immediately with no title — because the request asks
    // FlowAgent to invent the idea, not to file a named one — and the action's
    // own error string became the entire reply. One action cannot satisfy a
    // request whose first step is deciding what the action's argument is.
    if (looksLikeActionCommand(text) && !looksMultiStep(text) && !needsTools(text)) {
      const ctrlA = new AbortController()
      abortRef.current = ctrlA
      setBusy(true)
      let plan = null
      try { plan = await detectActionPlan(text, ctrlA.signal) } catch { /* fall through to normal chat */ }
      setBusy(false)
      if (plan && plan.steps.length) {
        setMessages((m) => [...m, { role: 'user', content: text }])
        setDraft('')
        let allowed = []
        try { allowed = JSON.parse(localStorage.getItem('flowai.always_allow') || '[]') } catch { /* ignore */ }
        // Run without a prompt only if EVERY step is safe (navigation) or already allowed.
        const needsApproval = plan.steps.some((s) => s.type !== 'navigate' && !allowed.includes(s.type))
        if (!needsApproval) runPlan(plan.steps)
        else setPendingAction(plan)
        return
      }
    }

    // Universal-jokes spec §3 — laugh reaction. Fires before the retrieval
    // pipeline so pure "haha" / "lol" messages never hit document search.
    // Guards: volley cap (2 back-to-backs max), stale joke (>2 min), sarcasm,
    // real question alongside the laugh, error state.
    const laughReply = reactToLaugh(text, getLastJokeContext())
    if (
      laughReply &&
      getVolleyDepth() < VOLLEY_CAP &&
      !shouldSuppressLaughReaction({ userMessage: text, lastJokeAt: getLastJokeAt(), hasErrorState: false })
    ) {
      registerLaughVolley()
      setMessages((m) => [...m, { role: 'user', content: text }, { role: 'assistant', content: laughReply }])
      setDraft('')
      if (VOICE_CONFIG.enabled) playTtsForReply(laughReply).catch(() => {})
      else playResponseChime()
      return
    }
    // Non-laugh turn: reset the volley so the next joke can start fresh.
    resetVolley()

    if (listening) stopMic()
    const sentPinnedTools = [...pinnedTools]
    const nextHistory = [...messages, { role: 'user', content: text }]
    setMessages(nextHistory)
    setDraft('')
    setPinnedTools([])
    setPickerOpen(false)
    atBottomRef.current = true // always follow new messages the user sends
    setBusy(true)
    setStreaming('')

    // Same retrieval inputs as Chat.jsx — keeps prompt shape identical so the
    // model behaves the same here as in the persistent chat.
    const retrieved = retrieveDocuments(text, allDocs, documentContents, 5)
    // allMemory and allTopics are memoized at component level — reuse the cached values.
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
    // QuickChat is ephemeral — no persistent conversation, no recentMessages.
    // Pass allDocs so the model sees the document library index.
    // Classify the intent so casual chat ("Hi", "How are you") gets the lighter
    // CASUAL_SYSTEM_MESSAGE instead of the full retrieval prompt with ACTIONS
    // instructions — without this, the small model hallucinates "I've noted
    // that..." style confirmations for every greeting.
    const intent = classifyIntent(text)
    const rc = getCurrentRouteContext()
    // The question goes in too: somebody standing on one page routinely asks
    // about another, and the route alone cannot tell the builder which
    // feature to describe in full.
    let productKnowledge = buildProductKnowledgeBlock(rc, { query: text })
    if (isMoneyFlowRoute(rc?.pathname)) {
      const profileBlock = buildMoneyFlowProfileBlock(moneyFlowOnboarding)
      const planBlock    = buildMoneyFlowPlanBlock(moneyFlowAdvisorPlan, moneyFlowGoals, moneyFlowCheckIns)
      const moneyFlowSection = [profileBlock, planBlock].filter(Boolean).join('\n\n')
      if (moneyFlowSection) productKnowledge = moneyFlowSection + '\n\n---\n\n' + productKnowledge
    }
    const baseSystemMessage = buildSystemMessage(retrieved, text, allMemory, allTopics, allNotes, intent, {}, null, allDocs, [], rc, productKnowledge)
    // Append MCP tool descriptions so the model knows what tools it can call.
    const mcpTools = [
      ...getFlowAIToolDescriptors(),   // §4: read-only Money Flow / profile / connections tools
      ...getActiveMCPTools(),
      ...daemonMCPTools.map(daemonToolToMCPShape),
    ]
    // Skip the tool block for casual chat — same reason as Chat.jsx:
    // injecting 90+ MCP tool descriptions into a "how are you doing" message
    // makes qwen2.5 try to call financial tools instead of answering naturally,
    // which either produces an empty follow-up response or hangs indefinitely.
    const toolBlock = intent !== 'casual_chat' ? buildToolSystemBlock(mcpTools) : ''
    // VS Flow.AI override: skip the FlowAgent retrieval system prompt entirely so
    // the model doesn't receive two competing instruction sets (FlowAgent context
    // vs FLOW.AI synthesis contract). Consume the override — it's single-use.
    const vsSystemOverride = systemOverrideRef.current
    if (vsSystemOverride) systemOverrideRef.current = null
    let systemMessage = vsSystemOverride ?? (toolBlock ? `${baseSystemMessage}\n\n${toolBlock}` : baseSystemMessage)
    if (sentPinnedTools.length > 0) {
      const toolList = sentPinnedTools.map((t) => `"${t.toolName}"`).join(', ')
      systemMessage = `User has pinned ${toolList} as preferred tool(s). If these tools are available and relevant, prefer invoking them over alternatives.\n\n${systemMessage}`
    }
    // Per-page persona: Flow.AI adopts the page's role (money coach on Money Flow,
    // creative studio on Flow Create, travel/markets on Globe…). Skipped for the
    // VS single-contract override so it doesn't get two competing instruction sets.
    if (!vsSystemOverride) {
      systemMessage = `${getAgentPersonaBlock(rc?.pathname)}\n\n${systemMessage}`
    }

    const ctrl = new AbortController()
    abortRef.current = ctrl

    // ── Agent loop ─────────────────────────────────────────────────────────
    // Work that needs more than one pass goes to the 15-step loop, the same one
    // the full Chat view uses. This panel previously could not: it ran a single
    // stream plus one follow-up whose prompt said "please answer using the tool
    // results above", so it was told to conclude rather than continue and could
    // never act on what a tool returned.
    //
    // Write and publish tools still prompt for confirmation — the gate lives in
    // runTool, one layer below, and reaches the app-wide approval dialog that
    // already wraps this panel.
    if (intent === 'tool_use' || looksMultiStep(text) || needsTools(text)) {
      try {
        const { steps, finalAnswer } = await runAgentLoop(text, {
          ctrl,
          memoryContext: allMemory
            .filter((m) => (m.status || 'active') === 'active' && m.content)
            .map((m) => ({ category: String(m.category || 'note'), content: String(m.content) })),
          pinnedToolIds: sentPinnedTools.map((t) => t.id).filter(Boolean),
          // Show each step as it happens. A loop that works silently for a
          // minute is indistinguishable from a hang.
          onEvent: (event) => {
            if (event.type === 'tool_selected') setStreaming(`Using ${event.toolName}…`)
            else if (event.type === 'step_done') setStreaming(`${event.toolName}: ${event.resultSummary}`)
            else if (event.type === 'denied') setStreaming(`${event.toolName} — declined`)
          },
        })
        setMessages((prev) => [...prev, {
          role: 'assistant',
          content: finalAnswer || 'The agent finished without producing an answer.',
          agentSteps: steps,
        }])
      } catch (err) {
        // A failed run says so. Falling through to a one-shot answer here would
        // present a guess as though the work had been done.
        setMessages((prev) => [...prev, {
          role: 'assistant',
          content: `The agent run failed: ${err?.message ?? err}. Nothing was completed, so I have not answered from memory instead.`,
        }])
      } finally {
        setBusy(false)
        setStreaming('')
        abortRef.current = null
      }
      return
    }

    // Asked for the web, go to the web. Previously this fell through to
    // document retrieval, answered from local notes, and closed by suggesting
    // the user search the web — which was the request.
    if (intent === 'web_search') {
      const web = await fetchWebContext(text, ctrl.signal)
      if (web.ok) {
        systemMessage += `\n\n${web.contextText}`
      } else {
        // A failed search is never dressed up as an answer from documents.
        setMessages((prev) => [...prev, { role: 'assistant', content: webFailureMessage(web.reason) }])
        setBusy(false)
        return
      }
    }

    // §4: for data-shaped questions, force a tool-planning pass so the reply is
    // grounded in real numbers from the §3 registry. The model often won't emit
    // a <tool_call> on its own for "what's my safe-to-spend" etc.
    if (!vsSystemOverride && isDataShapedQuestion(text)) {
      try {
        const grounded = await planAndRunFlowAITools(text, ctrl.signal)
        if (grounded) {
          systemMessage += `\n\nGROUNDED TOOL RESULTS — use these real numbers; never invent figures:\n${JSON.stringify(grounded.results, null, 2)}`
        }
      } catch { /* planner is best-effort; fall back to an ungrounded reply */ }
    }

    const llmMessages = [
      { role: 'system', content: systemMessage },
      ...nextHistory.filter((m) => m.role).map((m) => ({ role: m.role, content: m.content })),
    ]

    let assistantText = ''
    // Latency instrumentation — mirrors Chat.jsx so the System page Latency
    // card captures first-token timing from the launcher too (not just /chat).
    mark('llm.request_start')
    let firstToken = true
    try {
      for await (const chunk of streamChat(llmMessages, { signal: ctrl.signal })) {
        if (firstToken) {
          measure('llm.first_token', 'llm.request_start')
          firstToken = false
        }
        assistantText += chunk
        setStreaming(assistantText)
      }
    } catch (streamErr) {
      // Surface the failure as an assistant error bubble so the user knows
      // something went wrong and isn't left staring at a frozen spinner.
      if (!ctrl.signal.aborted) {
        const msg = String(streamErr?.message ?? streamErr)
        const hint = msg === 'ollama_busy'
          ? "Model is busy with another request — your message will be retried automatically."
          : /network|failed to fetch|errno/i.test(msg)
            ? "Couldn't reach the model — is Ollama running? Check Settings → Models."
            : `Generation failed: ${msg}`
        assistantText = `[error] ${hint}`
        setStreaming(assistantText)

        // Auto-retry once after a short pause when the model was just busy
        if (msg === 'ollama_busy' && !ctrl.signal.aborted) {
          await new Promise(r => setTimeout(r, 2500))
          if (!ctrl.signal.aborted) sendRef.current?.()
          return
        }
      }
    }

    // streamChat can return zero tokens without throwing (Ollama unreachable,
    // disabled, or HTTP error). Without this guard the chat goes silent — no
    // error, no response — and the user has no idea what happened.
    if (!assistantText && !ctrl.signal.aborted) {
      assistantText = "[error] Couldn't reach the model — is Ollama running? Check Settings → Models."
      setStreaming(assistantText)
    }

    // ── Tool call execution round ──────────────────────────────────────────
    // If the model emitted any <tool_call> blocks, run them and do one
    // follow-up stream so the final reply incorporates the results.
    if (mcpTools.length > 0 && !ctrl.signal.aborted && assistantText.includes('<tool_call>')) {
      setStreaming('') // clear while tools run
      try {
        const { hasToolCalls, processedText, toolResultBlock } = await processToolCalls(assistantText, daemonToolMapRef.current, getFlowAIToolHandlers())
        if (hasToolCalls && !ctrl.signal.aborted) {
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
              setStreaming(followUpText)
            }
          } catch {}
          assistantText = followUpText || processedText
        } else {
          // Same guard as the main Chat view: a tag that produced no runnable
          // call is machinery leaking into prose, not an answer.
          const cleaned = stripUnrunnableToolCalls(assistantText)
          assistantText = cleaned
            || 'I started to call a tool but did not complete the call, so nothing was run. Ask again and I will retry.'
        }
      } catch { /* tool execution errors are non-fatal */ }
    }

    setBusy(false)
    setStreaming('')

    // Parse and execute fm-action blocks. The model emits
    // <fm-action>{"type":"add_topic",...}</fm-action> for create-topic /
    // save-memory requests. QuickChat is an explicit-request context so we
    // execute them directly without a confirmation gate.
    const executedActions = []
    const fmActionRe = /[<\[(]\s*fm-action\s*[>\])]([\s\S]*?)[<\[(]\s*\/\s*fm-action\s*[>\])]/gi
    let fmMatch
    while ((fmMatch = fmActionRe.exec(assistantText)) !== null) {
      try {
        const action = JSON.parse(fmMatch[1].trim())
        if (action.type === 'add_topic' && action.name) {
          const name = String(action.name).trim()
          const summary = action.summary ? String(action.summary).trim() : 'Added via Flow.AI.'
          addUserTopic({ name, summary, source: 'chat-ai', query: name })
          executedActions.push(`Added topic "${name}"`)
        } else if (action.type === 'save_memory' && action.content) {
          addMemory({ category: action.category || 'research_focus', content: String(action.content).trim(), source: 'chat-ai' })
          executedActions.push('Saved to memory')
        }
      } catch { /* malformed JSON in action block — skip */ }
    }

    // Strip fm-action blocks AND hallucinated confirmations from display text.
    const cleaned = assistantText
      // Strip <fm-action>...</fm-action> AND malformed variants the small model
      // emits: [fm-action]...</fm-action>, [fm-action]...[/fm-action], etc.
      .replace(/[<\[(]\s*fm-action\s*[>\])][\s\S]*?[<\[(]\s*\/\s*fm-action\s*[>\])]/gi, '')
      // Strip UNCLOSED <fm-action> blocks (model emits the opening tag but forgets the closing
      // tag — typically when hallucinating a non-existent tool type like "search_flights").
      // The model always puts the action at the end of its response, so stripping
      // <fm-action> + everything to end-of-line safely removes the leaked JSON.
      .replace(/<fm-action>[^\n<]*/gi, '')
      .replace(/^\s*Done\s*.{0,6}I.{0,2}ve (?:added|created|saved|updated|noted)\b[^\n]*/gim, '')
      .replace(/^\s*The new topic is now available[^\n]*/gim, '')
      .replace(/^\s*I.{0,2}ve (?:added|created|saved|noted) (?:a new topic|the fact)\b[^\n]*/gim, '')
      // Forbidden "I don't have a saved doc on the exact topic of X" — model
      // ignores the FORBIDDEN list in the system prompt. Rewrite to neutral
      // language so the user doesn't see the explicitly banned phrase.
      .replace(
        /I don'?t have (?:a )?saved doc(?:ument)? on the exact topic of\s+["“']?([^"”'.\n!?]+)["”'.!?]?/gi,
        "I don't have $1 saved yet — drop in a link or paste the content and I'll take it from there.",
      )
      .replace(/\n{3,}/g, '\n\n')
      .trim()

    // Build final display text: prefer cleaned prose; fall back to action
    // confirmation when the whole response was action blocks + strip targets.
    const displayText = (cleaned && cleaned.length > 1) ? cleaned : (executedActions.length > 0
      ? `✓ ${executedActions.join(' · ')}`
      : null)

    // Money-domain compliance gate (redesign fix: the classifier → rewrite/block
    // → audit-log pipeline was built and unplugged). Only runs when the active
    // route is /money-flow/* — zero cost elsewhere. Streaming already finished,
    // so the completed message displays immediately and is patched in place if
    // the classifier decides it must be rewritten (advisory) or referred out
    // (transactional). Every routed answer lands in the audit log either way.
    const routeMoneyCompliance = (userText, msgObj) => {
      if (!isMoneyFlowRoute(rc?.pathname)) return
      const content = msgObj?.content
      if (!content || content.startsWith('[error]') || content.startsWith('✓')) return
      routeMoneyResponse(userText, content, 'umbrella')
        .then((routed) => {
          if (!routed || (!routed.wasRewritten && !routed.wasBlocked)) return
          const notice = routed.wasBlocked
            ? '⚖ Compliance: this needed a licensed professional, so the answer was replaced with referral resources.'
            : '⚖ Compliance: rephrased as educational content.'
          setMessages((m) => m.map((x) => (x === msgObj ? { ...x, content: `${routed.text}\n\n${notice}` } : x)))
        })
        .catch(() => { /* router is best-effort; the original answer stands */ })
    }

    if (displayText) {
      const assistantMsg = { role: 'assistant', content: displayText }
      setMessages((m) => [...m, assistantMsg])
      routeMoneyCompliance(text, assistantMsg)
      if (VOICE_CONFIG.enabled) {
        playTtsForReply(displayText).catch(() => {})
      } else {
        playResponseChime()
      }
    } else if (assistantText.trim()) {
      // Strip removed everything and no actions ran. Only show the raw text
      // when it contains no action blocks (otherwise we'd expose raw XML).
      const rawHasActionBlocks = /[<\[(]\s*fm-action\s*[>\]]/.test(assistantText)
      if (!rawHasActionBlocks) {
        const assistantMsg = { role: 'assistant', content: assistantText.trim() }
        setMessages((m) => [...m, assistantMsg])
        routeMoneyCompliance(text, assistantMsg)
      }
    }
  }

  function onKeyDown(e) {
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
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (listening) {
        // Hands-free: set flag so the pendingAutoSend effect fires once Whisper finishes.
        pendingAutoSendRef.current = true
        stopMic()
      } else if (!transcribing) {
        send()
      }
    }
  }

  // Make sure the mic is released when the panel closes.
  useEffect(() => { if (!open && listening) cancelMic() }, [open, listening, cancelMic])

  // ── Persistent, page-aware thread ──────────────────────────────────────
  // Page key of the most recent thread segment (for context dividers).
  const lastPageKeyRef = useRef(getLastMessagePageKey())
  // Mirror the working thread into the persistent store on every change so it
  // survives navigation and reloads — the panel lives at the app shell, so
  // "conversations will not always reset". New turns are stamped with the page
  // they were sent from.
  useEffect(() => {
    replaceConversation(messages, { key: profile.key, label: profile.label, pathname: rc?.pathname || '' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages])
  // Drop a "──── Money Flow ────" divider into the thread when the page's agent
  // role changes between messages, so the context switch is visible.
  useEffect(() => {
    setMessages((prev) => {
      if (!prev.length) { lastPageKeyRef.current = profile.key; return prev }
      if (lastPageKeyRef.current === profile.key) return prev
      lastPageKeyRef.current = profile.key
      const marker = { type: 'page-marker', label: profile.label, pageKey: profile.key }
      const last = prev[prev.length - 1]
      // If the user kept navigating without sending, replace the trailing marker
      // rather than stacking several dividers in a row.
      return last?.type === 'page-marker' ? [...prev.slice(0, -1), marker] : [...prev, marker]
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.key])

  function reset() {
    if (busy) abortRef.current?.abort()
    cancelMic()
    stopVoice()
    setStreaming('')
    setDraft('')
    setBusy(false)
  }

  // Explicit "Clear" — wipes the working thread; the mirror effect then persists
  // the empty thread. (close() deliberately does NOT clear, so the conversation
  // survives navigation and reloads.)
  function clearThread() {
    reset()
    setMessages([])
    lastPageKeyRef.current = profile.key
  }

  function minimize() {
    if (listening) cancelMic()
    setMinimized(true)
  }

  function restore() {
    setMinimized(false)
    setTimeout(() => inputRef.current?.focus(), 50)
  }

  function close() {
    reset()
    setMinimized(false)
    setOpen(false)
  }

  // Broadcast open/mode/width so the shell reflows + BackToTop shifts. Persist the
  // width so the user's chosen size becomes their default on the next launch.
  useEffect(() => {
    setChatPanelState({ open, mode: panelMode, sideWidth })
    savePanelPrefs({ open, minimized, mode: panelMode })
    try { localStorage.setItem('flowagent.chat.sideWidth', String(sideWidth)) } catch { /* ignore */ }
  }, [open, panelMode, sideWidth, minimized])

  // Listen for messages injected from other pages (e.g. VentureFlow "Enhance with Flow.AI")
  useEffect(() => {
    function handleInject(e) {
      const msg = e.detail?.message ?? ''
      if (e.detail?.conceptTarget) setConceptTarget(e.detail.conceptTarget)
      if (e.detail?.systemOverride) systemOverrideRef.current = e.detail.systemOverride
      if (openRef.current) {
        // Panel already open — send directly; setOpen(true) would be a no-op
        // and the flush effect (which depends on open transitioning) would never fire.
        setTimeout(() => sendRef.current?.(msg), 50)
      } else {
        pendingInjectRef.current = msg
        setOpen(true)
      }
    }
    window.addEventListener('fm-chat-inject', handleInject)
    return () => window.removeEventListener('fm-chat-inject', handleInject)
  }, [])

  // Proactive AI messages — pages fire `fm-chat-proactive` to open the panel and
  // seed it with an assistant bubble without fabricating a user turn or calling
  // the AI. Used by onboarding pages to greet the user on arrival.
  useEffect(() => {
    function handleProactive(e) {
      const msg = (e.detail?.message ?? '').trim()
      if (!msg) return
      // Deduplicate: React StrictMode fires effects twice per mount in dev.
      const now = Date.now()
      if (msg === _lastProactiveMsg && now - _lastProactiveAt < 2000) return
      _lastProactiveMsg = msg
      _lastProactiveAt  = now
      if (openRef.current) {
        setMessages((m) => [...m, { role: 'assistant', content: msg }])
      } else {
        pendingProactiveRef.current = msg
        setOpen(true)
      }
      playResponseChime()
    }
    window.addEventListener('fm-chat-proactive', handleProactive)
    return () => window.removeEventListener('fm-chat-proactive', handleProactive)
  }, [])

  // Track the wake-word listener's live status (listening / mic-busy /
  // permission-denied / unavailable …) so the voice panel can show WHY
  // wake word isn't responding instead of failing silently.
  useEffect(() => {
    const onStatus = (e) => setWakeWordStatus(String(e.detail))
    window.addEventListener('fm-wake-word-status', onStatus)
    return () => window.removeEventListener('fm-wake-word-status', onStatus)
  }, [])

  // Listen for wake-word events fired by useWakeWord (mounted at the App root).
  // Mirrors the Ctrl+T path: set pendingMicRef so the open-transition effect
  // calls startMic() automatically once the panel renders.
  useEffect(() => {
    function handleWakeWord() {
      if (openRef.current) return    // panel already open — ignore
      // Release SpeechRecognition mic before Whisper's MediaRecorder grabs it.
      // The 150ms open-transition delay gives Chrome time to release the mic
      // after recognition.stop() before startMic() calls getUserMedia.
      openedByWakeWordRef.current = true
      window.dispatchEvent(new CustomEvent('fm-wake-word-toggle', { detail: false }))
      pendingMicRef.current = true
      setOpen(true)
    }
    window.addEventListener('fm-wake-word', handleWakeWord)
    return () => window.removeEventListener('fm-wake-word', handleWakeWord)
  }, [])

  // Re-enable the background wake-word listener when the panel closes after
  // being opened via wake word (handleWakeWord stopped it to free the mic).
  useEffect(() => {
    if (open) return                          // panel is open — nothing to do yet
    if (!openedByWakeWordRef.current) return  // not opened via wake word — skip
    openedByWakeWordRef.current = false
    // Only re-enable if the user hasn't toggled wake word off while the panel was open
    if (WAKE_WORD_CONFIG.enabled) {
      window.dispatchEvent(new CustomEvent('fm-wake-word-toggle', { detail: true }))
    }
  }, [open])

  // When the panel opens, flush any pending injected message and auto-send
  useEffect(() => {
    if (!open || !pendingInjectRef.current) return
    const text = pendingInjectRef.current
    pendingInjectRef.current = null
    const timer = setTimeout(() => sendRef.current?.(text), 200)
    return () => clearTimeout(timer)
  }, [open])

  // When the panel opens, flush any pending proactive message as a direct
  // assistant bubble — no user turn, no AI pipeline call.
  useEffect(() => {
    if (!open || !pendingProactiveRef.current) return
    const text = pendingProactiveRef.current
    pendingProactiveRef.current = null
    const timer = setTimeout(() => {
      setMessages((m) => [...m, { role: 'assistant', content: text }])
    }, 200)
    return () => clearTimeout(timer)
  }, [open])

  // Resize handle for side panel mode — drag left edge to adjust width
  function onResizePointerDown(e) {
    e.preventDefault()
    const startX = e.clientX
    const startW = sideWidth
    function onMove(ev) {
      // dragging left (negative delta) = wider; dragging right = narrower
      const delta = startX - ev.clientX
      setSideWidth(Math.max(400, Math.min(720, startW + delta)))
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  // Apply the last AI response back to the concept card that triggered the chat
  async function handleApply() {
    if (!conceptTarget) return
    const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant')
    if (!lastAssistant) return
    try {
      const allConcepts = loadVsConcepts({ includeHardDeleted: false })
      const existing = allConcepts.find((c) => c.id === conceptTarget.conceptId)
      if (!existing) {
        setApplyStatus('error')
        setTimeout(() => setApplyStatus(null), 2000)
        return
      }
      const updated = parseConceptUpdate(lastAssistant.content, existing)
      saveVsConcept(updated)
      window.dispatchEvent(new CustomEvent('fm-vs-concept-updated'))
      setApplyStatus('success')
      setTimeout(() => {
        setApplyStatus(null)
        setConceptTarget(null)
      }, 2000)
    } catch {
      setApplyStatus('error')
      setTimeout(() => setApplyStatus(null), 2000)
    }
  }

  // §9 — approval handlers for context-aware commands. "Always allow" persists the
  // action TYPE so future commands of that kind run without a prompt. A plan is an
  // ordered list of steps; state is re-read between steps (getGoals) so a later step
  // can act on what an earlier step created (e.g. add a goal, then fund it).
  function storeForRun() {
    return {
      addSpendEntry, addMoneyFlowGoal, updateMoneyFlowGoal, deleteMoneyFlowGoal, addDocument, addMemory,
      goals: moneyFlowGoals || [],
      getGoals: () => getStoreState().moneyFlowGoals || [],
    }
  }
  async function runStep(step) {
    const act = ACTIONS[step.type]
    if (!act) return { ok: false, msg: 'Unknown action.' }
    try {
      await act.run(step.params, storeForRun())
      return { ok: true, msg: act.summarize(step.params) }
    } catch (err) {
      return { ok: false, msg: err && err.message ? err.message : "Couldn't complete that step." }
    }
  }
  async function runPlan(steps) {
    const results = []
    for (const step of steps) {
      // eslint-disable-next-line no-await-in-loop
      results.push(await runStep(step))
    }
    const ok = results.filter((r) => r.ok).map((r) => r.msg)
    const bad = results.filter((r) => !r.ok).map((r) => r.msg)
    let content
    if (ok.length && !bad.length) {
      content = ok.length === 1 ? `Done. ${ok[0]}` : `Done:\n${ok.map((m, i) => `${i + 1}. ${m}`).join('\n')}`
    } else if (ok.length && bad.length) {
      content = `Did ${ok.length} of ${results.length}:\n${ok.map((m) => `• ${m}`).join('\n')}\nDidn't finish: ${bad.join('; ')}`
    } else {
      content = bad.join(' ') || "Couldn't complete that one — try again, or do it manually."
    }
    setMessages((m) => [...m, { role: 'assistant', content }])
  }
  async function approveAction() {
    if (!pendingAction) return
    const p = pendingAction
    setPendingAction(null)
    await runPlan(p.steps)
  }
  function alwaysAllowAction() {
    if (!pendingAction) return
    const p = pendingAction
    try {
      const cur = JSON.parse(localStorage.getItem('flowai.always_allow') || '[]')
      const types = [...new Set([...cur, ...p.steps.map((s) => s.type)])]
      localStorage.setItem('flowai.always_allow', JSON.stringify(types))
    } catch { /* ignore */ }
    setPendingAction(null)
    runPlan(p.steps)
  }
  function cancelAction() {
    setMessages((m) => [...m, { role: 'assistant', content: 'No worries, cancelled.' }])
    setPendingAction(null)
  }

  sendRef.current = send

  // Rendered inline as an absolute child — the host (network section in
  // FlowAgent.jsx) provides `position: relative`. The wrapper covers the canvas
  // area but uses `pointer-events-none` so graph drag/click still passes
  // through; the button itself opts back in.
  if (!open) {
    return (
      <>
        <style>{`
          @keyframes qcl-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}
          @keyframes qcl-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}
          .qcl-in{animation:qcl-in 0.5s cubic-bezier(.22,1,.36,1) both}
          .qcl-float{animation:qcl-float 4s ease-in-out infinite}
        `}</style>
        <div className="fixed bottom-4 right-4 z-[9999] pointer-events-none">
          {/* Speech bubble — positioned above the launcher button */}
          <div className="qcl-in absolute right-0" style={{ bottom: 'calc(100% + 14px)' }}>
            <div
              className="qcl-float relative rounded-xl rounded-br-sm px-4 py-3 w-[280px]"
              style={{
                background:
                  'linear-gradient(160deg, rgba(20,184,166,0.14) 0%, rgba(99,102,241,0.10) 50%, rgba(217,70,239,0.14) 100%),' +
                  'rgba(8,10,22,0.92)',
                backdropFilter: 'blur(20px) saturate(180%)',
                WebkitBackdropFilter: 'blur(20px) saturate(180%)',
                border: '1px solid rgba(255,255,255,0.15)',
                boxShadow:
                  '0 8px 32px rgba(0,0,0,0.50),' +
                  'inset 0 1px 0 rgba(255,255,255,0.12)',
              }}
            >
              <p className="text-[12.5px] leading-relaxed text-white/80">
                {idleBubble}
              </p>
              {/* Arrow tail — downward, aligned to button centre (right: 24px) */}
              <span aria-hidden style={{
                position:'absolute', bottom:-9, right:15,
                width:0, height:0,
                borderLeft:'9px solid transparent',
                borderRight:'9px solid transparent',
                borderTop:'9px solid rgba(255,255,255,0.15)',
              }} />
              <span aria-hidden style={{
                position:'absolute', bottom:-7, right:16,
                width:0, height:0,
                borderLeft:'8px solid transparent',
                borderRight:'8px solid transparent',
                borderTop:'8px solid rgba(8,10,22,0.92)',
              }} />
            </div>
          </div>
          <button
          onClick={() => setOpen(true)}
          className="pointer-events-auto group relative inline-flex items-center justify-center w-12 h-12 rounded-full text-white transition-transform hover:-translate-y-[2px] hover:scale-[1.04]"
          style={{
            background:
              'linear-gradient(135deg, rgba(20,184,166,0.22) 0%, rgba(99,102,241,0.22) 50%, rgba(217,70,239,0.22) 100%),' +
              'var(--color-bg-glass-strong)',
            backdropFilter: 'blur(28px) saturate(200%)',
            WebkitBackdropFilter: 'blur(28px) saturate(200%)',
            border: '1px solid rgba(255,255,255,0.22)',
            boxShadow:
              '0 12px 32px rgba(0,0,0,0.45),' +
              '0 1px 0 rgba(255,255,255,0.18) inset,' +
              '0 -8px 16px rgba(20,184,166,0.12) inset',
          }}
          title="Talk to FlowAgent (Esc to close)"
          aria-label="Talk to FlowAgent"
        >
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-full"
            style={{
              background:
                'radial-gradient(120% 60% at 50% -10%, rgba(255,255,255,0.40) 0%, rgba(255,255,255,0) 60%)',
            }}
          />
          <Mic size={18} className="relative drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]" />
        </button>
        </div>
      </>
    )
  }

  const isSide = panelMode === 'side'

  return (
    <div
      style={isSide
        ? { position: 'fixed', right: 0, top: 0, bottom: 0, zIndex: 9999, display: 'flex', alignItems: 'stretch' }
        : { position: 'fixed', bottom: 16, right: 16, zIndex: 9999 }
      }
    >
      {isSide && (
        <div
          onPointerDown={onResizePointerDown}
          className="w-1 flex-shrink-0 cursor-col-resize group relative"
          style={{ background: 'rgba(255,255,255,0.05)' }}
        >
          <div className="absolute inset-y-0 -left-1 -right-1 group-hover:bg-indigo-400/20 transition-colors" />
        </div>
      )}
    <div
      id="quick-chat-panel"
      data-fm-feature="quick-chat"
      className={`flex flex-col${isSide ? '' : ' w-[min(420px,calc(100vw-2rem))]'} ${minimized ? 'rounded-xl' : isSide ? '' : 'rounded-xl'}`}
      style={isSide
        ? {
            width: sideWidth,
            background:
              'linear-gradient(160deg, rgba(20,184,166,0.10) 0%, rgba(99,102,241,0.07) 50%, rgba(217,70,239,0.10) 100%),' +
              'rgba(8,10,22,0.92)',
            backdropFilter: 'blur(8px) saturate(140%)',
            WebkitBackdropFilter: 'blur(8px) saturate(140%)',
            borderLeft: '1px solid rgba(255,255,255,0.13)',
            boxShadow: '-8px 0 32px rgba(0,0,0,0.45)',
          }
        : {
            maxHeight: minimized ? 'none' : 'min(60vh, 600px)',
            background:
              'linear-gradient(160deg, rgba(20,184,166,0.10) 0%, rgba(99,102,241,0.07) 50%, rgba(217,70,239,0.10) 100%),' +
              'rgba(8,10,22,0.78)',
            backdropFilter: 'blur(8px) saturate(140%)',
            WebkitBackdropFilter: 'blur(8px) saturate(140%)',
            border: '1px solid rgba(255,255,255,0.13)',
            boxShadow:
              '0 24px 80px rgba(0,0,0,0.55),' +
              '0 1px 0 rgba(255,255,255,0.14) inset,' +
              '0 -1px 0 rgba(0,0,0,0.4) inset',
          }
      }
    >
      <header
        className={`flex items-center gap-2 px-4 py-3 flex-shrink-0 ${minimized ? 'cursor-pointer' : 'border-b border-white/[0.08]'}`}
        style={{ background: 'rgba(255,255,255,0.03)' }}
        onClick={minimized ? restore : undefined}
      >
        <Sparkles size={14} className="text-[color:var(--color-creator)]" />
        <span className="text-sm font-medium text-white">Ask Flow.AI</span>
        {minimized && messages.length > 0 && (
          <span className="text-[11px] text-white/30 ml-1">· {messages.length} message{messages.length !== 1 ? 's' : ''}</span>
        )}
        {/* Minimising asks to stop reading the panel; it does not grant
            permission to hide a question FlowAI is waiting on. */}
        {minimized && pendingMemoryCount > 0 && (
          <span
            className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full ml-1"
            style={{ background: 'rgba(251,191,36,0.18)', color: 'rgb(252,211,77)' }}
            title={`${pendingMemoryCount} memory permission request${pendingMemoryCount !== 1 ? 's' : ''} waiting — click to open`}
          >
            {pendingMemoryCount} to approve
          </span>
        )}
        <span className="ml-auto inline-flex items-center gap-1">
          {messages.length > 0 ? (
            <button
              onClick={clearThread}
              className="text-[11px] text-white/50 hover:text-white px-2 py-1 rounded-lg hover:bg-white/[0.06]"
              title="Clear this thread"
            >
              Clear
            </button>
          ) : null}

          {/* ── Voice options menu ──────────────────────────────────── */}
          <div ref={voiceMenuRef} className="relative">
            <button
              onClick={(e) => { e.stopPropagation(); setVoiceMenuOpen((v) => !v) }}
              className={`relative p-1.5 rounded-lg transition-colors hover:bg-white/[0.08] ${
                voiceMenuOpen ? 'text-white bg-white/[0.06]' : 'text-white/60 hover:text-white'
              }`}
              aria-label="Voice options"
              title="Voice options"
            >
              <AudioLines size={14} />
              {/* Dot indicator — glows when any voice mode is active */}
              {(voiceOn || wakeWordOn) && (
                <span className={`absolute bottom-0.5 right-0.5 w-1.5 h-1.5 rounded-full ${wakeWordOn ? 'bg-violet-400' : 'bg-emerald-400'}`} />
              )}
            </button>

            {voiceMenuOpen && (
              <div
                className="absolute right-0 top-full mt-1.5 z-[10000] w-[264px] rounded-lg border border-white/[0.10] overflow-hidden"
                style={{
                  background: 'linear-gradient(160deg, rgba(15,17,30,0.98) 0%, rgba(8,10,20,0.99) 100%)',
                  backdropFilter: 'blur(40px) saturate(180%)',
                  WebkitBackdropFilter: 'blur(40px) saturate(180%)',
                  boxShadow: '0 16px 48px rgba(0,0,0,0.60), inset 0 1px 0 var(--color-bg-glass-strong)',
                }}
              >
                {/* ── Voice Modes ──────────────────────────────────────── */}
                <p className="px-3 pt-2.5 pb-1 text-[10px] font-semibold tracking-widest text-white/25 uppercase">Voice Modes</p>

                {/* Row 1: Voice-activated conversational flow */}
                <div className="flex items-center gap-3 px-3 py-2.5">
                  <div className="flex-1 min-w-0">
                    <p className="text-[12px] font-medium text-white/90 leading-tight">Voice-activated flow</p>
                    <p className="text-[10px] text-white/35 mt-0.5">Hands-free conversation mode</p>
                  </div>
                  {isWakeWordSupported() ? (
                    <button
                      type="button"
                      onClick={() => {
                        const next = !wakeWordOn
                        setWakeWordEnabled(next)
                        setWakeWordOn(next)
                        window.dispatchEvent(new CustomEvent('fm-wake-word-toggle', { detail: next }))
                      }}
                      className={`flex-shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors ${
                        wakeWordOn
                          ? 'bg-violet-500/20 text-violet-300 hover:bg-violet-500/30'
                          : 'bg-white/[0.06] text-white/40 hover:bg-white/[0.10] hover:text-white/70'
                      }`}
                    >
                      {wakeWordOn ? 'On' : 'Off'}
                    </button>
                  ) : (
                    <span className="flex-shrink-0 text-[11px] text-white/20 bg-white/[0.04] px-2 py-0.5 rounded-full">Unavailable</span>
                  )}
                </div>

                {/* Wake word phrase editor — only shown when wake word is supported */}
                {isWakeWordSupported() && (
                  <div className="px-3 pb-2.5 pt-0.5">
                    <label className="block text-[10px] text-white/30 mb-1">Wake phrase</label>
                    <input
                      type="text"
                      value={wakeWordPhrase}
                      onChange={(e) => setWakeWordPhrase(e.target.value)}
                      onBlur={(e) => {
                        const val = e.target.value.trim() || 'FlowAgent'
                        setWakeWordPhrase(val)
                        setWakeWord(val)
                        window.dispatchEvent(new CustomEvent('fm-wake-word-phrase', { detail: val }))
                      }}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur() }}
                      spellCheck={false}
                      className="w-full rounded-md px-2 py-1 text-[12px] text-white/80 bg-white/[0.06] border border-white/[0.10] focus:outline-none focus:border-violet-500/50 focus:bg-white/[0.09] transition-colors"
                      placeholder="FlowAgent"
                    />
                  </div>
                )}

                {/* Live listener status — surfaces WHY wake word isn't responding
                    (mic blocked, slot contention, no speech service) instead of
                    the old silent failure. */}
                {isWakeWordSupported() && wakeWordOn && (
                  wakeWordStatus === 'listening' ? (
                    <p className="px-3 pb-2 text-[10px] leading-snug text-violet-300/90">
                      Listening for “{wakeWordPhrase}”
                    </p>
                  ) : WAKE_STATUS_UI[wakeWordStatus] ? (
                    <p className={`px-3 pb-2 text-[10px] leading-snug ${WAKE_STATUS_UI[wakeWordStatus].cls}`}>
                      {WAKE_STATUS_UI[wakeWordStatus].text}
                    </p>
                  ) : null
                )}

                <div className="mx-3 h-px bg-white/[0.05]" />

                {/* Row 2: Mic button transcription */}
                <div className="flex items-center gap-3 px-3 py-2.5">
                  <div className="flex-1 min-w-0">
                    <p className="text-[12px] font-medium text-white/90 leading-tight">Mic transcription</p>
                    <p className="text-[10px] text-white/35 mt-0.5">Click mic button to dictate</p>
                  </div>
                  {speechSupported
                    ? <span className="flex-shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400">Active</span>
                    : <span className="flex-shrink-0 text-[11px] text-white/20 bg-white/[0.04] px-2 py-0.5 rounded-full">Unavailable</span>
                  }
                </div>

                <div className="mx-3 h-px bg-white/[0.05]" />

                {/* Row 3: Keyboard hotkey transcription */}
                <div className="flex items-center gap-3 px-3 py-2.5">
                  <div className="flex-1 min-w-0">
                    <p className="text-[12px] font-medium text-white/90 leading-tight">Hotkey transcription</p>
                    <p className="text-[10px] text-white/35 mt-0.5">
                      <kbd className="px-1 py-0.5 rounded bg-white/[0.07] text-white/50 font-mono text-[10px]">Ctrl+T</kbd>
                      {' '}start · stop
                    </p>
                  </div>
                  {speechSupported
                    ? <span className="flex-shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400">Active</span>
                    : <span className="flex-shrink-0 text-[11px] text-white/20 bg-white/[0.04] px-2 py-0.5 rounded-full">Unavailable</span>
                  }
                </div>

                <div className="mx-3 h-px bg-white/[0.05]" />

                {/* Row 4: Voice response (TTS playback) */}
                <div className="flex items-center gap-3 px-3 py-2.5">
                  <div className="flex-1 min-w-0">
                    <p className="text-[12px] font-medium text-white/90 leading-tight">Voice response</p>
                    <p className="text-[10px] text-white/35 mt-0.5 truncate">
                      {voiceOn
                        ? (VOICE_PRESETS.find((v) => v.id === voicePresetId) ?? { label: 'Custom' }).label
                        : 'Speak AI replies aloud'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !voiceOn
                      setVoiceEnabled(next)
                      setVoiceOn(next)
                      if (!next) stopVoice()
                    }}
                    className={`flex-shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors ${
                      voiceOn
                        ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                        : 'bg-white/[0.06] text-white/40 hover:bg-white/[0.10] hover:text-white/70'
                    }`}
                  >
                    {voiceOn ? 'On' : 'Off'}
                  </button>
                </div>

                {/* Voice preset picker — shown only when voice is on */}
                {voiceOn && (
                  <div className="px-3 pb-2 pt-0.5">
                    <label className="block text-[10px] text-white/30 mb-1">Voice preset</label>
                    <div className="flex flex-wrap gap-1">
                      {VOICE_PRESETS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setVoiceId(p.id)
                            setVoicePresetId(p.id)
                          }}
                          title={p.desc}
                          className={`text-[10px] px-2 py-0.5 rounded-full transition-colors ${
                            voicePresetId === p.id
                              ? 'bg-emerald-500/25 text-emerald-300 font-semibold'
                              : 'bg-white/[0.06] text-white/45 hover:bg-white/[0.12] hover:text-white/70'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="mx-3 h-px bg-white/[0.05]" />

                {/* Silence timeout slider (conversational mode) */}
                <div className="px-3 py-2.5 pb-3">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[10px] text-white/30">Auto-send pause</label>
                    <span className="text-[10px] text-white/40 tabular-nums">{silenceMs} ms</span>
                  </div>
                  <input
                    type="range"
                    min={300}
                    max={2000}
                    step={100}
                    value={silenceMs}
                    onChange={(e) => {
                      const v = Number(e.target.value)
                      setSilenceMsState(v)
                      setSilenceMs(v)
                    }}
                    className="w-full h-1 accent-emerald-400 cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-white/20 mt-0.5">
                    <span>Fast (300ms)</span>
                    <span>Slow (2s)</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={() => setPanelMode(isSide ? 'floating' : 'side')}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08]"
            aria-label={isSide ? 'Float panel' : 'Dock to side'}
            title={isSide ? 'Float panel' : 'Dock to side panel'}
          >
            {isSide ? <Minimize2 size={14} /> : <PanelRight size={14} />}
          </button>
          {!isSide && (
            <button
              onClick={(e) => { e.stopPropagation(); minimized ? restore() : minimize() }}
              className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08]"
              aria-label={minimized ? 'Restore' : 'Minimize'}
              title={minimized ? 'Restore' : 'Minimize'}
            >
              {minimized ? <ChevronDown size={14} style={{ transform: 'rotate(180deg)' }} /> : <ChevronDown size={14} />}
            </button>
          )}
          <button
            onClick={close}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.08]"
            aria-label="Close"
            title="Close"
          >
            <X size={14} />
          </button>
        </span>
      </header>

      {!minimized && <div
        ref={scrollRef}
        className="flex-1 overflow-auto px-4 py-3 space-y-3 min-h-[80px]"
        onScroll={onScrollMessages}
        onWheel={(e) => e.stopPropagation()}
      >
        {messages.length === 0 && !streaming ? (
          <p className="text-[13px] text-white/45">
            Ask anything about your topics, documents, or memory. Replies use the same retrieval as the main chat — and will speak aloud if Voice responses is on.
          </p>
        ) : null}
        {messages.map((m, i) =>
          m.type === 'page-marker' ? (
            <PageDivider key={i} label={m.label} />
          ) : (
            <Bubble key={i} role={m.role} text={m.content} />
          ),
        )}
        {streaming ? <Bubble role="assistant" text={streaming} streaming /> : null}
        {busy && !streaming ? (
          <div className="inline-flex items-center gap-2 text-[12px] text-white/45">
            <Loader2 size={11} className="animate-spin" /> thinking…
          </div>
        ) : null}
        {/* Permission requests sit at the foot of the conversation — asking in
            a room the user is not standing in is the same as not asking. */}
        <MemoryPermissionInbox compact max={2} />
      </div>}

      {/* ── Apply to concept banner ───────────────────────────────────── */}
      {!minimized && conceptTarget && !busy && messages.some((m) => m.role === 'assistant') && (
        <div className="px-3 pb-1 flex-shrink-0">
          <div
            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg"
            style={{ background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.18)' }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Zap size={11} className="text-amber-400/80 flex-shrink-0" />
              <span className="text-[11px] text-amber-200/80 truncate">
                Apply to &ldquo;{conceptTarget.displayName}&rdquo;?
              </span>
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
              {applyStatus === 'success' ? (
                <span className="text-[11px] text-emerald-400 font-medium px-2">✓ Applied</span>
              ) : applyStatus === 'error' ? (
                <span className="text-[11px] text-red-400 font-medium px-2">Not found</span>
              ) : (
                <button
                  onClick={handleApply}
                  className="text-[11px] font-medium px-2.5 py-1 rounded-md transition-colors"
                  style={{ background: 'rgba(251,191,36,0.15)', color: 'rgb(252,211,77)' }}
                  onMouseOver={(e) => { e.currentTarget.style.background = 'rgba(251,191,36,0.25)' }}
                  onMouseOut={(e) => { e.currentTarget.style.background = 'rgba(251,191,36,0.15)' }}
                >
                  Apply →
                </button>
              )}
              <button
                onClick={() => { setConceptTarget(null); setApplyStatus(null) }}
                className="p-1 rounded-md text-white/25 hover:text-white/55 transition-colors"
                aria-label="Dismiss"
              >
                <X size={11} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* §9 — approval gate for context-aware commands */}
      {!minimized && pendingAction && (
        <div className="px-3 pb-1 flex-shrink-0">
          <div className="rounded-lg border border-[rgba(45,212,191,0.25)] bg-[rgba(45,212,191,0.07)] p-3">
            <p className="mb-1 text-[11px] uppercase tracking-wide text-white/40">
              {pendingAction.steps.length > 1 ? `Flow.AI wants to do ${pendingAction.steps.length} things` : 'Flow.AI wants to'}
            </p>
            {pendingAction.steps.length > 1 ? (
              <ol className="mb-2.5 list-decimal space-y-0.5 pl-4 text-[13px] text-white/85">
                {pendingAction.steps.map((s, i) => (
                  <li key={i}>{ACTIONS[s.type].summarize(s.params)}</li>
                ))}
              </ol>
            ) : (
              <p className="mb-2.5 text-[13px] text-white/85">{ACTIONS[pendingAction.steps[0].type].summarize(pendingAction.steps[0].params)}</p>
            )}
            <div className="flex items-center gap-2">
              <button
                onClick={approveAction}
                className="rounded-md border border-[rgba(45,212,191,0.4)] bg-[rgba(45,212,191,0.18)] px-3 py-1 text-[12px] font-medium text-[#5eead4] transition-all hover:brightness-110"
              >
                {pendingAction.steps.length > 1 ? 'Approve all' : 'Approve'}
              </button>
              <button
                onClick={alwaysAllowAction}
                title="Run this and skip the prompt for this kind of action from now on"
                className="rounded-md border border-white/[0.12] px-3 py-1 text-[12px] text-white/70 transition-colors hover:text-white hover:border-white/25"
              >
                Always allow
              </button>
              <button
                onClick={cancelAction}
                className="rounded-md border border-white/[0.12] px-3 py-1 text-[12px] text-white/60 transition-colors hover:text-white/85"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {!minimized && <footer className="px-3 py-3 border-t border-white/[0.06] flex flex-col gap-1.5 flex-shrink-0">
        {micError ? (
          <p className="text-[11px] text-amber-300/80 px-1">{micError}</p>
        ) : null}

        {/* ── Voice status bar ──────────────────────────────────────── */}
        {(listening || transcribing) && (
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-rose-500/25 bg-rose-500/10">
            <div className="flex items-center gap-2">
              <span className="relative flex h-2 w-2 flex-shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-70" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-400" />
              </span>
              <span className="text-[11px] font-medium text-rose-200">
                {listening ? 'Listening…' : 'Transcribing…'}
              </span>
            </div>
            {listening && (
              <div className="flex items-center gap-3 text-[10px] text-rose-300/55 font-mono">
                <span>Enter → stop & send</span>
                <span className="text-rose-300/30">·</span>
                <span>Ctrl+T → stop only</span>
              </div>
            )}
          </div>
        )}

        {/* Pinned tool chips */}
        {pinnedTools.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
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

        {/* Context-page pill — shows which page + which agent persona is active */}
        {(() => {
          const pillLabel =
            profile.key !== 'general'
              ? profile.label
              : rc?.viewName && rc.viewName !== 'FlowAgent' && rc.viewName !== 'Chat (Full)'
                ? rc.viewName
                : null
          if (!pillLabel) return null
          return (
            <div>
              <span
                className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full"
                style={{ background: `${profile.accent}1f`, color: profile.accent, border: `1px solid ${profile.accent}3a` }}
                title="Flow.AI is tuned for this page"
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: profile.accent }} aria-hidden="true" />
                {pillLabel}
                {rc?.focus?.label && ` · ${rc.focus.label}`}
              </span>
            </div>
          )
        })()}

        {/* Input box wrapper — relative so picker can anchor to it */}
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

        {/* Unified input box — textarea + buttons inside one container */}
        <div className={`flex flex-col rounded-lg bg-white/[0.05] transition-all border ${
          listening
            ? 'border-rose-500/40 bg-rose-500/[0.04] shadow-[0_0_0_2px_rgba(244,63,94,0.08)]'
            : 'border-white/[0.07] focus-within:bg-white/[0.07] focus-within:border-white/[0.12]'
        }`}>
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(e) => {
              const val = e.target.value
              setDraft(val)
              rebaseMic(val)
              const cursor = e.target.selectionStart ?? val.length
              const before = val.slice(0, cursor)
              const match  = before.match(/#(\w*)$/)
              if (match) {
                setToolQuery(match[1].toLowerCase())
                setPickerOpen(true)
                setPickerIdx(0)
              } else {
                setPickerOpen(false)
                setToolQuery('')
              }
            }}
            onKeyDown={onKeyDown}
            rows={2}
            placeholder={
              listening    ? 'Listening… Enter to stop & send · Ctrl+T to stop only'
              : transcribing ? 'Transcribing with Whisper…'
              : pinnedTools.length
                ? `Message with ${pinnedTools.map((t) => '#' + t.toolName).join(', ')} pinned…`
                : 'Ask FlowAgent… type # to pin a tool · Ctrl+T to dictate'
            }
            className="w-full text-[13px] leading-relaxed text-white/90 bg-transparent px-3 pt-3 pb-1 outline-none placeholder:text-white/25 resize-none"
          />
          <div className="flex items-center justify-between gap-1 px-2 pb-2">
            {/* Model picker — bottom left */}
            <div ref={modelPickerRef} className="relative">
              <button
                type="button"
                onClick={() => availableModels.length > 0 && setModelPickerOpen((v) => !v)}
                className="inline-flex items-center gap-1 text-[10px] text-white/35 hover:text-white/60 transition-colors"
                title={availableModels.length === 0 ? 'No models discovered' : 'Switch model'}
              >
                <Sparkles size={9} className="flex-shrink-0" />
                <span className="truncate max-w-[120px]">{model}</span>
                {availableModels.length > 1 && <ChevronDown size={9} className={`flex-shrink-0 transition-transform ${modelPickerOpen ? 'rotate-180' : ''}`} />}
              </button>
              {modelPickerOpen && availableModels.length > 0 && (
                <div
                  className="absolute left-0 bottom-full mb-1 z-50 min-w-[180px] rounded-lg border border-white/10 py-1 overflow-auto max-h-[200px]"
                  style={{
                    background: 'linear-gradient(160deg, rgba(15,17,28,0.97) 0%, rgba(8,10,18,0.99) 100%)',
                    backdropFilter: 'blur(40px) saturate(180%)',
                    WebkitBackdropFilter: 'blur(40px) saturate(180%)',
                    boxShadow: '0 12px 32px rgba(0,0,0,0.55), inset 0 1px 0 var(--color-bg-glass-strong)',
                  }}
                >
                  {availableModels.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onChangeModel(m)}
                      className={`w-full px-3 py-1.5 text-[11px] text-left flex items-center gap-2 hover:bg-white/[0.06] transition-colors ${
                        m === model ? 'text-[color:var(--color-creator)]' : 'text-white/80'
                      }`}
                    >
                      <Check size={10} className={m === model ? 'opacity-100' : 'opacity-0'} />
                      <span className="truncate">{m}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {/* Right-side buttons */}
            <div className="flex items-center gap-1">
            {speechSupported ? (
              <button
                onClick={toggleMic}
                disabled={busy || transcribing}
                className={`p-1.5 rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  listening
                    ? 'bg-rose-500/25 text-rose-200 hover:bg-rose-500/35'
                    : 'text-white/40 hover:text-white hover:bg-white/[0.08]'
                }`}
                aria-label={listening ? 'Stop recording' : 'Start dictation (Ctrl+T)'}
                title={listening ? 'Stop recording — Ctrl+T (review) · Enter (send)' : 'Dictate (Ctrl+T)'}
              >
                {listening ? (
                  <span className="relative inline-flex items-center gap-[2px]" style={{ width: 28, height: 16 }}>
                    {[0.55, 0.85, 1, 0.85, 0.55].map((scale, i) => {
                      const h = Math.max(3, Math.round(audioLevel * 14 * scale + (audioLevel < 0.02 ? 3 : 0)))
                      return (
                        <span
                          key={i}
                          className="inline-block rounded-full bg-rose-400"
                          style={{ width: 3, height: h, transition: 'height 60ms ease-out', flexShrink: 0 }}
                        />
                      )
                    })}
                  </span>
                ) : transcribing ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Mic size={13} />
                )}
              </button>
            ) : (
              <button
                disabled
                className="p-1.5 rounded-md text-white/20 cursor-not-allowed"
                aria-label="Mic unavailable"
                title="This browser doesn't support speech recognition"
              >
                <MicOff size={13} />
              </button>
            )}
            {busy || voicePlaying ? (
              <button
                onClick={stopAll}
                className="p-1.5 rounded-md text-rose-100 bg-rose-500/25 hover:bg-rose-500/35 transition-colors"
                aria-label="Stop"
                title={busy ? 'Stop generating (Esc)' : 'Stop voice (Esc)'}
              >
                <Square size={13} fill="currentColor" />
              </button>
            ) : (
              <button
                onClick={() => send()}
                disabled={!draft.trim()}
                className="btn btn-primary px-2.5 py-1.5 text-[12px] disabled:opacity-40 disabled:cursor-not-allowed"
                aria-label="Send"
                title="Send (Enter)"
              >
                <Send size={12} />
              </button>
            )}
            </div>
          </div>
        </div>
        </div>{/* /relative input wrapper */}
      </footer>}
    </div>
    </div>
  )
}

// Strip any fake absolute FlowAgent URLs the model generates despite instructions.
// e.g. https://flowagent.com/discover → /discover
// FlowAgent is a local app with no hosted domain — all internal links are relative paths.
function normalizeFlowAgentUrls(text) {
  return text.replace(/https?:\/\/flowagent\.[a-z]+(\.[a-z]+)?(\/[^)\s"']*)?/gi, (_, _tld, path) => path || '/')
}

// Context divider shown in the thread when the page's agent role changes.
function PageDivider({ label }) {
  return (
    <div className="flex items-center gap-2 py-1 select-none" aria-hidden="true">
      <span className="h-px flex-1 bg-white/10" />
      <span className="text-[10px] uppercase text-white/35">{label}</span>
      <span className="h-px flex-1 bg-white/10" />
    </div>
  )
}

// Small robot avatar shown to the left of Flow AI (assistant) messages.
function BotAvatar() {
  return (
    <div
      className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[rgba(168,85,247,0.18)] text-[#c4b5fd] ring-1 ring-[rgba(168,85,247,0.3)]"
      aria-hidden="true"
    >
      <Bot size={14} />
    </div>
  )
}

// Hover-revealed copy button for an assistant response.
function CopyButton({ text }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard?.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard unavailable — ignore */ }
  }
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? 'Copied' : 'Copy response'}
      title={copied ? 'Copied' : 'Copy'}
      className="absolute right-1 top-1 rounded p-1 text-white/30 opacity-0 transition-all hover:bg-white/[0.06] hover:text-white/75 focus:opacity-100 group-hover:opacity-100"
    >
      {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
    </button>
  )
}

function Bubble({ role, text, streaming }) {
  const isUser = role === 'user'
  if (!text) {
    return (
      <div className={`flex gap-2 ${isUser ? 'justify-end' : 'justify-start'}`}>
        {!isUser ? <BotAvatar /> : null}
        <div className={`max-w-[85%] rounded-xl px-3.5 py-2 text-[13px] leading-relaxed ${isUser ? 'bg-[rgba(94,234,212,0.18)] text-white' : 'bg-white/[0.05] text-white/90'}`}>
          {streaming ? <span className="text-white/40 italic">…</span> : null}
        </div>
      </div>
    )
  }

  // User messages: plain text, copy button on hover (matches assistant bubble UX)
  if (isUser) {
    return (
      <div className="flex justify-end group">
        <div className="relative max-w-[85%] rounded-xl px-3.5 py-2 pr-7 text-[13px] leading-relaxed whitespace-pre-wrap bg-[rgba(94,234,212,0.18)] text-white">
          {text}
          <CopyButton text={text} />
        </div>
      </div>
    )
  }

  // Assistant messages: robot avatar on the left, then the bubble. Normalize fake
  // URLs, render inline markdown (bold, italic, code, links) preserving line
  // breaks, and offer a hover copy button (hidden while still streaming).
  const normalized = normalizeFlowAgentUrls(text)
  const lines = normalized.split('\n')
  return (
    <div className="group flex justify-start gap-2">
      <BotAvatar />
      <div className="relative max-w-[85%] rounded-xl px-3.5 py-2 pr-7 text-[13px] leading-relaxed bg-white/[0.05] text-white/90">
        {lines.map((line, i) => (
          <span key={i}>
            {renderInlineText(line)}
            {i < lines.length - 1 && <br />}
          </span>
        ))}
        {!streaming ? <CopyButton text={normalized} /> : null}
      </div>
    </div>
  )
}
