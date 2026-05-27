# FlowAgent — "Saved as Desktop App" Only Loads When Claude Code Is Open

**Date:** 2026‑05‑25
**Repo:** `thetwinnovators/FM-AI`
**HEAD inspected:** `b097688`

> Senior engineer + real user framing. Evidence over assumptions.

---

## TL;DR — what's actually happening

**There is no desktop app in this codebase.** No Electron, no Tauri, no Forge, no PWA manifest, no service worker. I verified — searched the entire repo for `electron`, `tauri`, `nwjs`, `webview`, `app.asar`, `manifest.json`, `serviceWorker`. Nothing.

What you almost certainly did:

1. Ran FlowAgent in Claude Code (or your terminal) — that started `npm run dev` (or `npm start`), which spun up a **Vite dev server on `http://localhost:5173`**.
2. Opened that URL in Chrome / Edge / Brave.
3. Clicked the address bar's "**Install as app**" icon (the little screen-with-arrow icon on the right side of the URL bar) or Chrome menu → "Cast, save, and share" → "Install page as app…".
4. Chrome created a standalone window shortcut that points at `http://localhost:5173`.

That standalone window is **not** a packaged desktop app. It's a Chrome shortcut. It only works while a Vite dev server is listening on port 5173. When Claude Code is closed, the dev server is dead, the port returns "connection refused," and the "app" shows a blank page or "This site can't be reached."

That's the entire bug. Everything below is how to actually get the behavior you want.

---

## 1. Why I can prove there's no real desktop app

Evidence from the repo at HEAD `b097688`:

- **`package.json`** dependencies and scripts (verified):
  ```json
  "scripts": {
    "dev": "vite",
    "start": "concurrently \"cd daemon && npm run dev\" \"vite\"",
    "build": "vite build",
    "preview": "vite preview"
  }
  ```
  No `electron`, `electron-builder`, `electron-forge`, `tauri`, `@tauri-apps/cli`, `nwjs`, `nodegui`, `neutralinojs`, or any other shell. Just Vite.

- **`index.html`** loads `src/main.jsx` as a module — that's raw, untranspiled JSX. Only a Vite (or similar) dev server can serve that file. A static double-click of `index.html` from disk would 404 on the script tag.

- **No `public/manifest.json` or `public/manifest.webmanifest`.** Files in `public/` are `favicon.svg` and `icons.svg`. No PWA assets.

- **No service worker** registered anywhere in `src/main.jsx` or `src/App.jsx`.

- **No build artifacts.** There is no `dist/` directory shipped, and `index.html` has no `<link rel="modulepreload">` or `<script src="/assets/index-[hash].js">` you'd expect from a built site. The repo lives in dev-mode only.

So when Chrome "installed" your page, it took a snapshot of `localhost:5173`, hashed it as an app, and made a desktop shortcut. There is nothing in that shortcut that bundles your code. It's just a window with chrome stripped off.

## 2. Why it works when Claude Code is open

Claude Code, when you ran the project, executed something equivalent to `npm run dev` or `npm start` in the project directory. That starts Vite on `:5173` (per `vite.config.js:11`). Vite stays alive as long as that process stays alive. Closing Claude Code kills the spawned child process — Vite shuts down — port 5173 stops listening — your "installed app" can't reach it.

`npm start` also starts the **daemon** on port `:9099` (Fastify, `concurrently` runs both). So even if you fixed Vite, the daemon also needs to be running for MCP/Telegram/etc to work. Two processes, both currently dependent on Claude Code's terminal.

## 3. What you actually want, and how to pick

You have three real options. Listed cheapest first.

### Option A — Make it a proper installed PWA (cheapest, ~1 hour)

A PWA installed from a *production* build serves itself from cache via a service worker. Once installed, opening the desktop shortcut works **offline** — no Vite dev server needed. The web/cloud portion still needs a server, but if you're running everything locally (Ollama, daemon, etc.), you just need a local static server that auto-starts at login. This is the simplest fix.

What you need to add:

1. **Build the site once.** Run `npm run build`. That produces a `dist/` folder with hashed JS/CSS that any static server can serve.

2. **Add a manifest** (`public/manifest.webmanifest`):
   ```json
   {
     "name": "FlowAgent",
     "short_name": "FlowAgent",
     "start_url": "/",
     "display": "standalone",
     "background_color": "#0a0a0a",
     "theme_color": "#0a0a0a",
     "icons": [
       { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
       { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" }
     ]
   }
   ```
   And in `index.html`:
   ```html
   <link rel="manifest" href="/manifest.webmanifest" />
   <meta name="theme-color" content="#0a0a0a" />
   ```

3. **Add a service worker** so the installed app works without the dev server. Easiest path is the `vite-plugin-pwa` package:
   ```bash
   npm i -D vite-plugin-pwa
   ```
   In `vite.config.js`:
   ```js
   import { VitePWA } from 'vite-plugin-pwa'

   export default defineConfig({
     plugins: [
       react(),
       tailwindcss(),
       flowagentSync(),
       elevenlabs(),
       daemonInfo(),
       VitePWA({
         registerType: 'autoUpdate',
         workbox: { globPatterns: ['**/*.{js,css,html,svg,woff2}'] },
         manifest: false  // we already have public/manifest.webmanifest
       })
     ],
     // ... rest unchanged
   })
   ```

4. **Run a permanent local server** for the `dist/` build. Replace the dev-mode habit with:
   ```bash
   npm run build
   npm run preview -- --host 127.0.0.1 --port 4173
   ```
   `vite preview` is a tiny static server. Now install the PWA from `http://localhost:4173` instead of `:5173`. Use the same "Install as app" button.

5. **Auto-start the static server + daemon at login.** On Windows, the simplest way is a `.bat` file in `shell:startup`:
   ```bat
   @echo off
   cd /d C:\path\to\FM-AI
   start /min cmd /c "cd daemon && npm start"
   start /min cmd /c "npm run preview -- --host 127.0.0.1 --port 4173"
   ```
   Press `Win + R`, type `shell:startup`, hit enter, drop the `.bat` file in there. Reboot once. After that, the moment you log in, both your daemon and a local server hosting the built site are running. Your installed desktop shortcut works without Claude Code.

**Pros:** ~1 hour of work, no native packaging tooling, the existing repo barely changes. Works offline once cached.
**Cons:** It's still a Chrome window with a custom icon. No tray icon, no native menus. Daemon and site server live in background terminal windows. Service-worker caching has its own update model that can confuse users in the first few sessions.

### Option B — Wrap it in Tauri (real desktop app, ~half a day)

Tauri builds a small (~3MB) native app that bundles a WebView, your built site, and the daemon binary. The user double-clicks an `.exe` / `.app` and it Just Works. No Node, no Claude Code, no separate servers visible.

Tauri specifically is the right choice for this stack because:
- The project is React + Vite (Tauri's first-class case).
- The daemon is Fastify + better-sqlite3 — Tauri can spawn it as a "sidecar" process and shut it down when the app window closes.
- You get a real Windows installer (`.msi`) and macOS bundle (`.dmg`) at the end.

Outline:

1. `cargo install create-tauri-app && npm i -D @tauri-apps/cli`
2. `npx tauri init` — answer the prompts: dev URL is `http://localhost:5173`, dist dir is `dist/`.
3. In `src-tauri/tauri.conf.json`, configure the daemon binary as a sidecar so it ships with the app and stops when the app closes:
   ```json
   "bundle": {
     "externalBin": ["binaries/flowagent-daemon"]
   }
   ```
   Compile the daemon to a single executable with `pkg` or `bun build --compile`, drop it in `src-tauri/binaries/`.
4. In Rust (`src-tauri/src/main.rs`), spawn the sidecar on app launch:
   ```rust
   tauri::Builder::default()
     .setup(|app| {
       let (_, _) = app.shell().sidecar("flowagent-daemon").unwrap().spawn().unwrap();
       Ok(())
     })
     .run(tauri::generate_context!())
     .unwrap();
   ```
5. `npm run tauri build` produces `.msi`/`.dmg`/`.AppImage`.

**Pros:** Real desktop app. One install, one icon, daemon lifecycle managed automatically, looks native.
**Cons:** Adds Rust to your toolchain. First build is slow. Code-signing on macOS/Windows is its own thing if you ever distribute it.

### Option C — Wrap it in Electron (real desktop app, but heavier)

Same idea as Tauri but with a full Chromium runtime per app. Larger (~150MB) and slower, but the JS-only tooling means no Rust. Use `electron-builder` to produce installers. Daemon runs as a Node child process spawned in `main.js`.

I'd only pick this if you've worked with Electron before and don't want to learn Tauri's Rust setup.

## 4. The right pick for your situation

Given you described yourself as wanting to "save it as a desktop app" without thinking about toolchains, and your stack is already JS-first:

- **Today:** Option A. You can have it working tonight. Spend the 30 min for the manifest + plugin, build the site, drop a `.bat` in startup, reinstall the app from `:4173`.
- **When you want to ship FlowAgent to other users (or yourself on a clean machine):** Option B (Tauri). It produces a single installer you can hand to anyone.

Don't combine them — pick A *or* B, not both. If you do A now and later go to B, the manifest/service-worker bits can be removed once Tauri owns the shell.

## 5. Quick triage — verify the diagnosis before you do anything

To confirm I'm right before you change any code:

1. Close Claude Code completely (kill the terminal where `npm start` ran).
2. Open Task Manager (Windows) or Activity Monitor (macOS). Filter for `node`. Confirm zero `node.exe` / `node` processes belonging to FlowAgent.
3. Open your installed "FlowAgent desktop app" shortcut.
4. **Right-click inside the window** → "Inspect" (Chrome PWA shortcuts retain devtools). Go to the Network tab. Reload.
5. You'll see the document request to `http://localhost:5173/` (or whatever port) fail with `ERR_CONNECTION_REFUSED`.

If you see that error, this whole document applies and Option A or B fixes it. If you see something different (a 200 response with a blank screen, a CORS error, a missing file), tell me what the network tab shows and I'll triage from there.

## 6. Bonus — small things to clean up while you're in there

These are unrelated polish items I noticed while looking at the project metadata:

- **`package.json:2` has `"name": "temp-app"`.** When you build a PWA, that string shows up in some places (developer tools, browser titles before manifest loads, error logs). Set it to `"flowagent"` properly.
- **`index.html:8` `<title>temp-app</title>`** — same. The installed app's window title will literally say "temp-app" until you change this. The manifest's `name` overrides the taskbar/launcher label but the title bar still reads from here on first load.
- **`vite.config.js:11`** uses `process.env.PORT ?? 5173`. If you're going to auto-start at login, set the port explicitly in your `.bat`:
  ```bat
  set PORT=4173 && npm run preview
  ```
  Otherwise some other process might grab 4173 first.

These don't fix the desktop-app problem but they're 30 seconds each and they make the resulting app feel less like a half-finished prototype.

---

## File/line references

- `package.json:1–46` — no Electron/Tauri/PWA tooling
- `daemon/package.json` — separate Node process, not bundled with the frontend
- `index.html:1–28` — loads `src/main.jsx` directly (dev-mode only)
- `public/` — only `favicon.svg` and `icons.svg`; no manifest, no icons in PWA sizes
- `src/main.jsx` — no `serviceWorker.register(...)` call
- `vite.config.js:11, 108–110` — dev :5173, preview :4173
- `vite.config.js:8–107` — three custom plugins (`flowagentSync`, `elevenlabs`, `daemonInfo`) that need to keep working under any new build pipeline; verify after switching to vite-plugin-pwa or Tauri that all three still register
