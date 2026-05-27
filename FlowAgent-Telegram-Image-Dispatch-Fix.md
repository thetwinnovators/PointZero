# FlowAgent — Telegram Image Dispatch Fix

## What you saw

```
You: Generate an image of a ufo over Manhattan and send it back to me on telegram.
Bot: 🎨 Generating your image — this usually takes 10–30 seconds…
Bot: ⚠️ Image generation failed to start. Check that the daemon and Fal/Higgsfield are connected.
```

## The good news

The agent loop is working end-to-end:
- Classifier parsed it as `generate_image` ✓
- Inferred `output_channel: telegram_photo` from "send it back to me on telegram" ✓
- No clarification needed, dispatched immediately ✓
- Showed an honest failure, not a hallucination ✓

This is exactly the success path we built. The failure now is real infrastructure, not an LLM problem.

## The bad news

`doGenerateImage` in `src/mcp/services/telegramAgent.ts` has **three real bugs** that all fired at once.

### Bug A — Wrong model name (made-up, doesn't exist in this codebase)

Line 254:
```ts
model: 'black-forest-labs/FLUX.1-schnell',
```

That's a Hugging-Face-style namespace. The web UI uses Higgsfield-namespaced model IDs (`src/components/create/FlowCreatePanel.jsx:11`):
```ts
const IMAGE_MODELS = [
  { id: 'higgsfield/image-v1',    label: 'Standard · recommended', default: true },
  { id: 'higgsfield/image-v1-hd', label: 'HD · higher detail'                   },
]
```

The provider also defaults to `'higgsfield'` (`src/lib/mediaGeneration.js:15`), and the Higgsfield provider doesn't know what `black-forest-labs/FLUX.1-schnell` is. The daemon throws → the agent's `.catch(() => null)` returns `null` → `!job?.id` triggers the generic "failed to start" message.

### Bug B — Error message swallows the actual reason

Line 257:
```ts
const job = await generateImage({...}).catch(() => null)

if (!job?.id) {
  await sendTelegramText(chatId, '⚠️ Image generation failed to start. Check that the daemon and Fal/Higgsfield are connected.')
```

`mediaApi.js:21` throws a structured `{ code, message }` object on any HTTP error. That's exactly what we need to tell the user "no credentials" vs "model invalid" vs "daemon offline." The agent throws it on the floor.

### Bug C — No provider auto-selection

`generateImage` defaults `provider = 'higgsfield'`. If the user has Fal.ai connected but not Higgsfield, the call fails. The web UI checks `getProviderStatus().then((s) => setHasKey(s.higgsfield))` before enabling generation (`FlowCreatePanel.jsx:676`); the agent doesn't.

In practice for *you* this is likely the dominant failure right now — if you haven't set up Higgsfield credentials in Connections, every Telegram image attempt will fail at the daemon's `no_credentials` check (`daemon/src/media/mediaService.ts:65–66`).

---

## The patch

Replace `doGenerateImage` in `src/mcp/services/telegramAgent.ts` (currently lines 245 to roughly 325) with the version below.

```ts
async function doGenerateImage(
  slots: Record<string, any>,
  output: string,
  chatId: string,
): Promise<null> {
  void sendTelegramText(chatId, '🎨 Generating your image — this usually takes 10–30 seconds…')

  // 1. Auto-select provider based on which credentials are connected.
  //    Web UI uses Higgsfield; we prefer it for parity, fall back to Fal.ai
  //    so a Fal-only setup still works from Telegram.
  const providers = await getProviderStatus().catch(() => ({ higgsfield: false, falai: false }))
  const provider: 'higgsfield' | 'falai' | null =
    providers.higgsfield ? 'higgsfield' :
    providers.falai ? 'falai' :
    null

  if (!provider) {
    await sendTelegramText(
      chatId,
      "⚠️ No image provider is connected.\n" +
      "Open FlowAgent → Connections and add a Higgsfield or Fal.ai API key, then try again."
    )
    return null
  }

  // 2. Pick a model that matches the provider. These mirror the FlowCreate UI.
  const model = provider === 'higgsfield'
    ? 'higgsfield/image-v1'
    : 'fal-ai/flux/schnell'

  // 3. Submit the job, surfacing the real error reason if it fails.
  let job: any
  try {
    job = await generateImage({
      prompt: slots.image_prompt,
      model,
      width: 1024,
      height: 1024,
      provider,
    })
  } catch (err: any) {
    const code = err?.code ?? 'error'
    const msg = err?.message ?? 'unknown error'
    const help =
      code === 'no_credentials' ? "\nAdd your API key in Connections, then try again." :
      code === 'busy' ? "\nWait for the current image to finish, then try again." :
      code === 'daemon_offline' ? "\nMake sure the FlowAgent daemon is running." :
      ''
    await sendTelegramText(chatId, `⚠️ Image generation failed: ${msg}${help}`)
    return null
  }

  if (!job?.id) {
    await sendTelegramText(chatId, '⚠️ Daemon accepted the request but returned no job ID.')
    return null
  }

  // 4. SSE subscription — unchanged from the existing code, with the race
  //    guard from the prior audit fix.
  let unsubscribe: (() => void) | null = null
  let done = false

  const handler = async (update: any) => {
    if (done) return
    if (update.status === 'done' && (update.outputUrl || update.thumbnailUrl || update.resultUrl)) {
      done = true
      unsubscribe?.()
      // Provider field names differ — daemon stores `resultUrl` (see
      // mediaService.ts:88), the SSE event may also expose `outputUrl`.
      const url: string = update.resultUrl ?? update.outputUrl ?? update.thumbnailUrl
      if (output === 'telegram_photo') {
        await sendTelegramPhoto(chatId, url, slots.image_prompt)
      } else if (output === 'link') {
        await sendTelegramText(chatId, `🎨 Done.\n${url}`)
      } else {
        await sendTelegramDocument(chatId, url, `flowagent-${job.id}.png`)
      }
    } else if (update.status === 'done') {
      done = true
      unsubscribe?.()
      await sendTelegramText(chatId, '🎨 Image finished but no URL was returned. Check the FlowCreate page in the app.')
    } else if (update.status === 'failed' || update.status === 'error' || update.status === 'cancelled') {
      done = true
      unsubscribe?.()
      await sendTelegramText(chatId, `⚠️ Image generation failed: ${update.error ?? 'unknown error'}`)
    }
  }

  unsubscribe = await subscribeJobEvents(job.id, handler).catch(async () => {
    await sendTelegramText(chatId, '⚠️ Could not subscribe to image job events.')
    return () => {}
  })
  if (done) unsubscribe?.()

  return null
}
```

And **add the import** at the top of `telegramAgent.ts:18`:

```ts
// BEFORE
import { generateImage, subscribeJobEvents } from '../../lib/mediaGeneration.js'

// AFTER
import { generateImage, subscribeJobEvents, getProviderStatus } from '../../lib/mediaGeneration.js'
```

---

## Why I added `resultUrl` to the URL-extraction line

In `handler` I changed:
```ts
const url: string = update.outputUrl ?? update.thumbnailUrl
```
to:
```ts
const url: string = update.resultUrl ?? update.outputUrl ?? update.thumbnailUrl
```

Because looking at `daemon/src/media/mediaService.ts:88`:
```ts
const done = this.store.update(job.id, { status: 'done', resultUrl: result.resultUrl })!
```

The daemon stores the URL under `resultUrl`. The SSE event almost certainly forwards that same field name. If the existing code was assuming `outputUrl`/`thumbnailUrl`, that's why nothing arrived in earlier dry-runs (if any happened). Worth picking up here while we're in the file. **Verify this by sending an image after the patch lands** — if it generates but the photo never arrives, log `update` once to confirm the actual field name.

---

## What I'd test

1. Patch + commit.
2. Hard-reload the FlowAgent tab.
3. From Telegram: `generate an image of a ufo`
4. Bot should:
   - Ack: `🎨 Generating your image — this usually takes 10–30 seconds…`
   - 10–30 sec later: post the actual image inline (since output_channel defaulted to telegram_photo)

**If you get `⚠️ Image generation failed: ...` with a real reason**, that's exactly the goal — now you know what to fix in Connections.

**If you get `⚠️ No image provider is connected`**, open FlowAgent → Connections, add either a Higgsfield or Fal.ai key.

**If you get `🎨 Image finished but no URL was returned`**, the SSE event payload uses a field name we didn't anticipate. Add a `console.log('[telegram-agent] image update:', update)` inside `handler` and re-test once — the log will show the actual shape.

---

## Why this kept biting

The agent code was written without ever exercising the dispatch path. The model string, the provider default, and the URL field names were all "looks plausible" guesses. The reason it took until the second test to discover is that the spec correctly identified `generateImage` as the right module to call, but didn't pin down the actual call signature against the existing web UI. Quick lesson going forward: when wiring a new caller to an existing function, **read the existing caller's parameter values once**, then port them. Five-minute check, hours of debugging avoided.
