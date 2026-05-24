# Flow Create — Image & Video Generation Panel

## Goal

Add a floating slide-over panel accessible from the left rail that lets the user generate images and short video clips via a provider-agnostic media generation service, backed initially by the HuggingFace Inference API.

## Architecture

### New files

| File | Responsibility |
|---|---|
| `src/components/create/FlowCreatePanel.jsx` | Slide-over panel UI — Image + Video tabs, prompt, controls, result, history strip |
| `src/lib/mediaGeneration.js` | Provider-agnostic service interface — `generateImage`, `generateVideo`, `getJobStatus`, `cancelJob` |
| `src/lib/providers/huggingface.js` | HuggingFace adapter — calls `api-inference.huggingface.co`, handles polling, returns normalised job records |
| `src/lib/generationHistory.js` | Job schema, localStorage read/write, thumbnail helpers |

### Modified files

| File | Change |
|---|---|
| `src/components/layout/LeftRail.jsx` | Add "Flow Create" nav entry (icon + label) that fires a callback to toggle the panel — no route change |
| `src/App.jsx` — `AppShell` component (line ~188) | Render `<FlowCreatePanel />` alongside `<LeftRail />` so it floats over any page |

### Media service interface

The rest of the app only ever calls `mediaGeneration.js`. The HuggingFace provider is an implementation detail.

```js
// src/lib/mediaGeneration.js
generateImage(request)  // { prompt, model, width, height }
generateVideo(request)  // { prompt, sourceImageDataUrl, model, mode }
getJobStatus(jobId)     // returns job record
cancelJob(jobId)        // see Cancellation behaviour below
```

`mediaGeneration.js` resolves the active provider from config (initially always `'huggingface'`) and delegates to the matching adapter in `src/lib/providers/`.

**Cancellation behaviour:** `cancelJob(jobId)` always updates the local job record status to `'cancelled'` immediately. For v1/HuggingFace, no upstream cancellation call is made — HuggingFace's async inference API does not expose a reliable job-cancel endpoint. The provider adapter documents whether upstream cancellation is supported; it is not for HuggingFace v1. Polling for a cancelled job stops immediately on the client side.

**Concurrency rule (v1):** One active image job and one active video job are permitted at a time. "Active" means status is `'queued'` or `'generating'`. Attempting to start a second job of the same type while one is active is blocked at the service layer — the Generate button is disabled and shows "Image generating…" or "Video in queue…" as appropriate. The two types (image, video) are independent and do not block each other.

---

## Generation Job Schema

Every generation — image or video — is a job record. Stored in localStorage now; the schema maps directly to daemon/SQLite columns so migration is a lift-and-shift.

```js
{
  id:              string,   // crypto.randomUUID() — local identifier
  providerJobId:   string | null,  // external ID returned by the provider (e.g. HF async job ID)
                                   // required for polling; null for synchronous generations
  type:            'image' | 'video',
  mode:            'text-to-image' | 'image-to-video' | 'text-to-video',
  provider:        'huggingface',
  model:           string,
  prompt:          string,
  sourceImageUrl:  string | null,  // base64 data URL, image-to-video only
  status:          'queued' | 'generating' | 'done' | 'error' | 'cancelled',
  createdAt:       number,  // Date.now()
  updatedAt:       number,
  resultUrl:       string | null,  // blob URL during session; null after reload
  thumbnailUrl:    string | null,  // tiny base64 JPEG stored inline — survives reload
  error:           string | null,
}
```

**Persistence split:**
- `thumbnailUrl` — tiny 64×64 base64 JPEG stored inline in the job record. Survives reload. Shown in the history strip permanently.
- `resultUrl` — blob URL valid for the current session only. Set to `null` on reload. UI shows an "expired" state with a one-click re-run using the saved prompt + model.
- Future: when daemon/SQLite lands, `resultUrl` becomes a real persistent URL. No schema change required.

History cap: 50 jobs in localStorage. Oldest evicted first.

---

## Panel Behaviour

- Fixed overlay, slides in from the right edge of the viewport — does not navigate away.
- Width: 380px on desktop; full-width on narrow viewports.
- Left rail "Flow Create" item acts as a toggle — click again or press Escape to close.
- Panel state (open/closed, active tab) does not affect routing. Persists across page navigation within the session.
- Renders at the app root via a `createPortal` so it sits above all content.

### Active job state rule

The panel tracks two independent state values:

```js
activeImageJobId  // string | null — the job currently displayed in the Image tab
activeVideoJobId  // string | null — the job currently displayed in the Video tab
```

**Rules:**
- When a new generation is submitted, `activeJobId` for that type is set to the new job's `id`.
- When the user clicks a history thumbnail, `activeJobId` is updated to that job's `id` — the result area reflects that historical job.
- When a job completes or errors, `activeJobId` remains pointing at it so the result stays visible until the user starts a new generation.
- On panel open after a reload: `activeJobId` is restored from the most recent `done` job in localStorage for each type (so the last successful result is always shown, not a blank panel).

---

## Image Generation (strong v1)

### Models (free tier, no Pro required)

| Model ID | Label | Default? |
|---|---|---|
| `black-forest-labs/FLUX.1-schnell` | FLUX.1-schnell · fast | ✅ |
| `black-forest-labs/FLUX.1-dev` | FLUX.1-dev · best quality | |
| `stabilityai/stable-diffusion-xl-base-1.0` | Stable Diffusion XL | |

### Controls

- Prompt textarea (multi-line, auto-grow)
- Model picker (segmented control or compact dropdown)
- Aspect ratio: **1:1** (1024×1024) · **16:9** (1024×576) · **9:16** (576×1024)
- Generate button — disabled while a job is active

### Result area

- Large image display with shimmer skeleton during generation
- On success: image fills the result area; Download + Retry buttons appear below
- Prompt shown below image as reference
- Error state: red inline message, Retry button

### History strip

- Horizontal scrollable row of 64×64 thumbnails at the bottom of the panel
- Thumbnails persist across reloads (stored as `thumbnailUrl` in job record)
- Clicking a thumbnail: if `resultUrl` is live → show full image; if expired → show expired badge + "Re-run this prompt?" button that pre-fills the prompt and model
- Thumbnails have a subtle overlay showing model shortname and relative time

---

## Video Generation (beta)

### Positioning

The "Video" tab carries a `BETA` badge. Subtitle below the tab header reads:

> *Short clips · image-to-video · experimental · 2–10 min*

No text-to-video positioning anywhere. The feature is explicitly framed as experimental tooling for short motion clips.

### Sub-modes

**Image → Video** (primary — shown by default)

The user uploads or drops a source image, adds an optional motion prompt ("camera slowly zooms in", "waves rippling"), and submits. Produces a 3–5 second clip.

Models: `Wan-AI/Wan2.1-I2V-14B-720P` (primary), `THUDM/CogVideoX-5b-I2V` (fallback).

**Text → Short clip** (secondary — hidden behind "Show experimental modes" toggle)

Text prompt only, 3–5 seconds. Labelled **Experimental** inline. Models: `Wan-AI/Wan2.1-T2V-14B`, `THUDM/CogVideoX-5b`.

### Generation UX

1. User submits → button immediately changes to **"Queued"**, panel remains usable.
2. Status bar at top of panel: `⏳ Generating video… ~5 min` with elapsed timer.
3. User can close the panel and navigate freely. On re-open: status bar reflects current state.
4. On completion: compact video player (loop, muted by default, controls on hover), Download button.
5. On error: inline error with provider message and Retry button.

### Clip settings (preset-driven, no free-form duration)

- Duration: 3 sec / 5 sec toggle (maps to model's closest supported length — not user-controlled beyond this)
- No resolution picker in v1; default to model's native output

### Video history

- Same thumbnail strip as images. Video thumbnails show a ▶ play overlay.
- `thumbnailUrl` = first-frame JPEG extracted from the clip via a canvas draw, stored as base64.
- `resultUrl` = blob URL, session-only. Expired state after reload shows prompt + "Re-run" same as images.

---

## HuggingFace Provider Adapter (`src/lib/providers/huggingface.js`)

- Reads token from `HF_CONFIG.token` (already wired in `src/lib/hfConfig.js`)
- `generateImage`: POST to `https://api-inference.huggingface.co/models/{model}` with `{ inputs: prompt, parameters: { width, height } }` → binary blob → `URL.createObjectURL`
- `generateVideo`: POST to async inference endpoint → poll `getJobStatus` every 15s until `status === 'succeeded'` → return result URL
- All errors normalised to `{ code, message }` before returning to the service layer

---

## Error & Loading States

| State | Image | Video |
|---|---|---|
| No HF token | Inline prompt: "Add your HuggingFace token in Settings" with link | Same |
| Generating | Shimmer skeleton over result area | Status bar + elapsed timer |
| Rate limited (429) | "HuggingFace rate limit hit — try again in a moment" + Retry | Same |
| Model loading (503) | "Model is warming up — retrying…" auto-retry ×3 | Same |
| Unknown error | Provider error message + Retry | Same |

---

## Out of Scope (v1)

- Saving generated assets to the knowledge graph / documents
- Prompt history autocomplete
- Seed / advanced parameter controls
- Multiple simultaneous image generations
- Video longer than 5 seconds
- Any provider other than HuggingFace

---

## Future-safe notes

- `mediaGeneration.js` interface is stable. Adding a second provider (Replicate, Fal.ai, local Ollama) = add a file in `src/lib/providers/` and update the config resolver.
- Job schema maps directly to a `generation_jobs` SQLite table. Migration = read all localStorage records → insert rows.
- "Save to FlowAgent" (persist result as a document/asset) reserved for a later phase.
