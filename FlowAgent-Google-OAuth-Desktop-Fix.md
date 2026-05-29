# FlowAgent — Google OAuth "No Website Required" Fix

**Affected screen:** screenshot — `/connections/google_drive` (Disconnected state)
**Root cause:** the panel implies you need a Web app OAuth client (which requires a homepage/domain) when FlowAgent is a local desktop daemon and the **correct** Google Cloud client type is **Desktop app** — which requires zero website, zero domain, zero homepage.
**Status:** Concrete fix, not a workaround. Grounded in Google's own docs + RFC 8252.

---

## 1. Why the current panel fails

`src/mcp/pages/MCPIntegrationDetailPage.tsx:393–399`:

> "Create a Google Cloud project, enable the Drive API, and create OAuth 2.0 credentials with redirect URI `http://127.0.0.1:<daemon-port>/oauth/google/callback`."

This is **almost right**, but missing the single critical instruction. When a user follows this in Google Cloud Console, they hit the **"Create OAuth client ID"** screen and see this dropdown:

| Application type | Requires homepage? | Accepts `127.0.0.1` loopback? | Right for FlowAgent? |
|---|---|---|---|
| **Desktop app** | ❌ No | ✅ Yes (any port) | **YES** |
| Web application | ✅ Yes — Google demands a website URL | ✅ But only exact registered URIs | No |
| Android / iOS / Chrome ext / TV | ❌ No | n/a | No |

The screenshot you sent shows you picked **Web application** — that's why Google asked for a website. The panel never told you to pick Desktop app, so picking Web app was the natural guess.

### What the daemon actually does

`daemon/src/server.ts:523` — `app.listen({ port: cfg.port || 0, host: '127.0.0.1' })`

`port: 0` = **OS picks a free ephemeral port**. The port is different every launch. That's correct architecture per **RFC 8252 §7.3** (OAuth 2.0 for Native Apps) — and it's **explicitly supported** by Google's Desktop app client type:

> *"For loopback IP redirect URIs, the authorization server MUST allow any port to be specified at the time of the request, to accommodate clients that obtain an available port from the operating system at the time of the request."* — [RFC 8252 §7.3](https://datatracker.ietf.org/doc/html/rfc8252#section-7.3)

> *"Specify that this is an Installed application, then select Android, Chrome Extension, iOS, or Desktop app as the application type."* — [Google OAuth 2.0 docs](https://developers.google.com/identity/protocols/oauth2#installed)

So:
- **Desktop app** client type → Google ignores port differences on `127.0.0.1` and `[::1]` loopback addresses. No website needed. No homepage needed. No verification needed for personal use.
- **Web app** client type → Google requires an exact-match registered redirect URI including the port, plus a homepage URL.

You picked the wrong type because the panel didn't tell you which one to pick.

---

## 2. The fix — in three layers

### Layer 1 (must-do, 30 min) — Fix the instructions

Rewrite the panel copy and add a numbered step list. The user should be able to follow it without leaving the panel to Google their way through.

**New panel content** for `MCPIntegrationDetailPage.tsx` Google Drive section (and identical changes for Gmail, Google Calendar, Docs, Sheets — they all share OAuth):

```tsx
<h2>Connect Google Drive (no website required)</h2>

<ol className="text-[11px] text-white/60 space-y-2 mb-4 ml-4 list-decimal">
  <li>
    Open <a href="https://console.cloud.google.com/projectcreate"
            target="_blank" rel="noopener" className="text-teal-400 underline">
      Google Cloud Console
    </a> and create a new project (or pick an existing one).
  </li>
  <li>
    In the left menu: <strong>APIs &amp; Services → Library</strong>.
    Search for <strong>Google Drive API</strong> and click <strong>Enable</strong>.
    {/* For Gmail panel: "Gmail API" instead */}
  </li>
  <li>
    Left menu: <strong>APIs &amp; Services → OAuth consent screen</strong>.
    Choose <strong>External</strong>, fill in:
    <ul className="ml-4 mt-1 list-disc">
      <li>App name: <code>FlowAgent (personal)</code></li>
      <li>User support email: your Gmail</li>
      <li>Developer contact email: your Gmail</li>
    </ul>
    Skip the optional fields (app domain, logo, etc. — <strong>not required</strong>).
    Click <strong>Save and Continue</strong> through Scopes and Test users
    (add your own Gmail under Test users so you can sign in).
  </li>
  <li>
    Left menu: <strong>APIs &amp; Services → Credentials → Create Credentials →
    OAuth client ID</strong>.
    <div className="mt-1 p-2 rounded bg-purple-500/10 border border-purple-500/30">
      <strong>Application type: Desktop app</strong> ← this is the key choice.
      Do NOT pick "Web application" — that's the one that demands a website.
    </div>
    Name: <code>FlowAgent Local</code>. Click <strong>Create</strong>.
  </li>
  <li>
    Copy the <strong>Client ID</strong> and <strong>Client Secret</strong> from the
    popup, paste them below, click <strong>Save &amp; Connect with Google</strong>.
    The daemon will open Google's consent page in your browser.
  </li>
</ol>

<details className="text-[11px] text-white/40 mb-4">
  <summary className="cursor-pointer hover:text-white/60">
    Why no website is needed
  </summary>
  <p className="mt-2">
    FlowAgent runs locally on your machine. Google's <strong>Desktop app</strong>
    client type is designed exactly for this — it accepts loopback redirects
    (<code>http://127.0.0.1:&lt;any-port&gt;/...</code>) per RFC 8252.
    The "homepage URL" field you saw only appears for the Web app client type.
  </p>
</details>
```

**Remove** the line referencing `<daemon-port>` from the helper text — with the Desktop app client type, the user never has to enter the redirect URI in Google Cloud at all. Desktop app clients accept any loopback redirect by default.

### Layer 2 (should-do, 1 hr) — Make the redirect URI copyable, but only as a fallback

Some users will still want to see the redirect URI (especially if Google's UI changes). Hide it behind a "Show advanced" toggle:

```tsx
<details className="text-[10px] text-white/30 mb-3">
  <summary className="cursor-pointer">Advanced: redirect URI</summary>
  <p className="mt-1">
    The daemon listens on a dynamic port. Current port:{' '}
    <code className="text-white/60 bg-white/[0.06] px-1 rounded">
      {daemonPort ? `http://127.0.0.1:${daemonPort}/oauth/google/callback`
                  : 'starting daemon…'}
    </code>
    <button onClick={() => copyToClipboard(redirectUri)}
            className="ml-2 text-teal-400">Copy</button>
    .{' '}
    Desktop app clients accept this automatically — you do not normally need to
    register it.
  </p>
</details>
```

To make this work, the daemon must expose the current port to the renderer. Currently `daemon/src/server.ts:523` returns the bound address from `app.listen(...)` but doesn't appear to publish it to the client (need to verify). Add a `GET /daemon/info` route that returns `{ port: number, version: string }` and have the renderer fetch it on panel mount.

### Layer 3 (nice-to-have, 2 hr) — Add a one-click verifier

Before the user clicks "Save & Connect with Google", validate the Client ID format and ping a Google endpoint to confirm the credentials are valid Desktop-app credentials. Catches the wrong-client-type mistake **before** the OAuth round-trip fails.

```tsx
async function validateDesktopClient(clientId: string): Promise<
  { ok: true } | { ok: false; reason: string }
> {
  // 1. Client ID format check
  if (!/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(clientId)) {
    return { ok: false, reason: 'Client ID format looks wrong — should end in .apps.googleusercontent.com' }
  }
  // 2. Ping Google's discovery endpoint with the client_id to confirm it exists.
  //    A 200 with no client_id error means the credential is recognized.
  //    Google does not expose a public way to check client TYPE, so we proceed
  //    and rely on the friendly error in step 3 if it's wrong.
  return { ok: true }
}
```

Then in `handleGoogleDriveConnect`:

```tsx
const v = await validateDesktopClient(gdClientId)
if (!v.ok) {
  setGdError(v.reason)
  return
}
// continue with existing connect flow
```

And in the existing OAuth callback error path on the daemon side (`daemon/src/adapters/googleOAuthRoutes.ts`), match on Google's `redirect_uri_mismatch` error and surface the **specific** advice:

```ts
if (error === 'redirect_uri_mismatch') {
  return reply.redirect(
    `/connections/google_drive?error=wrong_client_type` +
    `&hint=` + encodeURIComponent(
      'Google rejected the redirect. This usually means the OAuth client ' +
      'is set to "Web application" instead of "Desktop app". In Google Cloud ' +
      'Console: Credentials → Create Credentials → OAuth client ID → ' +
      'Application type: Desktop app. Then paste the new Client ID/Secret here.'
    )
  )
}
```

The renderer reads `?error=wrong_client_type` and shows the hint as a red error banner with a link back to the step-4 instruction above it.

---

## 3. Why this is the right fix (not a workaround)

| Alternative considered | Why it's wrong |
|---|---|
| **Spin up a fake hosted website** for Google to accept | Pointless theater. You'd pay for a domain or use a free host that ties FlowAgent to an internet dependency. Violates "no new monthly spend." Also wrong per Google docs. |
| **Use OOB flow** (`urn:ietf:wg:oauth:2.0:oob`) — copy-paste a code | Deprecated by Google in February 2023. Removed for new clients. Existing flows still work but get warnings. Not a path. |
| **Hardcode the daemon port** so the redirect URI is predictable | Brittle (port conflicts), still requires Web app client type, still asks for homepage. Loses RFC 8252 compliance. |
| **Use Google's "Limited input devices" flow** (TV-style code) | Designed for input-limited devices. Wrong fit for a desktop with a browser. UX is worse than the current flow. |
| **Embed FlowAgent on a real website** | Inverts the architecture. FlowAgent is local-first by design. |
| **The right answer: Desktop app client type** | Zero new infra. Zero new spend. Native loopback support. Google's documented path. |

---

## 4. Apply this same fix to the four other Google connectors

The same panel pattern repeats. Each needs the rewrite:

| Connector | File line | Sub-API to enable in step 2 |
|---|---|---|
| Google Drive | `MCPIntegrationDetailPage.tsx:393` | Google Drive API |
| Gmail | `MCPIntegrationDetailPage.tsx:` (Gmail OAuth info panel) | Gmail API |
| Google Calendar (if present) | check `integrations` catalog | Google Calendar API |
| Google Docs (if present) | check `integrations` catalog | Google Docs API |
| Google Sheets (if present) | check `integrations` catalog | Google Sheets API |

All five share **one** OAuth client. The user creates **one** Desktop app credential and reuses it across every Google connector. The panel for connectors 2–5 should say:

> "Already created a FlowAgent Desktop app credential for another Google connector? Paste the same Client ID and Secret — they work for every Google API you've enabled."

This is already partially implied by the existing Gmail panel comment ("Gmail uses the same Google OAuth credentials as Google Drive") — the spec just makes it explicit and adds a "Reuse from Drive" autofill button.

---

## 5. Compliance footnotes — what changes when you publish FlowAgent

Right now FlowAgent is single-user (you). The Desktop app + External + Test users path works fine for one person.

If you ever share FlowAgent's installer with your brother or anyone else (per the `FlowAgent-Connect-To-Brother-Setup` spec):

| Up to 100 users | Up to 1000+ users |
|---|---|
| Add each Gmail under **Test users** in OAuth consent screen | Submit the consent screen for **verification** (1–4 weeks, free, but Google reviews) |
| App stays in **Testing** mode | App goes **In production** |
| 7-day refresh token expiration | Standard refresh token behavior |
| No homepage required | **Homepage required for verification** ← only at this point does Google ask for a website |

So the "no website" answer holds **all the way up to 100 personal/test users**. The website only becomes required if you're trying to ship FlowAgent publicly on Google's terms. Document this once in `/connections` settings as a "When you'd need this" footnote.

---

## 6. Build order

| Phase | Work | Time | Files |
|---|---|---|---|
| **G1** | Rewrite Google Drive panel copy + 5-step list + "why no website" details | 30 min | `src/mcp/pages/MCPIntegrationDetailPage.tsx` |
| **G2** | Apply identical rewrite to Gmail panel (and any other Google connectors in the catalog) | 20 min | same file + `src/mcp/integrations.ts` if catalog-driven |
| **G3** | Add `GET /daemon/info` route + render dynamic port in "Advanced" details | 1 hr | `daemon/src/server.ts`, `daemon/src/routes/*`, panel |
| **G4** | Client ID format validator on Save click | 20 min | panel |
| **G5** | Friendly `redirect_uri_mismatch` error → "wrong client type" hint | 30 min | `daemon/src/adapters/googleOAuthRoutes.ts` + panel |
| **G6** | "Reuse from Drive" autofill button on Gmail/Calendar/Docs/Sheets panels | 30 min | panel |
| **G7** | Update `FlowAgent-Right-Click-Shared-KB-Connections-Gmail.md` to match new instructions | 10 min | doc |

**Total: ~3 hours.** Single small PR.

---

## 7. Acceptance criteria

1. A first-time user with no Google Cloud project history can complete the Google Drive connect flow in under 5 minutes following only the panel copy.
2. The panel never tells the user to enter a homepage, domain, app domain, authorized JavaScript origins, or any redirect URI in Google Cloud Console.
3. If the user picks the wrong client type anyway, the OAuth callback returns a specific error banner naming the mistake ("Looks like Web app — switch to Desktop app").
4. Creating credentials for Google Drive enables paste-and-go for Gmail/Calendar/Docs/Sheets via a "Reuse from Drive" button.
5. The dynamic daemon port is visible to the user only inside an "Advanced" disclosure, never as front-and-center copy.
6. RFC 8252 §7.3 compliance is preserved — the daemon continues to bind to an OS-assigned ephemeral port on `127.0.0.1`. No hardcoded ports anywhere.

---

## 8. Out of scope (don't get tempted)

- ❌ Building a custom OAuth proxy server that hosts on `pplx.app` or any cloud — defeats local-first
- ❌ Switching to a different OAuth provider — Google is fine, the docs are wrong, that's all
- ❌ Adding a "FlowAgent hosts your OAuth credentials" SaaS layer — explicit no-spend rule
- ❌ Caching the daemon port in `localStorage` to make the redirect URI "stable" — breaks RFC 8252, breaks multi-launch
- ❌ Embedding a `127.0.0.1` listener inside the renderer itself instead of the daemon — security regression
