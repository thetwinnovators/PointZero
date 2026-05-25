# FlowAgent Corrected Wake Word Architecture for Claude Code

## Goal

Replace the failed wake-word plan with an implementation that is reliable enough for FlowAgent and does not depend on fragile browser speech-recognition behavior. The system should support hands-free activation only when the underlying mic pipeline can actually sustain it safely and predictably.[file:2155][web:2140][web:2147]

## Why the previous plan failed

The previous design used Web Speech API in continuous mode as the always-on wake-word detector, then tried to hand off to Whisper recording after detection.[file:2155]

That approach is likely unstable for three reasons:

1. Web Speech API is speech recognition, not a dedicated wake-word engine.[file:2155][web:2147]
2. The design assumes continuous background listening is dependable enough for Alexa-style behavior, which is a weak assumption in browser contexts.[file:2155][web:2140]
3. The design splits voice capture into two competing mic phases: browser speech recognition for detection, then a second recording path for Whisper, which can cause handoff and microphone ownership problems.[file:2155][web:2140]

## Core decision

Do not use Web Speech API as the wake-word detector for FlowAgent.[file:2155][web:2147]

Instead, use a single microphone pipeline with one of these two modes:

- **Recommended desktop mode:** local continuous audio capture in the desktop shell or daemon-adjacent runtime, paired with an explicit wake-word detector and then a clean transition into recording/transcription mode.[web:2145][web:2140]
- **Fallback browser mode:** no true wake word; use push-to-talk or explicit tap-to-listen only.[web:2140]

This means FlowAgent should not promise Alexa-style wake-word behavior in a plain browser build unless a proven single-pipeline detector is available.

## Product rule

Wake word is a **desktop capability**, not a generic browser capability, unless proven otherwise in implementation testing.[web:2145][web:2140]

If FlowAgent is running in a normal browser tab, the UI should degrade to:

- Push to talk
- Click to start voice
- Optional keyboard shortcut

Do not ship a fake or flaky browser wake-word feature just because the API exists.[file:2155][web:2147]

## Correct architecture

### Single audio pipeline

The corrected design must ensure only one subsystem owns the microphone at a time.[web:2140]

States:

1. `idle`
2. `wake_listening`
3. `wake_detected`
4. `recording`
5. `transcribing`
6. `submitting`
7. `responding`
8. `error`

The wake-word detector and recorder must be coordinated by one voice session controller. The app should never let one voice subsystem continue running while another tries to take the mic.

### State transitions

```text
idle
  -> wake_listening
  -> wake_detected
  -> recording
  -> transcribing
  -> submitting
  -> responding
  -> wake_listening or idle
```

### Key rule

When wake word is detected:

1. Stop wake-word listening immediately.
2. Release or repurpose the active audio pipeline.
3. Open Ask Flow.AI.
4. Enter recording mode through the same controller, not through a second independent mic path.
5. After recording/transcription completes, either return to wake listening or go idle based on user preference and environment.

## Implementation modes

### Mode A: Desktop-first wake word (recommended)

Use this when FlowAgent is packaged as Electron or another desktop shell with reliable access to media devices and app-level permission handling.[web:2145][web:2148]

#### Requirements

- OS-level mic permission granted
- One long-lived mic session controller
- Dedicated wake-word detector integrated into the same stream or tightly coordinated with it
- Explicit lifecycle management for start, stop, pause, and resume

#### Product behavior

- Wake word can be enabled in Settings
- Status badge shows `Listening for “FlowAgent”`
- On detection, a visible transition occurs before recording starts
- Recording state is obvious to the user
- Every start/stop event is logged

### Mode B: Browser-safe fallback

Use this when FlowAgent is running as a website or web app without a reliable keyword detector pipeline.

#### Rules

- Disable wake word toggle entirely, or show `Available in desktop app only`
- Keep push-to-talk, click-to-talk, and keyboard shortcut
- Do not use Web Speech API continuous mode as an always-on wake detector

This protects the product from shipping a feature that fails under normal repeated use.[file:2155][web:2140]

## Architecture components

### `VoiceSessionController`

Create a single coordinator responsible for all voice state.

Responsibilities:

- acquire mic stream
- start wake listening
- stop wake listening
- transition to recording
- stop recording
- send audio for transcription
- emit UI state changes
- surface errors consistently

This controller becomes the only module allowed to own media stream lifecycle.

### `WakeWordEngine`

This module detects the wake word from the active audio stream.

Responsibilities:

- consume frames from the active stream
- emit `wake_detected`
- support cooldown window
- expose confidence or basic match metadata if available
- never directly open UI or start recording

It only reports detection to `VoiceSessionController`.

### `RecorderEngine`

This module records user speech after activation.

Responsibilities:

- start recording only when the controller transitions to `recording`
- stop on silence, explicit stop, timeout, or submit
- return an audio blob or stream handle for STT

### `VoiceUIBridge`

This is the only layer that updates the UI.

Responsibilities:

- open Ask Flow.AI panel
- show listening, recording, transcribing, and error states
- display permission issues clearly
- avoid controlling the mic directly

## Remove from the old plan

The following parts of the previous plan should be removed or rejected:

### Reject continuous Web Speech recognition

Do not implement:

- `SpeechRecognition` as the wake-word engine
- `webkitSpeechRecognition` as the always-on listener
- transcript string matching like `includes('flowagent')` as the core detector
- `onend -> recognition.start()` restart loops as the primary reliability strategy

These are the main architectural weaknesses in the failed plan.[file:2155][web:2147]

### Reject dual-trigger mic ownership

Do not implement a design where:

- one system keeps listening for wake word, and
- another separately starts Whisper recording from a different mic path

This is likely to cause unreliable recording starts or non-deterministic behavior.[file:2155][web:2140]

## Permissions model

Wake word must require explicit opt-in and visible status.[file:2155][web:2140]

Rules:

- default off
- first enable requires permission confirmation
- if permission denied, feature remains off
- if permission revoked later, feature auto-disables and surfaces an error
- browser mode should not pretend wake word is available when not viable

### Settings copy

Suggested status labels:

- `Wake word: Off`
- `Wake word: Listening`
- `Wake word: Mic permission required`
- `Wake word: Desktop only`
- `Wake word: Temporarily unavailable`

## UI changes

### Settings placement

Move wake-word control out of a tiny transient toolbar-only toggle and also place it in Settings > Voice.

The quick toggle can remain, but the primary configuration should live in Settings with:

- enabled toggle
- capability status
- permission state
- mic device selector if needed later
- short explanation that wake word requires persistent mic access

### User-visible states

Show one clear state at all times:

- Not listening
- Listening for wake word
- Wake word detected
- Recording
- Transcribing
- Error

This is important for trust and debugging.

## Suggested file structure

### New or revised files

- `src/lib/voice/voiceSessionController.js`
- `src/lib/voice/wakeWordEngine.js`
- `src/lib/voice/recorderEngine.js`
- `src/lib/voice/voiceCapability.js`
- `src/lib/voice/wakeWordConfig.js`
- `src/components/flow/VoiceStatusIndicator.jsx`
- `src/components/settings/VoiceSettingsPanel.jsx`

### Purpose

`voiceCapability.js`
- detects environment capability
- returns `desktop_supported`, `browser_fallback`, `unsupported`, or similar

`voiceSessionController.js`
- owns state machine and mic lifecycle

`wakeWordEngine.js`
- contains actual wake detector integration

`recorderEngine.js`
- records post-trigger speech and hands it to STT

## Capability gating

Implement an explicit capability gate before showing wake-word controls.

Example decision logic:

```js
if (isDesktopShell && micPermissionAvailable && wakeDetectorAvailable) {
  capability = 'wake_word_supported'
} else if (isBrowserOnly) {
  capability = 'push_to_talk_only'
} else {
  capability = 'voice_unavailable'
}
```

Do not silently fail. The UI should tell the user which mode they are in.

## Error handling

### Required cases

| Error | Required behavior |
|---|---|
| Mic permission denied | Disable wake word, show permission message, remain in push-to-talk mode |
| Wake detector unavailable | Hide or disable wake-word toggle |
| Stream acquisition fails | Enter error state, do not loop forever |
| Recording start fails after detection | Show explicit failure and return to safe idle state |
| Transcription fails | Preserve recording if possible, show retry |
| App background limitations | Fall back to push-to-talk if reliable wake listening is not possible |

Do not use endless restart loops as the primary recovery mechanism.

## Logging

Every voice lifecycle event should be logged for diagnosis.

Log events:

- wake_word_enabled
- wake_word_disabled
- wake_listening_started
- wake_listening_stopped
- wake_detected
- recording_started
- recording_stopped
- transcription_started
- transcription_completed
- voice_error

This is necessary because wake-word failures are otherwise hard to debug in production.[file:2155]

## Acceptance criteria

The implementation is acceptable only if all of the following are true:

- Wake word is not offered in environments where it cannot be made reliable.[web:2140][web:2145]
- Only one controller owns the microphone lifecycle.[web:2140]
- Wake detection and recording do not compete for the mic.[file:2155][web:2140]
- The system clearly exposes permission and capability state to the user.[web:2145]
- The feature degrades cleanly to push-to-talk in browser-only mode.[web:2140]
- Repeated testing does not rely on brittle speech-recognition restart loops.[file:2155][web:2147]

## Explicit instruction for Claude Code

Do not try to salvage the old design by patching `SpeechRecognition` restart behavior, cooldown tuning, or transcript matching thresholds.[file:2155]

Treat the old wake-word plan as rejected architecture.

Build a new voice stack around a single session controller with capability gating. If a reliable wake-word detector is not already available in the desktop environment, ship push-to-talk first and leave wake word behind a disabled capability flag.
