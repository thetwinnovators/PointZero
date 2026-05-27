# FlowAgent — Telegram Image Dispatch (Higgsfield Soul, locked)

**Policy:** Telegram image generation uses **Higgsfield Soul only**. Default aspect ratio **1:1**. User may override to **16:9** or **9:16** by saying so in the prompt. No other models, no Fal.ai fallback, no provider auto-detection.

**Files edited:** `src/mcp/services/telegramAgent.ts` only.

---

## Change 1 — Imports

`telegramAgent.ts:18` — leave alone. We do NOT need `getProviderStatus` for Telegram (Higgsfield-only). Current import is fine:

```ts
import { generateImage, subscribeJobEvents } from '../../lib/mediaGeneration.js'
```

If `getProviderStatus` was added in a prior patch, **remove it** — Telegram path doesn't gate on it.

## Change 2 — Replace `doGenerateImage` entirely

Find the current `doGenerateImage` function in `telegramAgent.ts` (starts around line 245). Replace the whole function with this:

```ts
// ── Telegram image dispatch ──────────────────────────────────────────────
// Policy: Higgsfield "Soul" only. Default 1:1. User can override to 16:9 / 9:16.
// No other models or providers — Telegram is intentionally locked.

const SOUL_MODEL_ID = 'higgsfield/soul'  // adjust if Higgsfield's API path differs

type AspectRatio = '1:1' | '16:9' | '9:16'

function parseAspectRatio(text: string): AspectRatio {
  const t = text.toLowerCase()
  // Order matters — match the longest/most-specific patterns first.
  if (/\b16:9\b|\b16x9\b|\blandscape\b|\bwidescreen\b|\bhorizontal\b/.test(t)) return '16:9'
  if (/\b9:16\b|\b9x16\b|\bportrait\b|\bvertical\b|\bphone\b|\bstory\b|\breel\b/.test(t)) return '9:16'
  return '1:1'  // default: square
}

function aspectRatioToDimensions(ar: AspectRatio): { width: number; height: number } {
  // The daemon derives aspect ratio from width vs height (mediaService.ts:81):
  //   w === h        -> '1:1'
  //   w >  h         -> '16:9'
  //   w <  h         -> '9:16'
  // So we just need any dimensions that match the ratio.
  if (ar === '16:9') return { width: 1024, height: 576 }
  if (ar === '9:16') return { width: 576,  height: 1024 }
  return { width: 1024, height: 1024 }
}

async function doGenerateImage(
  slots: Record<string, any>,
  output: string,
  chatId: string,
): Promise<null> {
  void sendTelegramText(chatId, '🎨 Generating your image — this usually takes 10–30 seconds…')

  // Parse aspect ratio from the user's original prompt. Default 1:1.
  const aspectRatio = parseAspectRatio(slots.image_prompt ?? '')
  const { width, height } = aspectRatioToDimensions(aspectRatio)

  // Submit the job. Surface the real error reason on failure.
  let job: any
  try {
    job = await generateImage({
      prompt: slots.image_prompt,
      model: SOUL_MODEL_ID,
      width,
      height,
      provider: 'higgsfield',
    })
  } catch (err: any) {
    const code = err?.code ?? 'error'
    const msg = err?.message ?? err?.error ?? 'unknown error'
    const help =
      code === 'no_credentials'  ? '\nAdd your Higgsfield API key in Connections, then try again.' :
      code === 'busy'            ? '\nWait for the current image to finish, then try again.' :
      code === 'daemon_offline'  ? '\nMake sure the FlowAgent daemon is running.' :
      ''
    await sendTelegramText(chatId, `⚠️ Image generation failed: ${msg}${help}`)
    return null
  }

  if (!job?.id) {
    await sendTelegramText(chatId, '⚠️ Daemon accepted the request but returned no job ID.')
    return null
  }

  // SSE subscription with race guard.
  let unsubscribe: (() => void) | null = null
  let done = false

  const handler = async (update: any) => {
    if (done) return

    const url: string | undefined =
      update?.resultUrl ?? update?.outputUrl ?? update?.thumbnailUrl

    if (update?.status === 'done' && url) {
      done = true
      unsubscribe?.()
      if (output === 'telegram_photo') {
        await sendTelegramPhoto(chatId, url, slots.image_prompt)
      } else if (output === 'link') {
        await sendTelegramText(chatId, `🎨 Done.\n${url}`)
      } else {
        await sendTelegramDocument(chatId, url, `flowagent-${job.id}.png`)
      }
    } else if (update?.status === 'done') {
      done = true
      unsubscribe?.()
      await sendTelegramText(chatId, '🎨 Image finished but no URL was returned. Check the FlowCreate page in the app.')
    } else if (update?.status === 'failed' || update?.status === 'error' || update?.status === 'cancelled') {
      done = true
      unsubscribe?.()
      const reason = update?.error ?? 'unknown error'
      await sendTelegramText(chatId, `⚠️ Image generation failed: ${reason}`)
    }
  }

  unsubscribe = await subscribeJobEvents(job.id, handler).catch(async () => {
    await sendTelegramText(chatId, '⚠️ Could not subscribe to image job events.')
    return () => {}
  })
  if (done) unsubscribe?.()  // race: event fired before assign — clean up now

  return null
}
```

---

## What changed vs the previous patch

| Field | Before | Now |
|---|---|---|
| Model | hardcoded `black-forest-labs/FLUX.1-schnell` (made up) | `higgsfield/soul` constant |
| Provider | default `'higgsfield'` (implicit) | explicit `'higgsfield'` |
| Provider fallback | none → would have used Fal.ai if `getProviderStatus` added it | **explicitly none** |
| Aspect ratio | always 1024×1024 | parsed from prompt: 1:1 / 16:9 / 9:16 |
| URL field on SSE event | only `outputUrl ?? thumbnailUrl` | `resultUrl ?? outputUrl ?? thumbnailUrl` (daemon stores `resultUrl`, see mediaService.ts:88) |
| Error message | generic "failed to start" | surfaces real `err.message` + actionable hint by `err.code` |

## Aspect-ratio override examples

These should now work from Telegram:

| Prompt | Resolves to |
|---|---|
| `generate an image of a ufo` | 1:1 |
| `generate a 16:9 image of a ufo` | 16:9 |
| `generate a landscape ufo image` | 16:9 |
| `generate a portrait of a ufo` | 9:16 |
| `generate a vertical ufo image for instagram story` | 9:16 |
| `generate a 9:16 image of a ufo` | 9:16 |

Edge case to watch: "portrait" is ambiguous — it matches the portrait-orientation pattern (9:16), which is what you want for "phone-shaped photo." But if a user means "a portrait *of* someone" (a head-and-shoulders shot, usually 1:1 or 4:5), they'll get 9:16. Acceptable trade-off given Telegram-only scope — if it ever annoys you, the fix is to require `9:16` / `vertical` / `phone` explicitly and drop `portrait` from the regex.

---

## If Higgsfield rejects the model ID

The Higgsfield API URL is `${BASE}/${modelId}` (`daemon/src/media/providers/higgsfield.ts:33`). If the first test returns a 404 or "model not found," the value of `SOUL_MODEL_ID` is wrong. Adjust **one line** at the top of the function — possibilities to try in order:

1. `'higgsfield/soul'`
2. `'soul'`
3. `'higgsfield/image-soul'`

Check Higgsfield's API docs or your dashboard for the exact identifier. The rest of the function is independent of which string Higgsfield wants.

---

## Test plan

After patch + hard-reload:

1. **Default ratio:** `generate an image of a ufo over manhattan` → square photo arrives inline.
2. **16:9 override:** `generate a 16:9 image of a ufo over manhattan` → wide photo arrives.
3. **9:16 override:** `generate a vertical image of a ufo over manhattan` → tall photo arrives.
4. **Error path (force):** rename your Higgsfield key in Connections, then send any image prompt. You should get a specific reason ("invalid_api_key" or similar) — not a generic "failed to start."

If #1 still fails, Higgsfield is either:
- not connected (Connections panel),
- expecting a different `SOUL_MODEL_ID` string, or
- returning an error code we haven't mapped — the new error path will print whatever the daemon actually said.

Whichever, you'll see the real reason this time instead of guessing.
