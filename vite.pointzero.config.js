// vite.pointzero.config.js — the standalone PointZero build.
//
//   npm run build:pointzero   → dist-pointzero/ (served by daemon/src/pointzero/server.ts)
//   npm run dev:pointzero     → Vite on :5181, /api proxied to the PointZero server on :5180
//
// Isolation is done at build time; no FlowAgent code is deleted:
//  - one entry, pointzero.html → src/pointzero/main.jsx, which declares only
//    the venture routes;
//  - VITE_EDITION=pointzero, so FlowAgent-only branches in the venture views
//    (src/venture-flow/edition.js) are compiled out;
//  - the substitutions in src/pointzero/adapters/index.js replace the shared
//    modules that would otherwise pull in other FlowAgent apps;
//  - none of FlowAgent's Vite plugins (state sync, ElevenLabs, launcher and
//    daemon middleware, PWA) are loaded.
//
// The build writes dist-pointzero/.meta/modules.json, the list of every source
// module in the bundle, which scripts/pointzero/check-bundle.mjs audits.

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { relative, resolve, sep } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { SUBSTITUTIONS } from './src/pointzero/adapters/index.js'

const ROOT = fileURLToPath(new URL('.', import.meta.url))
const OUT_DIR = 'dist-pointzero'
const toRel = (id) => relative(ROOT, id.split('?')[0]).split(sep).join('/')

/** Swap shared FlowAgent modules for their PointZero stand-ins, by resolved path. */
function pointzeroSubstitutions() {
  return {
    name: 'pointzero-substitutions',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer || source.startsWith('\0')) return null
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      if (!resolved || resolved.external) return resolved
      const replacement = SUBSTITUTIONS[toRel(resolved.id)]
      return replacement ? resolve(ROOT, replacement) : resolved
    },
  }
}

/** Record every source module that made it into the bundle. */
function moduleManifest() {
  return {
    name: 'pointzero-module-manifest',
    apply: 'build',
    generateBundle() {
      const ids = [...this.getModuleIds()]
        .filter((id) => !id.startsWith('\0'))
        .map(toRel)
        .sort()
      const dir = resolve(ROOT, OUT_DIR, '.meta')
      mkdirSync(dir, { recursive: true })
      writeFileSync(resolve(dir, 'modules.json'), JSON.stringify({ generatedAt: new Date().toISOString(), modules: ids }, null, 2))
    },
  }
}

/** Dev only: every page request gets pointzero.html, never FlowAgent's index.html. */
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
  plugins: [pointzeroSubstitutions(), pointzeroHtmlFallback(), react(), tailwindcss(), moduleManifest()],
  define: {
    'import.meta.env.VITE_EDITION': JSON.stringify('pointzero'),
  },
  server: {
    port: 5181,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:5180', changeOrigin: false },
    },
  },
  build: {
    outDir: OUT_DIR,
    emptyOutDir: true,
    rollupOptions: { input: resolve(ROOT, 'pointzero.html') },
  },
})
