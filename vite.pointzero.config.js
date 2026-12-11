// vite.pointzero.config.js — the PointZero build.
//
//   npm run build:pointzero   → dist-pointzero/ (served by daemon/src/pointzero/server.ts)
//   npm run dev:pointzero     → Vite on :5181, /api proxied to the PointZero server on :5180
//
// PointZero's code is self-contained in src/pointzero/: the single entry,
// pointzero.html → src/pointzero/main.jsx, imports nothing outside that
// folder. vite.config.js re-exports this file, so plain `vite` and `vitest`
// use it too.
//
// The build writes dist-pointzero/.meta/modules.json, the list of every source
// module in the bundle, which scripts/pointzero/check-bundle.mjs audits.

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { relative, resolve, sep } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dropFontFallbacks } from './scripts/pointzero/fontFallbacks.mjs'

const ROOT = fileURLToPath(new URL('.', import.meta.url))
const OUT_DIR = 'dist-pointzero'
const toRel = (id) => relative(ROOT, id.split('?')[0]).split(sep).join('/')

/** Record every source module that made it into the bundle. */
function moduleManifest() {
  return {
    name: 'pointzero-module-manifest',
    apply: 'build',
    generateBundle() {
      const ids = [...this.getModuleIds()].filter((id) => !id.startsWith('\0')).map(toRel).sort()
      const dir = resolve(ROOT, OUT_DIR, '.meta')
      mkdirSync(dir, { recursive: true })
      writeFileSync(resolve(dir, 'modules.json'), JSON.stringify({ generatedAt: new Date().toISOString(), modules: ids }, null, 2))
    },
  }
}

/** Two typefaces only: the built CSS names no other font (scripts/pointzero/fontFallbacks.mjs). */
function twoTypefacesOnly() {
  return {
    name: 'pointzero-two-typefaces',
    enforce: 'post',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type === 'asset' && file.fileName.endsWith('.css')) file.source = dropFontFallbacks(String(file.source))
      }
    },
  }
}

/** Dev only: every page request gets pointzero.html, never the repository's index.html. */
function pointzeroHtmlFallback() {
  return {
    name: 'pointzero-html-fallback',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const path = (req.url ?? '/').split('?')[0]
        const isPage = req.method === 'GET'
          && (req.headers.accept ?? '').includes('text/html')
          && !path.startsWith('/api/') && !path.startsWith('/@') && !path.startsWith('/src/') && !path.startsWith('/node_modules/')
        if (isPage || path === '/index.html') req.url = '/pointzero.html'
        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [pointzeroHtmlFallback(), react(), tailwindcss(), twoTypefacesOnly(), moduleManifest()],
  server: {
    port: 5181,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:5180', changeOrigin: false },
    },
  },
  // Dictation's speech worker (lib/speech) imports transformers.js, which
  // splits into chunks: only ES-module workers can do that.
  worker: { format: 'es' },
  build: {
    outDir: OUT_DIR,
    emptyOutDir: true,
    rollupOptions: { input: resolve(ROOT, 'pointzero.html') },
  },
  // The server in daemon/ has its own test runner, config and dependencies.
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './vitest.setup.js',
    exclude: ['**/node_modules/**', '**/dist/**', '**/dist-pointzero/**', '**/.claude/worktrees/**', 'daemon/**'],
  },
})
