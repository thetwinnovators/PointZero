# Claude — Diagnose & Fix Telegram Soul Image Dispatch

We've already changed `SOUL_MODEL_ID` to `'higgsfield-ai/soul/standard'` in `src/mcp/services/telegramAgent.ts` and committed (`fd82326`), but the user is still getting the same failure response. **Don't assume which failure — diagnose first, then fix.**

---

## Step 1 — Confirm the user is running the new code

Verify the dev server picked up `fd82326`. In the FlowAgent terminal, check Vite's last HMR log line — if it doesn't mention `telegramAgent.ts` after the commit timestamp (~20:09 UTC), restart Vite:

```bash
# kill the running vite, then
npm run dev
```

Tell the user to **hard-reload the FlowAgent browser tab** (Ctrl+Shift+R / Cmd+Shift+R). The Telegram polling worker holds closures over imported functions; HMR doesn't always replace them. This is non-negotiable — without a hard reload, the new code isn't running even if `git log` shows it.

---

## Step 2 — Verify the model ID reaches the Higgsfield provider intact

Open `daemon/src/media/providers/higgsfield.ts` and look at line 33:

```ts
res = await fetch(`${BASE}/${modelId}`, ...)
```

That confirms whatever string we pass becomes the URL path. Now add a temporary log right before that line:

```ts
console.log('[higgsfield] POST', `${BASE}/${modelId}`)
```

Restart the daemon. From Telegram, send: `generate an image of a ufo`. Capture the exact URL the daemon logs.

There are exactly three possibilities:

### Branch A — Logs `${BASE}/higgsfield-ai/soul/standard`

The model ID is reaching the provider intact. Higgsfield's API is rejecting it.

**Fix:** Change `SOUL_MODEL_ID` in `telegramAgent.ts` to `'soul/standard'` (drop the `higgsfield-ai/` prefix). The provider tests at `daemon/src/media/__tests__/providers.test.ts:18,29` use this form, suggesting it's what the provider was originally written for.

Commit, push, hard-reload, retest. If `'soul/standard'` also 404s, the user needs to grab the exact path from their Higgsfield dashboard — Models page → click Soul → look for "Model ID" or the URL path shown next to the model name.

### Branch B — Logs `${BASE}/higgsfield/image-v1` (or anything other than Soul)

Some other code path is overriding `SOUL_MODEL_ID`. Search the agent file:

```bash
grep -n "image-v1\|model:" src/mcp/services/telegramAgent.ts
```

There should be exactly one `model:` assignment in `doGenerateImage` and it should reference `SOUL_MODEL_ID`. If you find another hardcoded model, remove it.

### Branch C — No log at all

The daemon isn't being hit, or the agent never calls `generateImage`.

- Check the Vite/daemon process output for the user's test message timestamp. If neither shows the request, the polling worker is dead.
- Inspect `src/App.jsx` around lines 142–192 (TelegramPollingWorker mount).
- Check the browser console for errors after the user sends the Telegram message.

---

## Step 3 — Confirm the error path is surfacing the real reason

In `src/mcp/services/telegramAgent.ts` around line 320, find the catch block in `doGenerateImage`. It should look like this:

```ts
} catch (err: any) {
  const code = err?.code ?? 'error'
  const msg = err?.message ?? err?.error ?? 'unknown error'
  console.error('[telegramAgent] generateImage failed', { code, msg, err })
  // ... sendTelegramText with msg
}
```

The `console.error` is critical — without it, you only see whatever the user reports from Telegram. Add it if it's missing.

---

## Step 4 — Apply the right fix and clean up

Once you know which Step 2 branch matched, apply the matching fix. After verifying it works:

1. Remove the temporary `console.log` in `higgsfield.ts`.
2. Keep the `console.error` in `telegramAgent.ts` — it's defensive and small.
3. Commit, push.

---

## When you reply to the user, include

1. Which Step 2 branch matched (which URL the daemon logged).
2. What you changed.
3. The commit SHA.
4. **A one-line statement: "Hard-reload the FlowAgent tab in your browser and retest."**

Don't skip #4 — stale browser closures have caused three confused test cycles in this session already.

---

## Why this diagnostic instead of another guess

We've changed `SOUL_MODEL_ID` twice already (`higgsfield/soul` → `higgsfield-ai/soul/standard`) without verifying what URL the daemon actually sends to Higgsfield. The 2-line log in Step 2 ends the guessing — whichever URL gets logged tells us definitively whether (a) the ID isn't reaching the provider, (b) the wrong ID is reaching it, or (c) the call isn't happening at all. Pick one, fix it, done.
