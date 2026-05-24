# FlowAI Voice Architecture Spec

## Overview

FlowAI voice should be implemented as a daemon-orchestrated capability rather than a browser-only feature.[cite:2075][cite:2083] The browser should handle microphone capture and audio playback, while the daemon owns speech-to-text, large language model execution, text-to-speech generation, logging, approvals, and durable persistence.[cite:2082][cite:2075] This keeps FlowAI aligned with the broader product direction of a local operator system powered by Ollama, Desktop Commander, and daemon-backed execution history.[cite:1977][cite:1981][cite:1923]

The recommended v1 scope is push-to-talk voice input with optional spoken responses, not always-listening or real-time interruption-heavy voice conversation.[cite:2044][cite:1923] The goal is to make FlowAI more useful as an operator interface for task creation, summaries, troubleshooting, and tool-aware actions rather than shipping voice as a novelty layer.[cite:1840][cite:1980]

## Product Goals

FlowAI voice should help the user operate the system faster and more naturally in moments where typing is slower or less convenient.[cite:1840] High-value examples include creating tasks, asking for status summaries, turning rough ideas into structured outputs, triggering approved local actions, and speaking responses back when useful.[cite:1923][cite:1981]

The voice layer should follow the same trust model as the rest of FlowAI: clear state transitions, durable logs, explicit approvals for sensitive actions, and graceful degradation when a dependency is unavailable.[cite:2044][cite:1923][cite:2075] Voice should never bypass the existing approval model for Desktop Commander or other privileged tools.[cite:1978][cite:1981]

## Recommended v1 Stack

| Layer | Responsibility | Recommended v1 choice |
|---|---|---|
| UI | Push-to-talk capture, transcript display, playback controls | React FlowAI interface |
| STT | Convert recorded audio to text | faster-whisper local or Whisper-compatible service |
| LLM | Interpret transcript, reason, respond | Ollama[cite:1977] |
| TTS | Convert approved text reply to speech | OpenAI TTS first, local TTS later |
| Orchestration | Jobs, logs, approvals, persistence | FlowAI daemon[cite:2082][cite:2075] |
| Local actions | File, terminal, local operator tasks | Desktop Commander with approval[cite:1981][cite:1978] |

The fastest shippable version is local or daemon-accessible speech-to-text, Ollama for response generation, and OpenAI TTS for playback.[cite:1977][cite:1840] A more privacy-focused second phase can swap TTS to a local engine such as Piper while keeping the same orchestration contract.[cite:2050][cite:2075]

## Architecture Boundary

### Browser responsibilities

The browser should only do what is naturally browser-side:[cite:2083]
- microphone permission request
- short audio recording
- upload or stream audio to the daemon
- render transcript, response text, and execution states
- play returned audio
- surface approvals, errors, and logs

The browser should not be the source of truth for voice history, action execution, or delivery logs.[cite:2075][cite:1923] Local UI state is acceptable for ephemeral controls such as whether the mic button is depressed or whether auto-speak is toggled for the current session.[cite:2075]

### Daemon responsibilities

The daemon should own the voice pipeline end to end once audio leaves the browser.[cite:2082][cite:2075] That includes:
- receiving audio input
- running or delegating STT
- storing transcript and metadata
- invoking Ollama with FlowAI context
- deciding whether the result is plain response, workflow suggestion, or action request
- requesting approval where required
- running approved tools
- generating speech audio for the final reply
- logging every stage durably

This matches the broader FlowAI architecture where runtime behavior, persistence, and audited execution belong to the daemon instead of the browser.[cite:2082][cite:2083]

## Voice Modes

### Mode 1: Push-to-talk assistant

This is the recommended v1 mode.[cite:2044] The user presses a mic button, records a short utterance, releases, and waits for FlowAI to transcribe and respond. This keeps complexity low and avoids always-on listening, wake-word handling, barge-in support, and constant audio streaming.[cite:2044]

### Mode 2: Speak responses

This should be an optional toggle. Some responses, such as quick confirmations, summaries, and check-ins, benefit from audio playback, while longer outputs may be better left as text.[cite:1840] The reply should always exist as text first, then optionally become audio so the system preserves a readable audit trail.[cite:1923]

### Mode 3: Real-time voice agent

This should be deferred until after v1.[cite:2044] Real-time conversational voice requires streaming STT, streaming LLM output, incremental TTS, interruption handling, turn detection, and much tighter latency management than the push-to-talk model.[cite:2044]

## Primary Use Cases

| Use case | Voice input example | Outcome |
|---|---|---|
| Task capture | “Create a task for tomorrow at 9 to review trades.” | Task draft or scheduled task[cite:1923] |
| Daily summary | “What failed today?” | Error and workflow summary from logs[cite:1923] |
| Idea capture | “Turn this app idea into a spec.” | Structured draft or routed workflow[cite:1840][cite:1979] |
| Status query | “Is Ollama running?” | Daemon/tool health answer or action suggestion[cite:2082] |
| Local action request | “Open the connections log.” | Approval-gated tool execution[cite:1981][cite:1978] |

The product goal is not just spoken chat. The product goal is faster operation of FlowAI as a task, workflow, and local-action system.[cite:1980][cite:1840]

## End-to-End Flow

1. User presses the mic button and records audio in the browser.
2. Browser sends audio plus session metadata to the daemon.[cite:2083]
3. Daemon runs STT and stores transcript and confidence metadata.
4. Daemon sends transcript into the FlowAI reasoning pipeline with memory, task context, and available tools.[cite:1977][cite:1923]
5. FlowAI returns one of three outcomes: plain response, suggested workflow/action, or approval-required action.[cite:2044][cite:1981]
6. If no approval is required, the daemon completes the task and prepares the final reply.
7. If approval is required, the browser shows an approval surface before any privileged action runs.[cite:1978]
8. Daemon optionally generates TTS audio for the final response.
9. Browser displays the text result, plays audio if enabled, and shows a durable execution record.[cite:1923][cite:2075]

## State Model

Voice interactions should use explicit lifecycle states so they are inspectable and debuggable.[cite:1923][cite:2044]

Suggested states:
- `idle`
- `recording`
- `uploading_audio`
- `transcribing`
- `thinking`
- `awaiting_approval`
- `executing_action`
- `generating_voice`
- `completed`
- `failed`
- `cancelled`

A successful response should not skip directly from recording to completed. Each meaningful step should be visible in UI and durable logs so the user can tell what happened and where failures occurred.[cite:1923][cite:2077]

## Daemon API Surface

### Suggested endpoints

| Method | Route | Purpose |
|---|---|---|
| `POST` | `/api/voice/transcribe` | Accept recorded audio and return transcript job/result |
| `POST` | `/api/voice/respond` | Create a voice-driven FlowAI run from transcript |
| `POST` | `/api/voice/speak` | Convert response text to audio |
| `POST` | `/api/voice/run` | Combined transcribe → reason → optional TTS flow |
| `GET` | `/api/voice/runs/:id` | Fetch run detail and status |
| `POST` | `/api/voice/runs/:id/approve` | Approve pending privileged action |
| `POST` | `/api/voice/runs/:id/reject` | Reject pending privileged action |
| `GET` | `/api/voice/health` | Check STT/TTS/LLM availability |
| `GET` | `/api/voice/settings` | Fetch current voice preferences |
| `PUT` | `/api/voice/settings` | Update voice preferences |

The cleanest v1 route is a single `/api/voice/run` endpoint backed by internal daemon services for STT, reasoning, action routing, TTS, and logging.[cite:2082][cite:2083] Supporting sub-endpoints still helps with observability and testing.[cite:2083]

## Data Model

Voice should be persisted in the same daemon-backed operational store direction already established for FlowAI rather than being kept only in browser state.[cite:2050][cite:2075]

### Suggested tables

#### `voice_runs`
- `id`
- `session_id`
- `source` (`push_to_talk`, `typed_retry`, `system_prompted`)
- `status`
- `transcript_text`
- `transcript_confidence`
- `response_text`
- `tts_enabled`
- `audio_output_path`
- `model_name`
- `started_at`
- `completed_at`
- `error_message`

#### `voice_run_actions`
- `id`
- `voice_run_id`
- `action_type`
- `tool_name`
- `requires_approval`
- `approval_status`
- `executed_at`
- `result_summary`

#### `voice_run_artifacts`
- `id`
- `voice_run_id`
- `artifact_type` (`audio_in`, `audio_out`, `transcript`, `tool_log`)
- `path`
- `mime_type`
- `created_at`

This structure keeps transcript, reasoning outcome, action execution, and media artifacts inspectable without overloading the general task tables.

#### `voice_preferences`

A single-row settings table (or equivalent daemon settings key group) that holds the user's voice configuration defaults. Every voice run inherits these values unless overridden at the run level.

- `id`
- `tts_provider` (e.g. `openai`, `piper`)
- `tts_voice` (provider voice ID or internal label such as `neutral`, `warm`)
- `tts_speed` (float; 1.0 is default; range 0.5–2.0 recommended)
- `auto_speak_enabled` (boolean; whether replies are spoken by default)
- `updated_at`[cite:1923][cite:2075]

## UI Components

### Core UI elements

The FlowAI interface should add a focused set of voice controls rather than a separate novelty page.[cite:2046][cite:1980]

Suggested components:
- `VoiceMicButton` for push-to-talk
- `VoicePulse` or subtle recording indicator
- `VoiceTranscriptCard` to show captured transcript
- `VoiceRunStatus` for lifecycle state
- `VoiceApprovalCard` for privileged actions
- `VoicePlaybackButton` for spoken responses
- `VoiceHistorySection` inside task or chat history
- `VoiceSettingsPanel` for voice selection, speak-replies toggle, and optional speed control

The UI should feel like a natural extension of the existing operator workspace, not a separate consumer-style assistant mode.[cite:2046][cite:1980]

### UX rules

- Push-to-talk should be the default.
- Spoken replies should be optional, not automatic for every message.
- Transcript text should always be visible, editable on retry, and logged.
- Approval-required actions must stop and wait for user confirmation.[cite:1978]
- Failure states should explain whether the problem is mic access, STT, Ollama, TTS, or tool execution.[cite:2077]

## Voice Settings

### What the user should be able to configure

Keep v1 settings narrow. Only expose controls that have a visible effect on the experience and that the user needs to own.

| Setting | Exposed in UI | Notes |
|---|---|---|
| Selected voice | Yes | Primary user-facing control |
| Speak replies | Yes | Toggle: on or off per session or globally |
| Speaking speed | Optional | Useful quality-of-life control; can ship in v1 or defer |
| TTS provider | No — internal | Not needed in UI; set by daemon config |
| Tone or persona | No — later | Better handled as prompt behavior, not TTS setting |

### Voice selection

Offer a small curated list of three to five voices rather than exposing every provider option. A good v1 set covers distinct enough personalities for the user to feel the choice matters without turning setup into a rabbit hole.

Example list structure:
- Neutral (default)
- Warm
- Professional
- Energetic

These labels map to provider-specific voice IDs internally. The user sees the label; the daemon resolves it to the correct provider voice string.

### Product rule

Voice selection must not affect action safety. The selected voice changes how replies sound, not how approvals, tool access, or execution policies work. FlowAI should remain a trustworthy operator regardless of which voice is active.

### Settings persistence

Voice preferences should be stored daemon-side so they survive browser reloads and are available to the pipeline when generating TTS. Browser UI state is acceptable only for ephemeral session overrides such as a one-session mute.

## Approval and Safety Model

Voice must inherit the same trust controls as the rest of FlowAI.[cite:2044][cite:1978] That means:
- no Desktop Commander execution without approval
- no hidden system actions because a spoken request sounded confident
- no silent fallback from a failed tool action to a false success response
- all tool use logged with timestamps and results[cite:1923]

A voice request such as “delete that file” or “run the fix” should be parsed into the normal approval system, not given a special bypass because it came through audio.[cite:1978][cite:1981]

## Failure Handling

Voice interactions should degrade gracefully and explicitly.[cite:2077][cite:1923]

| Failure point | UI behavior | System behavior |
|---|---|---|
| Mic permission denied | Show permission guidance | Do not start run |
| STT unavailable | Show transcribe failure | Log failed voice run |
| Ollama unavailable | Show model/runtime error | Preserve transcript for retry[cite:1977] |
| TTS unavailable | Return text-only response | Mark speak phase skipped |
| Tool approval rejected | Show action not executed | Preserve transcript and response |
| Action execution failed | Mark unresolved | Link to run detail/log[cite:1923] |

A reply should only be treated as completed when the actual requested work is complete or clearly marked as not executed.[cite:2077]

## Suggested Implementation Order

### Phase 1
- Add push-to-talk UI control
- Add daemon endpoint for audio upload and transcription
- Return transcript into existing FlowAI chat pipeline
- Show transcript and text response in UI

### Phase 2
- Add optional speak-response toggle
- Add TTS generation and playback
- Log voice runs in SQLite-backed daemon store
- Add `voice_preferences` table and `/api/voice/settings` endpoints
- Add `VoiceSettingsPanel` — voice selection, speak-replies toggle, optional speed control[cite:2050][cite:2075]

### Phase 3
- Add approval-aware voice actions
- Route approved actions through Desktop Commander and other tools[cite:1981][cite:1978]
- Add voice run detail view in history or tasks[cite:1923]

### Phase 4
- Add better interruption, streaming, and low-latency behavior
- Explore real-time voice only after push-to-talk is stable[cite:2044]

## Recommended v1 Decision

The strongest v1 is:
- push-to-talk only
- daemon-owned STT/LLM/TTS orchestration
- Ollama for reasoning[cite:1977]
- optional spoken replies
- approval-gated local actions
- durable logging in the daemon-backed store[cite:2075][cite:1923]

This keeps the feature aligned with FlowAI’s actual purpose as a context-aware local operator rather than turning it into a generic voice chatbot.[cite:1840][cite:1980]
