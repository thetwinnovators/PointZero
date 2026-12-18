#!/usr/bin/env node
// prototype/pointzero/build.mjs — the single-file prototype.
//
//   node prototype/pointzero/build.mjs   → prototype/pointzero/PointZero prototype.html
//
// Builds the real app (src/pointzero) with the in-page server
// (fakeServer.js) as one script, then puts the script, the styles, the fonts
// and the sample data into one HTML file that opens from disk (file://).

import { build } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readFileSync, writeFileSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dropFontFallbacks } from '../../scripts/pointzero/fontFallbacks.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..', '..')
const OUT = join(HERE, 'dist')
// Recording new playback (README "Record new data"): PZ_RECORD_TO is the recorder's address. That build
// sends .0's model calls there instead of playing them back, and is written to PZ_RECORD_OUT, never shipped.
const RECORD_TO = process.env.PZ_RECORD_TO ?? ''
if (RECORD_TO && !process.env.PZ_RECORD_OUT) throw new Error('PZ_RECORD_TO needs PZ_RECORD_OUT, the file to write the recording build to.')
const TARGET = RECORD_TO ? resolve(process.env.PZ_RECORD_OUT) : join(HERE, 'PointZero prototype.html')
const posix = (p) => p.split('\\').join('/')

/** The app reads window.location.pathname and .search in a few places: read the hash instead (routing.js). */
function hashAddress() {
  return {
    name: 'prototype-hash-address',
    enforce: 'pre',
    transform(code, id) {
      if (!posix(id).includes('/src/pointzero/') || !/\.(jsx?|tsx?)$/.test(id.split('?')[0])) return null
      if (!code.includes('window.location.')) return null
      return code.replace(/window\.location\.pathname/g, 'window.__pzPath()').replace(/window\.location\.search\b/g, 'window.__pzSearch()')
    },
  }
}

/**
 * No admin in the prototype (user, 2026-12-18: "remove the admin feature from the prototype"):
 * no role choice on sign-in, nobody is an admin (so no Admin portal item in the user menu),
 * and no /admin page. Applied to this build only; the app keeps it. Each removal must apply,
 * or the build stops, so a change in the app cannot quietly bring admin back.
 */
const NO_ADMIN = {
  'src/pointzero/PointZeroApp.jsx': [
    [/^[ \t]*admin: \(\) => import\('\.\/views\/admin\/AdminDraftView\.jsx'\),\r?\n/m, ''],
    [/^const AdminDraftView = lazy\(PAGES\.admin\)\r?\n/m, ''],
    [/^[ \t]*<Route path="\/admin" element=\{<AdminDraftView \/>\} \/>\r?\n/m, ''],
  ],
  'src/pointzero/core/session.js': [
    [/export const isAdmin = \(session\) => session\?\.role === 'admin'/, 'export const isAdmin = () => false'],
    [/role: role === 'admin' \? 'admin' : 'member'/, "role: 'member'"],
  ],
  'src/pointzero/views/auth/SignInView.jsx': [
    [/\{\/\* Demo only: an admin lands[\s\S]*?<\/div>\r?\n(\s*<Button pzId="auth\.continue")/, '$1'],
  ],
}
// The app guide (Help and .0 read it) loses its admin entries too, so nothing points to admin.
const NO_ADMIN_GUIDE = {
  'src/pointzero/views/admin/admin.pz.json': () => true,
  'src/pointzero/shell.pz.json': (e) => e.id === 'auth.role' || e.id === 'shell.user.admin',
}
function noAdmin() {
  return {
    name: 'prototype-no-admin',
    enforce: 'pre',
    transform(code, id) {
      const guide = Object.keys(NO_ADMIN_GUIDE).find((f) => posix(id).split('?')[0].endsWith(f))
      if (guide) {
        const json = JSON.parse(code), drop = NO_ADMIN_GUIDE[guide]
        let dropped = 0
        for (const k of ['pages', 'components']) {
          const kept = (json[k] ?? []).filter((e) => !drop(e))
          dropped += (json[k] ?? []).length - kept.length
          json[k] = kept
        }
        if (!dropped) throw new Error(`No admin: ${guide} has no admin entries any more. Update NO_ADMIN_GUIDE in build.mjs.`)
        return JSON.stringify(json)
      }
      const file = Object.keys(NO_ADMIN).find((f) => posix(id).split('?')[0].endsWith(f))
      if (!file) return null
      for (const [find, put] of NO_ADMIN[file]) {
        if (!find.test(code)) throw new Error(`No admin: ${file} no longer matches ${find}. Update NO_ADMIN in build.mjs.`)
        code = code.replace(find, put)
      }
      return code
    },
  }
}

/** Two typefaces only, as in the real build (vite.pointzero.config.js). */
function twoTypefacesOnly() {
  return {
    name: 'prototype-two-typefaces',
    enforce: 'post',
    generateBundle(_o, bundle) {
      for (const f of Object.values(bundle)) if (f.type === 'asset' && f.fileName.endsWith('.css')) f.source = dropFontFallbacks(String(f.source))
    },
  }
}

rmSync(OUT, { recursive: true, force: true })
await build({
  root: ROOT,
  configFile: false,
  base: './',
  logLevel: 'warn',
  publicDir: false,
  define: { __PZ_RECORD_TO__: JSON.stringify(RECORD_TO) },
  plugins: [hashAddress(), noAdmin(), react(), tailwindcss(), twoTypefacesOnly()],
  resolve: {
    // Dictation needs a downloaded speech model: not in the prototype.
    alias: [{ find: /^.*\/lib\/speech\/dictation\.js$/, replacement: join(HERE, 'dictation.js') }],
  },
  build: {
    outDir: OUT,
    emptyOutDir: true,
    assetsInlineLimit: 100_000_000,   // fonts and images go into the CSS and JS
    cssCodeSplit: false,
    modulePreload: false,
    chunkSizeWarningLimit: 100_000,
    rollupOptions: {
      input: join(HERE, 'index.html'),
      output: { inlineDynamicImports: true },
    },
  },
})

const htmlPath = join(OUT, 'prototype', 'pointzero', 'index.html')
let html = readFileSync(htmlPath, 'utf8')
const links = html.match(/<script[^>]+src=|<link[^>]+stylesheet/g) ?? []
if (links.length !== 2) throw new Error(`Expected one script and one stylesheet, found ${links.length} linked files.`)
const read = (href) => readFileSync(join(dirname(htmlPath), href), 'utf8')

// The script: inline, as a module (an inline module runs from file://; a linked one does not).
html = html.replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/, (_m, src) => {
  // "</script" would end the script early: in JS source it only occurs in strings and regexes, where "<\/script" means the same.
  // "<!--" would put the parser in its escaped state: write it "<\x21--", the same in strings, templates and regexes.
  const js = read(src).replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\x21--')
  if (/String\.raw/.test(js)) console.warn('Note: the script uses String.raw; check that no escaped text sits inside one.')
  return `<script type="module">\n${js}\n</script>`
})
html = html.replace(/<link rel="stylesheet" crossorigin href="([^"]+)">/, (_m, href) => `<style>\n${read(href)}\n</style>`)
// The module script needs the page parsed first; move it to the end of the body.
const script = html.match(/<script type="module">[\s\S]*?<\/script>/)[0]
// Function replacements: the script is full of $ signs a replacement string would read as patterns.
html = html.replace(script, () => '').replace('</body>', () => `${script}\n</body>`)

writeFileSync(TARGET, html)
rmSync(OUT, { recursive: true, force: true })   // the intermediate build is not needed
console.info(`Wrote ${TARGET} (${(statSync(TARGET).size / 1024 / 1024).toFixed(1)} MB)`)
