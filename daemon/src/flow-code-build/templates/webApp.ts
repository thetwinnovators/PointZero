/**
 * A scaffold that is written, not generated.
 *
 * ── Why this exists ──────────────────────────────────────────────────────
 *
 * The scaffold layer asked a 7B model for a package.json, a bundler config,
 * an index.html and an entry module in one pass. Every one of those is a file
 * where a single wrong character stops the project starting, and none of them
 * is interesting: there is one right answer for a Vite React project and it
 * does not vary by what the app does.
 *
 * So the model was being asked to reproduce boilerplate from memory, under a
 * turn budget, and the failures were always the same shape — a dependency with
 * no version, a config importing a plugin that was never declared, an entry
 * module pointing at a file it had not written yet. The scaffold would fail in
 * ways that only surfaced three layers later as "cannot find module", by which
 * point the model was debugging its own typo with no memory of making it.
 *
 * These files are constants. They are checked in, they are written verbatim,
 * and they are validated before anything else runs. What the model is asked
 * for is the application — which is the part that varies and the part it is
 * good at.
 *
 * ── Pinned, and pinned deliberately ──────────────────────────────────────
 *
 * Exact versions, not ranges. A range makes this template a different template
 * on a different day, which is the one property a deterministic scaffold must
 * not have: the whole point is that when a build fails, the scaffold is not a
 * suspect.
 */

export interface TemplateFile {
  path: string
  contents: string
}

export interface Template {
  id: string
  description: string
  files: TemplateFile[]
  /** Scripts the template declares, for the policy and the checks. */
  scripts: Record<string, string>
  /** Where the model is expected to work. */
  appEntry: string
}

const PACKAGE_JSON = {
  name: 'flowagent-app',
  private: true,
  version: '0.0.0',
  type: 'module',
  scripts: {
    dev: 'vite',
    build: 'vite build',
    preview: 'vite preview',
    typecheck: 'tsc --noEmit',
  },
  dependencies: {
    react: '18.3.1',
    'react-dom': '18.3.1',
  },
  devDependencies: {
    '@types/react': '18.3.12',
    '@types/react-dom': '18.3.1',
    '@vitejs/plugin-react': '4.3.4',
    typescript: '5.6.3',
    vite: '5.4.11',
  },
}

const VITE_CONFIG = `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: { port: 5190, strictPort: false },
  build: { outDir: 'dist', sourcemap: true },
})
`

const TSCONFIG = {
  compilerOptions: {
    target: 'ES2020',
    useDefineForClassFields: true,
    lib: ['ES2020', 'DOM', 'DOM.Iterable'],
    module: 'ESNext',
    skipLibCheck: true,
    moduleResolution: 'bundler',
    allowImportingTsExtensions: true,
    resolveJsonModule: true,
    isolatedModules: true,
    noEmit: true,
    jsx: 'react-jsx',
    strict: true,
    noUnusedLocals: false,
    noUnusedParameters: false,
    noFallthroughCasesInSwitch: true,
  },
  include: ['src'],
}

const INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>App</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`

const MAIN_TSX = `import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles/global.css'

const root = document.getElementById('root')
if (!root) throw new Error('index.html has no #root element')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
`

/**
 * A placeholder that renders.
 *
 * It exists so the scaffold is startable the moment it is written — the
 * preview check has something to prove *before* the model has done anything,
 * which is what makes a later failure attributable to the model's work rather
 * than to the scaffold.
 */
const APP_TSX = `export default function App() {
  return (
    <main>
      <h1>Not built yet</h1>
      <p>This is the verified scaffold. The application replaces it.</p>
    </main>
  )
}
`

const GLOBAL_CSS = `:root {
  color-scheme: light dark;
  --bg: #0f1115;
  --fg: #e6e8ec;
  --muted: #9aa3b2;
  --accent: #6aa9ff;
  --surface: #171a21;
  --border: #272b35;
  --radius: 10px;
  --space: 16px;
}

@media (prefers-color-scheme: light) {
  :root {
    --bg: #ffffff;
    --fg: #14171f;
    --muted: #5b6474;
    --surface: #f5f6f8;
    --border: #e2e5ea;
  }
}

* { box-sizing: border-box; }

html, body, #root { height: 100%; }

body {
  margin: 0;
  background: var(--bg);
  color: var(--fg);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  line-height: 1.5;
}

main { padding: var(--space); }
`

const GITIGNORE = `node_modules
dist
.flow
*.local
`

export const WEB_APP_TEMPLATE: Template = {
  id: 'vite-react-ts',
  description: 'Vite + React 18 + TypeScript, pinned, with a placeholder app that renders.',
  appEntry: 'src/App.tsx',
  scripts: PACKAGE_JSON.scripts,
  files: [
    { path: 'package.json', contents: `${JSON.stringify(PACKAGE_JSON, null, 2)}\n` },
    { path: 'vite.config.ts', contents: VITE_CONFIG },
    { path: 'tsconfig.json', contents: `${JSON.stringify(TSCONFIG, null, 2)}\n` },
    { path: 'index.html', contents: INDEX_HTML },
    { path: 'src/main.tsx', contents: MAIN_TSX },
    { path: 'src/App.tsx', contents: APP_TSX },
    { path: 'src/styles/global.css', contents: GLOBAL_CSS },
    { path: '.gitignore', contents: GITIGNORE },
  ],
}

export const TEMPLATES: Record<string, Template> = {
  [WEB_APP_TEMPLATE.id]: WEB_APP_TEMPLATE,
}

/**
 * Is the template itself sound?
 *
 * Checked rather than trusted, because a constant is only deterministic until
 * somebody edits it. This runs before the template is written and before a
 * model touches anything, so a mistake here is caught at its source rather
 * than as a build failure forty minutes downstream.
 */
export function validateTemplate(template: Template): { ok: boolean; problems: string[] } {
  const problems: string[] = []
  const paths = new Set(template.files.map((f) => f.path))

  if (!paths.has('package.json')) problems.push('the template has no package.json')

  const manifestFile = template.files.find((f) => f.path === 'package.json')
  if (manifestFile) {
    try {
      const manifest = JSON.parse(manifestFile.contents)
      if (!manifest.scripts?.dev) problems.push('the template declares no dev script')
      if (!manifest.scripts?.build) problems.push('the template declares no build script')

      // Every version pinned: a range makes this a different template tomorrow.
      for (const field of ['dependencies', 'devDependencies']) {
        for (const [name, version] of Object.entries(manifest[field] ?? {})) {
          if (typeof version !== 'string') {
            problems.push(`${field}.${name} is not a version string`)
          } else if (/[\^~*]|\bx\b|\s-\s/.test(version)) {
            problems.push(`${field}.${name} is "${version}", which is a range rather than a pin`)
          }
        }
      }
    } catch (e) {
      problems.push(`the template's package.json is not valid JSON: ${(e as Error).message}`)
    }
  }

  /*
   * Every import of a template file resolves to a template file or a declared
   * dependency. This is the class of fault that used to surface three layers
   * later as "cannot find module", with nothing pointing back here.
   */
  const manifest = manifestFile ? JSON.parse(manifestFile.contents) : {}
  const declared = new Set([
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.devDependencies ?? {}),
  ])

  for (const file of template.files) {
    if (!/\.(ts|tsx|js|jsx)$/.test(file.path)) continue
    for (const match of file.contents.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
      const spec = match[1]!
      if (spec.startsWith('.')) {
        // Relative: the file has to be in the template, with or without the
        // extension the importer left off.
        const base = spec.replace(/^\.\//, 'src/').replace(/^\.\.\//, '')
        const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.css`, `${base}/index.ts`]
        if (!candidates.some((c) => paths.has(c))) {
          problems.push(`${file.path} imports '${spec}', which the template does not contain`)
        }
        continue
      }
      const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]!
      if (!declared.has(pkg)) {
        problems.push(`${file.path} imports '${pkg}', which the template does not declare`)
      }
    }
  }

  // The entry html must point at a file that exists.
  const html = template.files.find((f) => f.path === 'index.html')
  if (html) {
    const src = /src="\/([^"]+)"/.exec(html.contents)?.[1]
    if (!src) problems.push('index.html loads no module')
    else if (!paths.has(src)) problems.push(`index.html loads '${src}', which the template does not contain`)
  }

  return { ok: problems.length === 0, problems }
}

/**
 * The template's own custom properties, as a token sheet.
 *
 * For a run that skipped Design and therefore has no compiled tokens. These
 * are real values the scaffold already uses, not a placeholder — so the
 * anti-slop linter has something true to check the source against, and the
 * model has a palette to build with rather than inventing one per file.
 */
export function templateTokens(): string {
  const css = WEB_APP_TEMPLATE.files.find((f) => f.path === 'src/styles/global.css')
  return css?.contents ?? ''
}
