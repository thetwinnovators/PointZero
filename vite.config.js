import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'
import flowagentSync from './vite-plugin-flowagent-sync.js'
import elevenlabs from './vite-plugin-elevenlabs.js'
import daemonInfo from './vite-plugin-daemon-info.js'

// ── env.json: single source of truth for all API keys/secrets ────────────────
// Load it into process.env at startup so BOTH the dev middleware (loadEnv, which
// merges process.env) and the client bundle (Vite exposes VITE_*-prefixed
// process.env vars via import.meta.env) resolve every key from env.json.
// Per Vite's precedence rules, existing process.env wins over .env files, so
// env.json is authoritative; .env.local remains a fallback for any key not set
// here. A missing env.json (CI/Docker) is fine — real env vars are used instead.
try {
  const envJson = JSON.parse(readFileSync(new URL('./env.json', import.meta.url), 'utf-8'))
  for (const [key, value] of Object.entries(envJson)) {
    if (key.startsWith('_')) continue           // skip _comment keys
    if (value == null || value === '') continue // don't clobber with blanks
    process.env[key] = String(value)            // env.json wins
  }
} catch { /* env.json optional — fall back to .env files / real env vars */ }

// v2
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    flowagentSync(),
    elevenlabs(),
    daemonInfo(),
    VitePWA({
      registerType: 'autoUpdate',
      // manifest is in public/manifest.webmanifest — don't generate a second one
      manifest: false,
      workbox: {
        // Cache all build outputs so the installed app works without the dev server
        globPatterns: ['**/*.{js,css,html,svg,woff2,png,ico,webmanifest}'],
        // Runtime cache for Vite proxy routes (Ollama, SearXNG, etc.) is
        // intentionally omitted — those are localhost services, not CDN assets.
        navigateFallback: 'index.html',
      },
    }),
  ],
  server: {
    port: process.env.PORT ? Number(process.env.PORT) : 5173,
    strictPort: true,
    watch: {
      // memory-index.* are written by the Vite endpoint itself. Without this
      // exclusion, every write triggers an HMR reload → app remounts → writes
      // again → infinite loop.
      ignored: ['**/memory-index.json', '**/memory-index.md'],
    },
    proxy: {
      '/api/yahoo-finance': {
        target: 'https://query1.finance.yahoo.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/yahoo-finance/, ''),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FlowAgent/1.0)' },
      },
      '/api/reddit': {
        target: 'https://www.reddit.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/reddit/, ''),
      },
      '/api/hn': {
        target: 'https://hn.algolia.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/hn/, ''),
      },
      '/api/stackexchange': {
        target: 'https://api.stackexchange.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/stackexchange/, ''),
      },
      '/api/github': {
        target: 'https://api.github.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/github/, ''),
      },
      // NOTE: /api/higgsfield is handled by vite-plugin-daemon-info.js using
      // Node's native https.request (avoids undici SSL failures on Windows).
      // NOTE: 127.0.0.1 instead of `localhost` because Node's resolver on Windows
      // can pick ::1 (IPv6) first while Docker port mappings only bind on IPv4 →
      // Vite returns 502 to the client. Explicit IPv4 sidesteps that.
      // SearXNG broad-web metasearch. Defaults to a locally self-hosted instance —
      // public instances aggressively rate-limit programmatic JSON callers.
      // To run locally: `docker run -d -p 8888:8080 searxng/searxng`
      // To point elsewhere: change the target below and restart `vite dev`.
      '/api/searxng': {
        target: 'http://127.0.0.1:8888',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/searxng/, ''),
      },
      // Ollama local LLM — powers Phase 2 document summaries and Phase 3 chat.
      // To run locally: `docker run -d -p 11434:11434 -v ollama:/root/.ollama --name ollama ollama/ollama`
      // Then pull a model:  `docker exec -it ollama ollama pull llama3.2:3b`
      // To point elsewhere (different host/port): change the target and restart `vite dev`.
      '/api/ollama': {
        target: 'http://127.0.0.1:11434',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/ollama/, ''),
        // Idle timeouts. Without these, a stalled Ollama (model loading, busy
        // box) holds requests open forever; the browser's ~6-connections-per-
        // origin cap then queues EVERY other /api call behind them and the
        // whole app appears frozen. 60s of idle kills true stalls without
        // touching active token streams.
        proxyTimeout: 60_000,
        timeout: 65_000,
      },
      // Whisper speech-to-text — two separate containers so Fast vs Accurate
      // actually uses different models at runtime (V2-VT1).
      //
      // Fast  (tiny.en, lowest latency) — port 9001:
      //   docker run -d --name whisper-fast -p 9001:9000 \
      //     -e ASR_MODEL=tiny.en -e ASR_ENGINE=faster_whisper \
      //     onerahmet/openai-whisper-asr-webservice:latest-gpu
      //
      // Accurate (base.en, better quality) — port 9000:
      //   docker run -d --name whisper-accurate -p 9000:9000 \
      //     -e ASR_MODEL=base.en -e ASR_ENGINE=faster_whisper \
      //     onerahmet/openai-whisper-asr-webservice:latest-gpu
      //
      // If you only run one container, point both proxies at the same port.
      '/api/stt-fast': {
        // Falls back to the same container as /api/stt when a dedicated
        // fast container on :9001 is not running. Start a second container on
        // :9001 (tiny.en model) for true fast/accurate split — see comment above.
        target: 'http://127.0.0.1:9000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/stt-fast/, ''),
      },
      '/api/stt': {
        target: 'http://127.0.0.1:9000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/stt/, ''),
      },
      // Kiwi flight price API removed — api.skypicker.com is decommissioned (returns 502).
      // The current Tequila API requires a paid key. FlightSearch degrades to links-only.
    },
  },
  // Pre-bundle all deps that are imported by lazy-loaded routes so Vite's
  // optimizer writes a stable hash for them up front. Without this, editing
  // files while these chunks are stale causes hash mismatches → dynamic imports
  // fail (Failed to fetch) or load partially-evaluated modules (ReferenceError).
  // prism-react-renderer is the main offender — used in 7 components across
  // multiple lazy routes and always the root of the dep-cache corruption errors.
  optimizeDeps: {
    include: [
      'prism-react-renderer',
      'react',
      'react-dom',
      'react-dom/client',
      'react-router-dom',
      'mammoth/mammoth.browser',
      'pdfjs-dist',
      // recharts: pre-bundling gives it a stable hash and avoids CJS interop
      // issues on cold starts. Keep recharts@^2.x — recharts@3.x introduced
      // an es-toolkit dependency that triggers a Rolldown/Vite 8 CJS thunk
      // name-collision bug (`var require_isUnsafeProperty = require_isUnsafeProperty()`
      // self-call → "not a function") that no optimizeDeps config can fix.
      'recharts',
    ],
  },
  build: {
    rollupOptions: {
      output: {
        // Split large, stable vendor libraries into separate chunks so browsers
        // can cache them independently across deploys. With lazy routing, the
        // main entry chunk becomes very small (~20 KB) and these vendor chunks
        // are fetched in parallel with the first route chunk.
        manualChunks(id) {
          // React runtime — changes only on React upgrades
          if (id.includes('/node_modules/react/') ||
              id.includes('/node_modules/react-dom/') ||
              id.includes('/node_modules/scheduler/')) {
            return 'react-vendor'
          }
          // React Router — separate so a router upgrade doesn't bust React cache
          if (id.includes('/node_modules/react-router')) {
            return 'router'
          }
          // Lucide icon set is large (~200 KB raw) — isolate for long-term caching
          if (id.includes('/node_modules/lucide-react')) {
            return 'lucide'
          }
          // prism-react-renderer is imported by 7 components across lazy routes;
          // isolating it prevents hash collisions that cause dep-cache corruption.
          if (id.includes('/node_modules/prism-react-renderer')) {
            return 'prism'
          }
        },
      },
    },
  },
  preview: {
    port: process.env.PORT ? Number(process.env.PORT) : 4173,
    strictPort: true,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './vitest.setup.js',
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.worktrees/**',
      '**/.claude/worktrees/**',
      // The daemon has its own runner, its own config and its own
      // dependencies. Collecting its tests here passes locally only because
      // `daemon/node_modules` happens to be sitting next door — anywhere that
      // installs just the app, they fail to import `playwright`. Worse, the
      // positional filters vitest takes are substring matches on the path, so
      // `src/flow-academy` silently also selected `daemon/src/flow-academy`.
      'daemon/**',
    ],
  },
})
