# Flow AI Corner Chat and Ask Flow AI PRD

## Overview

This document defines the updated product behavior, UX, requirements, and implementation plan for the bottom-corner chat window and the Ask Flow AI experience. The experience should preserve the current pattern of a round floating chat button in the bottom corner, expand into a lightweight conversational panel, support text-first chat, preserve voice prompting through transcription, and refine voice-response controls into clearer conversational modes with visible on-state indicators.[cite:2155]

The updated design also removes the separate “Voice response” control from Ask Flow AI itself while keeping voice transcription for prompting. Voice-related controls should remain available in the corner chat experience as feature settings and interaction modes, not as a confusing primary action inside Ask Flow AI.[cite:2155]

## Product goals

The updated experience should achieve six outcomes:

- Preserve the familiar round corner launcher and keep it fast to open and close.
- Let users type to Flow AI immediately after opening.
- Let users use voice as input through reliable transcription.
- Expose voice interaction modes in a clearer menu instead of a single ambiguous “Voice response” control.
- Show visible status indicators when voice modes are enabled.[cite:2155]
- Keep the conversation panel lightweight, minimizable, and easy to dismiss.

## Problem statement

The current direction mixes several voice concepts that are easy to confuse: voice output, voice prompting, wake-word behavior, and hotkey-triggered mic capture. The wake-word plan also relied on a fragile browser-first architecture, which makes it even more important that the UI separates proven input methods from experimental or environment-dependent ones.[cite:2155]

The new product shape should make one thing obvious: Ask Flow AI is fundamentally a chat interface, and voice is an input option layered on top of it. That means the user should always be able to open the panel, type or dictate a prompt, send it, get a fast answer, and then minimize or close the panel cleanly.

## Feature description

### Corner launcher

Flow AI should continue to start as a round floating chat button anchored to the bottom corner of the screen. This launcher remains visible across the app shell and acts as the primary entry point into the assistant conversation flow.[cite:2155]

When idle, the launcher should show:

- Flow AI icon or brand mark
- optional subtle unread or active state badge later
- hover tooltip such as `Ask Flow AI`

### Expanded chat panel

When the user clicks the launcher, it should expand into the chat panel. The expanded panel should feel quick, compact, and always ready for input.

The expanded state includes:

- header with `Ask Flow AI`
- conversation history area
- text input field with focus by default
- send action
- microphone action for transcription
- minimize action
- close action
- voice options menu entry in the header or composer area

Opening behavior:

1. Click round launcher.
2. Panel opens with animation.
3. Text field receives focus automatically.
4. User can type immediately.

### Ask Flow AI behavior

Ask Flow AI becomes a clean conversational surface.

Key rule:

- Remove `Voice response` from Ask Flow AI as a primary surface label or standalone toggle.
- Keep voice transcription so the user can still speak prompts into the system.

This means Ask Flow AI should present:

- text prompt input
- voice-to-text prompt input
- response output in text
- optional selected voice settings elsewhere if voice playback exists globally, but not as the main Ask Flow AI action

## Voice interaction model

The voice system in the corner chat should be broken into explicit, user-understandable modes instead of one vague control.[cite:2155]

### Voice options menu

When the user clicks the voice options control, open a small menu with:

- `Voice-activated conversational flow`
- `Mic button transcription`
- `Keyboard hotkey transcription`
- `Voice option / voice selection`

### Meaning of each mode

#### Voice-activated conversational flow

This is the hands-free mode. It should only be enabled if the environment and voice stack actually support it reliably. Because wake-word style behavior is environment-sensitive, the UI must show whether this mode is available, on, off, or unavailable.[cite:2155]

#### Mic button transcription

The user clicks the mic button in the composer to begin speaking, speech is transcribed into the prompt field, and the user can edit or send the result.

#### Keyboard hotkey transcription

The user uses a defined keyboard shortcut to start transcription without clicking the mic button. This should follow the same transcription path as the mic button, not a separate voice stack.[cite:2155]

#### Voice selection

The user can choose from available voice options for playback or conversational personality where supported, but this should not clutter the main Ask Flow AI composer.

## UX requirements

### Default panel state

When the user opens the panel:

- focus lands in the text field
- typing works immediately
- send button is available
- mic button is visible
- current voice-mode indicators are visible but not overwhelming

### Indicators

Each enabled voice mode should have a visible indicator.

Examples:

- small green or violet dot on the voice menu button
- menu row status text like `On`, `Off`, `Unavailable`
- inline badge near the mic button for active transcription mode
- header pill when voice-activated conversational flow is actively listening

Indicators must answer two questions:

1. Which voice modes are enabled?
2. Is the system currently listening, transcribing, or idle?

### Conversation controls

The user must be able to:

- minimize the conversation and preserve it
- reopen from the round launcher and continue where they left off
- close the conversation panel
- optionally clear the thread from an explicit action, not by accident

### Transcription success criteria

When the user speaks, their voice should be successfully transcribed into the prompt field with clear feedback.

Required states:

- `Listening`
- `Transcribing`
- `Ready to send`
- `Transcription failed`

Transcription should feel fast and trustworthy. The user should be able to edit the transcribed prompt before sending.

### Response expectations

When the user sends a message:

- Flow AI should respond quickly
- the reply should feel accurate and relevant
- loading state should appear immediately
- failed generations should surface a useful retry state instead of leaving the panel blank

## Information architecture

### Header

Recommended header actions:

- title: `Ask Flow AI`
- voice options menu trigger
- minimize button
- close button

Do not place a prominent `Voice response` toggle in this header.

### Composer

Recommended composer actions:

- multiline text input or expanding textarea
- mic button for transcription
- send button
- optional hint text for hotkeys

### Voice menu structure

| Menu item | Type | State |
|---|---|---|
| Voice-activated conversational flow | Toggle | On / Off / Unavailable |
| Mic button transcription | Toggle or default mode | On / Off |
| Keyboard hotkey transcription | Toggle | On / Off |
| Voice selection | Submenu or picker | Selected voice name |

This creates a cleaner mental model than a single “Voice response” label because it distinguishes input modes from playback preferences.[cite:2155]

## Functional requirements

### FR1: Round launcher persists

The app shall render a round floating chat launcher in the bottom corner of the screen as the default collapsed state.[cite:2155]

### FR2: Open into Ask Flow AI panel

On click, the launcher shall open the Ask Flow AI panel and focus the prompt field.

### FR3: Text-first prompting

The user shall be able to type into the prompt field and send a message without any voice feature enabled.

### FR4: Voice transcription retained

The app shall support voice-to-text prompting through the mic button and hotkey-triggered transcription path.

### FR5: Remove `Voice response` from Ask Flow AI

The Ask Flow AI panel shall no longer present `Voice response` as a primary UI control or label, while still preserving voice transcription as an input path.

### FR6: Voice options menu

The app shall expose a voice options menu containing:

- voice-activated conversational flow
- mic button transcription
- keyboard hotkey transcription
- voice selection

### FR7: Visible indicators

The app shall show visible state indicators for enabled voice modes and active listening/transcribing states.

### FR8: Minimize and close

The user shall be able to minimize the panel and later reopen it with the conversation preserved. The user shall also be able to close the panel.

### FR9: Fast response UX

After submit, the panel shall immediately show a processing state and then render the Flow AI response when available.

### FR10: Capability gating

Voice-activated conversational flow shall be capability-gated and must not appear as working if the environment cannot support it reliably.[cite:2155]

## Non-functional requirements

- Panel open animation should feel immediate and lightweight.
- Input focus should occur within the same interaction flow as panel open.
- Transcription start and stop should be deterministic.
- Voice mode indicators should not depend on hidden internal state.
- The panel should remain usable on smaller screens.
- Errors must be visible and recoverable.

## User stories

### Core chat

- As a user, I want to click the round corner button and immediately start typing to Flow AI.
- As a user, I want to reopen a minimized conversation and continue where I left off.
- As a user, I want to close the panel when I am done.

### Voice prompt input

- As a user, I want to click the mic and speak my prompt so it is transcribed for me.
- As a user, I want to use a keyboard shortcut to trigger the mic without moving my mouse.
- As a user, I want to know whether voice input is on, off, listening, or unavailable.

### Advanced voice mode

- As a user, I want a voice-activated conversational mode only if it is reliable in my environment.
- As a user, I do not want Ask Flow AI cluttered by a confusing `Voice response` control when what I really need is voice prompting.

## Success metrics

Primary product metrics:

- launcher-to-first-message conversion
- percentage of sessions using voice transcription
- transcription success rate
- median time to first AI response render
- minimize and resume usage rate
- error rate for mic start and transcription

Quality metrics:

- percentage of transcription attempts resulting in editable text
- percentage of sessions abandoned after failed voice start
- average response latency perceived in panel

## Out of scope

For this PRD, do not require:

- guaranteed browser wake-word support
- custom wake words
- full duplex spoken conversation by default
- automatic speech playback inside Ask Flow AI by default

The UI may support these later, but this feature set should focus on strong text chat plus dependable transcription.[cite:2155]

## Detailed UX behavior

### Open flow

1. User clicks round launcher.
2. Panel opens from bottom corner.
3. Prompt field is focused.
4. Existing conversation is visible if present.
5. User can type or use mic transcription.

### Mic transcription flow

1. User clicks mic button or uses hotkey.
2. UI enters `Listening` state.
3. User speaks.
4. UI enters `Transcribing` state.
5. Transcript appears in the input field.
6. User edits if needed.
7. User sends.

### Voice-activated conversational flow

1. User enables voice-activated conversational flow in the voice menu.
2. UI shows persistent `On` indicator.
3. If capability is not supported, menu shows `Unavailable` and the feature cannot be enabled.[cite:2155]
4. If supported and active, the system transitions into listening via the approved voice controller.
5. On successful trigger, Ask Flow AI opens and moves into prompt capture.

### Minimize flow

1. User clicks minimize.
2. Panel collapses back to the round launcher.
3. Draft or conversation state is preserved.

### Close flow

1. User clicks close.
2. Panel closes fully.
3. Depending on product preference, either preserve session until explicit clear or reset only after confirmation.

## State model

Recommended high-level UI states:

- `collapsed`
- `open_idle`
- `open_typing`
- `open_listening`
- `open_transcribing`
- `open_generating`
- `open_error`
- `minimized`

Recommended voice capability states:

- `voice_unavailable`
- `transcription_available`
- `conversational_voice_available`
- `conversational_voice_unavailable`

These states should be explicit in code instead of inferred ad hoc from multiple booleans.[cite:2155]

## Implementation plan

### Phase 1: UX cleanup and surface redesign

Goals:

- keep round launcher
- clean up Ask Flow AI layout
- remove `Voice response` from Ask Flow AI
- add voice options menu
- add minimize and close polish

Tasks:

- update `QuickChatLauncher` collapsed and expanded behavior
- refactor header actions
- remove `Voice response` label/control from Ask Flow AI
- add voice options trigger and menu shell
- preserve current text-chat path

### Phase 2: Voice transcription reliability

Goals:

- unify mic button and hotkey transcription path
- make transcription status obvious
- improve error handling

Tasks:

- route mic button and hotkey through the same transcription controller
- add visible listening/transcribing states
- add transcript insertion into composer
- add retry and permission error messages

### Phase 3: Voice mode indicators and settings

Goals:

- expose mode indicators cleanly
- add voice selection
- support capability-aware conversational mode toggle

Tasks:

- add per-mode on/off UI states
- add selected voice display
- show unavailable state for unsupported modes
- connect menu toggles to persistent settings where appropriate

### Phase 4: Conversational voice mode integration

Goals:

- support voice-activated conversational flow only through the corrected, capability-gated architecture

Tasks:

- integrate with the single voice session controller
- ensure only supported environments can enable the feature
- avoid exposing a broken wake-word path in browser-first environments[cite:2155]

## Technical recommendations

### Single transcription controller

Mic button activation and hotkey activation should use the same controller and same state machine. This prevents inconsistent behavior and makes debugging simpler.[cite:2155]

### Separate voice input from voice playback

The UI should separate:

- voice input mode
- voice playback preference
- conversational voice mode

This avoids the confusion caused by the older `Voice response` label.

### Capability-aware rendering

Render available features based on environment capability.

Examples:

- Browser-only mode: show mic transcription and hotkey transcription, but disable conversational flow if unsupported.[cite:2155]
- Desktop-capable mode: allow conversational voice mode if the voice controller supports it.[cite:2155]

### Fast-response experience

To satisfy the expectation that Flow AI should respond quickly and accurately, the UI should:

- show immediate optimistic loading state
- stream or incrementally render response when possible
- preserve prompt in history even if generation fails
- surface retry rather than blank failure

## Dependencies

- existing corner launcher / QuickChatLauncher surface
- existing Ask Flow AI panel logic
- transcription service or Whisper prompt path
- keyboard shortcut support
- voice settings persistence
- corrected voice capability architecture for conversational mode[cite:2155]

## Acceptance criteria

The feature is complete only when all of the following are true:

- A round chat launcher remains visible in the bottom corner by default.
- Clicking the launcher opens Ask Flow AI and focuses the text field.
- The user can type and send a prompt immediately.
- Ask Flow AI no longer shows `Voice response` as a primary control.
- The user can still use voice to prompt through transcription.
- A voice options menu exists and includes conversational flow, mic transcription, hotkey transcription, and voice selection.
- Enabled voice modes show a clear indicator.
- Spoken input is transcribed successfully into the prompt field in supported environments.
- The user can minimize and reopen the conversation without losing context.
- The user can close the panel.
- Flow AI responses show a fast in-panel loading state and complete visibly.
- Conversational voice mode is gated by actual technical capability and does not present itself as active when unsupported.[cite:2155]

## Suggested implementation notes for Claude Code

1. Treat the corner launcher and Ask Flow AI panel as one product surface with two states: collapsed and expanded.
2. Remove `Voice response` from the Ask Flow AI composer/header UI first before adding new menu complexity.
3. Build the voice options menu as a settings-and-mode layer, not as the main chat action.
4. Unify mic button and hotkey transcription through one transcription controller.
5. Add explicit state badges for `Listening`, `Transcribing`, and active mode toggles.
6. Keep conversational voice mode behind capability gating and do not assume browser wake-word support.[cite:2155]
