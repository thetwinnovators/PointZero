/**
 * What the project imports, against what it declared.
 *
 * Implementation finished a coherent React application — twenty files, right
 * domain, no framework contamination visible in the source tree — and Critique
 * could not start it:
 *
 *     MODULE_NOT_FOUND at vite.config.ts:24
 *
 * vite.config.ts imported `@vitejs/plugin-react-swc`; package.json declared
 * exactly one dependency, `vite`. No react, no react-dom, no plugin. Run
 * against that workspace this check found six, including a `vue` import hidden
 * under public/ that a search of src/ had missed entirely.
 *
 * ── The false positive is the thing to test hardest ──────────────────────
 *
 * The first version also reported `~` as a missing package. One bad finding in
 * seven is how a check like this gets switched off, and then the six real ones
 * stop being caught too — so the alias cases get more tests than the obvious
 * ones.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { checkImports, packageOf } from '../verification/imports.js'

let root: string
const ws = () => ({ root } as never)

const write = (rel: string, body: string) => {
  const full = join(root, rel)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, body, 'utf8')
}
const manifest = (deps: object = {}, dev: object = {}) =>
  write('package.json', JSON.stringify({ dependencies: deps, devDependencies: dev }))
const install = (pkg: string) => mkdirSync(join(root, 'node_modules', pkg), { recursive: true })

beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'fcb-imports-')) })
afterEach(() => { rmSync(root, { recursive: true, force: true }) })

describe('packageOf', () => {
  it('takes the package from a subpath', () => {
    expect(packageOf('react-dom/client')).toBe('react-dom')
    expect(packageOf('@vitejs/plugin-react/x')).toBe('@vitejs/plugin-react')
  })

  it('ignores files in this project', () => {
    expect(packageOf('./App')).toBe(null)
    expect(packageOf('../lib/x')).toBe(null)
    expect(packageOf('/abs/path')).toBe(null)
  })

  it('ignores path aliases, which are not packages', () => {
    // The false positive that shipped in the first version.
    expect(packageOf('~')).toBe(null)
    expect(packageOf('~/components/Button')).toBe(null)
    expect(packageOf('@/components/Button')).toBe(null)
    expect(packageOf('#internal/thing')).toBe(null)
  })

  it('ignores Node builtins, with or without the prefix', () => {
    expect(packageOf('fs')).toBe(null)
    expect(packageOf('node:fs')).toBe(null)
    expect(packageOf('path')).toBe(null)
  })

  it('ignores virtual modules and URL schemes', () => {
    expect(packageOf('virtual:uno.css')).toBe(null)
    expect(packageOf('https://esm.sh/react')).toBe(null)
  })

  it('keeps a real scoped package', () => {
    expect(packageOf('@vitejs/plugin-react-swc')).toBe('@vitejs/plugin-react-swc')
  })
})

describe('checkImports', () => {
  it('catches the case that reached Critique', () => {
    manifest({}, { vite: '^5' })
    write('vite.config.ts', "import react from '@vitejs/plugin-react-swc'\nexport default {}")
    write('src/App.tsx', "import React from 'react'\nexport default () => null")

    const result = checkImports(ws())
    expect(result.ok).toBe(false)
    expect(result.missing.map((m) => m.pkg).sort()).toEqual(['@vitejs/plugin-react-swc', 'react'])
    expect(result.problem).toContain('vite.config.ts')
  })

  it('looks outside src, where a stray framework was hiding', () => {
    // The vue import was under public/, which a search of src/ never saw.
    manifest({}, { vite: '^5' })
    write('public/src/index.tsx', "import { createApp } from 'vue'")
    expect(checkImports(ws()).missing.map((m) => m.pkg)).toContain('vue')
  })

  it('passes when everything imported is declared', () => {
    manifest({ react: '^18' }, { vite: '^5' })
    write('src/App.tsx', "import React from 'react'\nimport './App.css'")
    write('vite.config.ts', "import { defineConfig } from 'vite'")
    expect(checkImports(ws()).ok).toBe(true)
  })

  it('separates "installed but undeclared" from "missing", and does not block on it', () => {
    manifest({}, {})
    install('lodash')
    write('src/x.ts', "import _ from 'lodash'")

    const result = checkImports(ws())
    // It runs here, so it does not stop a build — but it breaks a fresh
    // install, so it is not silent either.
    expect(result.ok).toBe(true)
    expect(result.undeclared.map((u) => u.pkg)).toEqual(['lodash'])
    expect(result.missing).toHaveLength(0)
  })

  it('does not read imports out of comments', () => {
    manifest({}, {})
    write('src/x.ts', "// import ghost from 'not-real'\n/* import other from 'also-not-real' */\nexport const a = 1")
    expect(checkImports(ws()).missing).toHaveLength(0)
  })

  it('finds require and dynamic import too', () => {
    manifest({}, {})
    write('src/a.ts', "const x = require('cjs-only')")
    write('src/b.ts', "const y = await import('lazy-thing')")
    expect(checkImports(ws()).missing.map((m) => m.pkg).sort()).toEqual(['cjs-only', 'lazy-thing'])
  })

  it('finds a re-export', () => {
    manifest({}, {})
    write('src/x.ts', "export { thing } from 'some-pkg'")
    expect(checkImports(ws()).missing.map((m) => m.pkg)).toEqual(['some-pkg'])
  })

  it('counts peer and optional dependencies as declared', () => {
    write('package.json', JSON.stringify({ peerDependencies: { react: '^18' }, optionalDependencies: { fsevents: '*' } }))
    write('src/x.ts', "import React from 'react'\nimport fsevents from 'fsevents'")
    expect(checkImports(ws()).ok).toBe(true)
  })

  it('skips node_modules, or it would report the whole tree', () => {
    manifest({}, {})
    install('somedep')
    write('node_modules/somedep/index.js', "require('a-transitive-thing')")
    write('src/x.ts', "export const a = 1")
    expect(checkImports(ws()).missing).toHaveLength(0)
  })

  it('says how many files it read, so nothing scanned is distinguishable from nothing found', () => {
    manifest({}, {})
    write('src/a.ts', 'export const a = 1')
    write('src/b.tsx', 'export const b = 2')
    expect(checkImports(ws()).scanned).toBe(2)
  })

  it('survives a workspace with no package.json at all', () => {
    write('src/x.ts', "import React from 'react'")
    const result = checkImports(ws())
    expect(result.ok).toBe(false)
    expect(result.missing.map((m) => m.pkg)).toEqual(['react'])
  })
})
