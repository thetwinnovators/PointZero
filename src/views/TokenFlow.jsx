// src/views/TokenFlow.jsx
//
// What a prompt costs, and what it costs after you cut it down.
//
// ── What this is, and what it deliberately is not ─────────────────────────────
//
// The design this came from was a cost-guardrail dashboard: budgets, a daemon
// on port 9411, simulated traffic, project caps, a killswitch. None of that is
// here, because none of it is measured — it was a mock with invented numbers,
// and a page that shows a fabricated daily spend beside a real token count
// teaches a reader to trust neither.
//
// What IS honest is the converter: you paste text, it counts, you compress it,
// it counts again. Every number on this page is computed from text the user
// supplied, in the browser, and nothing is stored or sent anywhere.
//
// ── The token count is an estimate and says so ───────────────────────────────
//
// A real count needs the model's tokeniser. This divides characters by a
// constant, which is close enough to decide whether a paste is 2k or 60k and
// not close enough to bill anyone. The page says that where the number is,
// rather than in a footnote — a number presented as exact is acted on as exact.

import { useMemo, useRef, useState } from 'react'
import {
  Calculator, Copy, Check, Scissors, Terminal, FileText, Zap, Trash2, Upload, Download,
  Sparkles, Loader2, TriangleAlert, ArrowRight,
} from 'lucide-react'
import { showToast } from '../notifications/toastStore.js'
import { buildStandaloneHtml } from './tokenFlow/standalone.js'
import { rewritePrompt, charBudget } from './tokenFlow/rewrite.js'
import { OLLAMA_CONFIG } from '../lib/llm/ollamaConfig.js'

/**
 * Per-million-token prices, input side.
 *
 * ── Why these carry a date ───────────────────────────────────────────────────
 *
 * The design this came from priced Claude 3.7 Sonnet and Claude 3 Opus, models
 * that were current when it was written and are not now. Prices move and models
 * are replaced, so the table says when it was last checked and the page prints
 * that beside the estimate. A cost calculator whose rates are silently two
 * years stale is worse than one that admits it might be.
 *
 * `cacheRead` is a tenth of input, which is Anthropic's published ratio for a
 * cache hit.
 */
export const RATES_CHECKED = '2026-06-24'

export const MODELS = [
  { id: 'opus-5',    label: 'Claude Opus 5',    input: 5.00,  output: 25.00 },
  { id: 'sonnet-5',  label: 'Claude Sonnet 5',  input: 3.00,  output: 15.00 },
  { id: 'haiku-4-5', label: 'Claude Haiku 4.5', input: 1.00,  output: 5.00  },
  { id: 'fable-5',   label: 'Claude Fable 5',   input: 10.00, output: 50.00 },
]

export const CACHE_READ_RATIO = 0.1

/**
 * Characters per token.
 *
 * A rough constant for mixed prose and code. Deliberately one number rather
 * than a per-language table: the extra precision would be invented, and the
 * question this page answers — is this paste small, large, or absurd — does not
 * turn on it.
 */
export const CHARS_PER_TOKEN = 3.7

const estimateTokens = (text) =>
  (!text || !text.trim()) ? 0 : Math.max(1, Math.ceil(text.length / CHARS_PER_TOKEN))

/**
 * The model rewrite, which is not one of the four modes.
 *
 * Deliberately outside `MODES`: those answer "what did you paste", they run
 * instantly, and every one of them is in the downloadable copy. This answers a
 * different question, takes seconds, needs Ollama running, and stays in the
 * app — so it is kept out of the list the standalone build reads rather than
 * bolted into it with a flag.
 */
const REWRITE_ID = 'flowai'

/**
 * The two text boxes, which are black rather than the app's input colour.
 *
 * `--color-bg-input` is a translucent white — right for a one-line field sitting
 * on a panel, wrong for a full-height box of monospace, where it reads as pale
 * grey and takes the contrast off the text. Named here so both boxes cannot
 * drift apart, and kept out of the token so the change stays in this page.
 */
const TEXT_FIELD_BG = '#000'

/**
 * The panel's own background, taken from the left rail.
 *
 * The stat rows were on `--color-bg-glass`, a translucent white that lifts them
 * off the panel. Matching the navigation instead sets them back into it, which
 * is the right reading: they are a readout, not a control.
 */
const READOUT_BG = 'var(--color-bg-rail)'

/**
 * The light between the panels, rather than around them.
 *
 * A glow on each panel outlined two boxes; this fills the space they are
 * separated by, which is the thing actually worth drawing — the whole page is
 * one movement from the left box to the right one, and the gap is where that
 * happens. Radial so it works whichever way the panels sit: a beam drawn
 * vertically would be lying the moment they stack.
 *
 * It is painted on its own square element rather than on the column, and that
 * is not incidental. The column is 85px wide and as tall as the panels: an
 * ellipse stretched to fill it, which is a stripe down the page, and a circle
 * wider than 85px was cropped square at the sides, because a background cannot
 * spill out of the box it is painted in. A square element bigger than the
 * column can, and the overflow falls behind the panel edges where it belongs.
 */
const GAP_GLOW = 'radial-gradient(circle at center, rgba(45,212,191,0.085) 0%, '
  + 'rgba(45,212,191,0.028) 42%, transparent 72%)'

/**
 * The small actions in a panel header.
 *
 * They were bare text with a hover colour — indistinguishable from a label
 * until you happened to point at one, which is how "Load a sample" and "Save"
 * went unnoticed. This is the same treatment as "Take it with you" at the top
 * of the page, so every control on the page is recognisable as one by its
 * shape rather than by its behaviour on hover.
 */
// `rest` is forwarded so callers can attach things this component has no
// opinion about — data-fm-landmark, for one, which anchors Flow AI's glow.
function ToolButton({ onClick, disabled, title, children, icon: Icon, danger, ...rest }) {
  return (
    <button
      {...rest}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium
        transition-colors flex-shrink-0 disabled:opacity-30 disabled:cursor-not-allowed
        ${danger ? 'hover:!text-[color:var(--color-danger)]' : ''}`}
      style={{
        background: 'var(--color-bg-glass)',
        border: '1px solid var(--color-border-subtle)',
        color: 'var(--color-text-secondary)',
      }}
    >
      {Icon && <Icon size={12} />}
      {children}
    </button>
  )
}

/**
 * One colour for all four modes.
 *
 * They had four — green, magenta, indigo, amber — one per card, which made the
 * row read as four categories of thing rather than four variants of one. The
 * hue never carried any meaning either: nothing told you amber was the rules
 * file. Teal is what the rest of this page uses, so the icons stop competing
 * with each other and the only coloured thing that means something is the
 * card you have chosen.
 */
const MODE_COLOUR = 'var(--color-success)'

/**
 * The four ways to make a prompt smaller.
 *
 * Each is a text transform that runs here, in the browser, on text the user
 * pasted. None of them calls a model: a compressor that spends tokens to save
 * tokens has to be much better than these to come out ahead, and these are
 * deterministic, instant and free.
 */
export const MODES = [
  {
    id: 'terse',
    // ── Named for what you pasted, not for what the code does ──
    //
    // These were called Terseness, Code prune, Terminal scrub and Rules file.
    // Every one of those names describes the transform, so choosing between
    // them meant knowing what each transform was — and the only place that was
    // written was a `title` attribute, which nobody hovers. The bold word says
    // what kind of text this is for; the line under it says what it removes.
    label: 'A prompt',
    sub: 'Cuts filler, asks for terse replies',
    icon: Zap,
    colour: MODE_COLOUR,
    blurb: 'For instructions you wrote. Strips the pleasantries and the preamble, and tells the model to skip its own.',
    hint: 'Conversational filler removed and a terse-output instruction prepended.',
    run: (raw) => {
      const body = raw
        .replace(/\b(hello|hi) claude[,!.]?/gi, '')
        .replace(/\b(could|can) you please\b/gi, '')
        .replace(/\bi (would like|want) you to\b/gi, '')
        .replace(/\bplease\b/gi, '')
        .replace(/\bthank you so much\b[.!]?/gi, '')
        .replace(/\bmake sure to\b|\bbe careful to\b|\bkeep in mind that\b/gi, 'Constraint:')
        .replace(/\bplease explain (all )?your (thought process|thinking)( and)?\b/gi, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
      return `[TERSE]\n- Code and diffs only\n- No preamble, no closing remarks\n\n${body}`
    },
  },
  {
    id: 'code',
    label: 'Source code',
    sub: 'Drops comments, blank lines, logging',
    icon: Scissors,
    colour: MODE_COLOUR,
    blurb: 'For a file or a snippet. Drops comments, blank lines and debug logging.',
    hint: 'Comments, blank lines and console statements removed.',
    run: (raw) => raw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:])\/\/.*$/gm, '$1')
      .replace(/console\.(log|debug|info|warn)\([^)]*\);?/g, '')
      .replace(/^\s*[\r\n]/gm, '')
      .trim(),
  },
  {
    id: 'cli',
    label: 'Terminal output',
    sub: 'Drops colour codes and git/npm noise',
    icon: Terminal,
    colour: MODE_COLOUR,
    blurb: 'For a pasted shell session. Removes colour codes and the boilerplate git and npm print around the part you care about — errors are kept.',
    hint: 'Escape codes and git/npm boilerplate removed; errors kept.',
    run: (raw) => raw
      // eslint-disable-next-line no-control-regex
      .replace(/\u001B\[[0-9;]*[a-zA-Z]/g, '')
      .replace(/^npm (notice|WARN).*$/gm, '')
      .replace(/^On branch .*$/gm, '')
      .replace(/^Your branch is up to date.*$/gm, '')
      .replace(/^\s*\(use "git .*\)$/gm, '')
      .replace(/^\s*$\n/gm, '')
      .trim(),
  },
  {
    id: 'rules',
    label: 'A rules file',
    sub: 'Flattens to bullets so it caches well',
    icon: FileText,
    colour: MODE_COLOUR,
    blurb: 'For a CLAUDE.md or similar standing instructions. Rewrites them as dense bullets, which is the shape a cached preamble wants.',
    hint: 'Flattened to bullets for a stable, cacheable preamble.',
    run: (raw) => {
      const lines = raw.split('\n').map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.startsWith('# '))
      return `# Project instructions\n${lines.map((l) => (l.startsWith('-') ? l : `- ${l}`)).join('\n')}`
    },
  },
]

const SAMPLE = `Hello Claude! Could you please take a look at our git status and test results below?
I would like you to carefully analyze what happened and fix the failing test in our auth module.

$ git status
On branch main
Your branch is up to date with 'origin/main'.
Changes not staged for commit:
  (use "git add <file>..." to update what will be committed)
  (use "git restore <file>..." to discard changes in working directory)
\tmodified:   src/auth/jwt.ts
\tmodified:   package-lock.json

$ npm test
npm WARN deprecated inflight@1.0.6: This module is not supported
FAIL src/auth/jwt.test.ts
  ● Token Validation › expired token should reject with 401
    Expected: 401
    Received: 500

Please explain all your thinking and provide the fix. Thank you so much!`

/**
 * How much text this will read from disk.
 *
 * Two megabytes is roughly half a million tokens — far past anything worth
 * sending, and already enough to make the count take a visible moment. Beyond
 * it the answer is "too much" whatever the exact number, so reading further
 * buys nothing.
 */
const MAX_FILE_BYTES = 2 * 1024 * 1024

/** Text this page can actually count. Advisory: a file picked past the filter,
 *  or dropped, is still checked for binary content after it is read. */
const ACCEPT = [
  '.md', '.mdx', '.txt', '.rst', '.log', '.csv', '.json', '.yaml', '.yml', '.toml', '.xml',
  '.js', '.jsx', '.ts', '.tsx', '.py', '.rb', '.go', '.rs', '.java', '.kt', '.swift',
  '.c', '.h', '.cpp', '.cs', '.php', '.sh', '.ps1', '.sql', '.html', '.css', '.scss',
].join(',')

const fmtBytes = (n) => (n >= 1024 * 1024
  ? `${(n / 1024 / 1024).toFixed(1)} MB`
  : `${Math.max(1, Math.round(n / 1024))} KB`)

const fmtTokens = (n) => n.toLocaleString()
const fmtCost = (n) => `$${n.toFixed(4)}`

/**
 * One number and its name. The unit lives with the number, never in a key.
 *
 * `hint` is a tooltip and `sub` is a line under the number. A limit somebody
 * needs to know before they act cannot live in a tooltip: it is invisible on a
 * touch screen and invisible to anybody who does not happen to hover.
 */
function Stat({ label, value, colour, hint, sub, subColour, subAlert }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-[0.14em] text-[color:var(--color-text-tertiary)] font-semibold">
        {label}
      </div>
      {/* Mono, like the boxes the numbers are counted from. Six figures of
          currency in a proportional face makes the decimal wander between the
          three columns; here they line up and a changing digit stays put. */}
      <div
        className="text-[19px] font-semibold font-mono tabular-nums mt-1 truncate"
        style={{ color: colour ?? 'var(--color-text-primary)' }}
        title={hint}
      >
        {value}
      </div>
      {sub && (
        <div
          className="text-[10px] font-mono tabular-nums mt-1 flex items-center gap-1"
          style={{ color: subColour ?? 'var(--color-text-tertiary)' }}
        >
          {/* A mark, not just a colour. Amber alone says "this is different"
              and leaves the reader to work out whether that is a warning or a
              second kind of number — and it says nothing at all to anybody who
              cannot separate it from the grey. */}
          {subAlert && <TriangleAlert size={11} className="flex-shrink-0" />}
          <span className="truncate">{sub}</span>
        </div>
      )}
    </div>
  )
}

export default function TokenFlow() {
  const [raw, setRaw] = useState('')
  const [out, setOut] = useState('')
  const [modeId, setModeId] = useState(null)
  // The most expensive model anyone here is likely to send to, which is the one
  // worth being shown by default: an estimate that opens on a cheaper model
  // flatters the paste, and a reader who never touches the row reads a number
  // that is low rather than one that is high.
  const [modelId, setModelId] = useState('opus-5')
  const [copied, setCopied] = useState(false)
  // What the last model rewrite produced, and what the check made of it.
  const [rewrite, setRewrite] = useState(null)
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(null)
  const [dragging, setDragging] = useState(false)
  const fileRef = useRef(null)

  const model = MODELS.find((m) => m.id === modelId) ?? MODELS[1]

  /**
   * A file, read here and never sent.
   *
   * `FileReader` reads from the user's disk into this tab. Nothing is uploaded
   * — which is the whole promise of this page, and is why a file picker is
   * safe to offer at all: the alternative on most tools is a server round trip
   * to count characters.
   */
  function loadFile(file) {
    if (!file) return

    // ── Two refusals, both with the number in them ──
    //
    // A 40MB log is about eleven million tokens. Reading it would lock the tab
    // for seconds to tell somebody what they already know, so the limit is
    // stated rather than enforced silently.
    if (file.size > MAX_FILE_BYTES) {
      showToast({
        severity: 'error',
        title: 'That file is too big to count here',
        body: `${fmtBytes(file.size)} — the limit is ${fmtBytes(MAX_FILE_BYTES)}, which is already `
          + `around ${fmtTokens(Math.round(MAX_FILE_BYTES / CHARS_PER_TOKEN))} tokens.`,
      })
      return
    }

    const reader = new FileReader()
    reader.onerror = () => showToast({
      severity: 'error', title: 'Could not read that file', body: file.name,
    })
    reader.onload = () => {
      const text = String(reader.result ?? '')
      // A PDF or an image read as text is a screen of replacement characters
      // and a token count that means nothing. Better to say so.
      if (text.includes('\u0000') || /�{4,}/.test(text.slice(0, 4000))) {
        showToast({
          severity: 'error',
          title: 'That looks like a binary file',
          body: 'This counts text — a document, a source file, a log. A PDF or an image has to be '
            + 'converted to text first.',
        })
        return
      }
      setRaw(text)
      setOut('')
      setModeId(null)
      setLoaded({ name: file.name, bytes: file.size })
    }
    reader.readAsText(file)
  }

  // Recomputed from the text on every keystroke rather than stored: there is
  // no state here that the textareas do not already hold, and a cached count
  // is a count that can disagree with what is on screen.
  const stats = useMemo(() => {
    const inTok = estimateTokens(raw)
    const outTok = estimateTokens(out)
    const saved = out ? Math.max(0, inTok - outTok) : 0
    return {
      inTok,
      outTok,
      saved,
      savedPct: inTok > 0 && out ? Math.round((saved / inTok) * 100) : 0,
      inCost: (inTok / 1e6) * model.input,
      cachedCost: (inTok / 1e6) * model.input * CACHE_READ_RATIO,
      savedCost: (saved / 1e6) * model.input,
    }
  }, [raw, out, model])

  // How long a paste Flow AI can take, read from the context window the adapter
  // will actually use. Computed at render rather than memoised on mount: the
  // window is a runtime setting, and a ceiling shown from a stale copy of it
  // would be a number the button then disagrees with.
  const aiLimit = Math.round(charBudget(OLLAMA_CONFIG.numCtx))
  const overAiLimit = raw.length > aiLimit

  const mode = MODES.find((m) => m.id === modeId)

  function runMode(m) {
    if (!raw.trim()) {
      showToast({ severity: 'info', title: 'Nothing to compress', body: 'Paste a prompt, some code, or terminal output first.' })
      return
    }
    setModeId(m.id)
    setRewrite(null)
    setOut(m.run(raw))
  }

  /**
   * The model's turn.
   *
   * Everything the four transforms produce can be checked by reading it. This
   * cannot — a rewrite that dropped a requirement still reads like a good
   * prompt — so what comes back is checked for the literals it was supposed to
   * keep, and the answer to that check is shown beside the result rather than
   * used to decide for the reader. The output lands in the same panel as every
   * other mode: nothing is sent anywhere, and nothing replaces what you typed.
   */
  async function runRewrite() {
    if (!raw.trim()) {
      showToast({ severity: 'info', title: 'Nothing to rewrite', body: 'Paste a prompt first.' })
      return
    }
    setBusy(true)
    setRewrite(null)
    setModeId(null)
    try {
      const res = await rewritePrompt(raw)
      if (!res.ok) {
        setRewrite(res)
        showToast({ severity: 'warning', title: 'No rewrite', body: res.reason })
        return
      }
      setOut(res.text)
      setModeId(REWRITE_ID)
      setRewrite(res)
    } finally {
      setBusy(false)
    }
  }

  async function copyOut() {
    if (!out) return
    try {
      await navigator.clipboard.writeText(out)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      showToast({ severity: 'error', title: 'Could not copy', body: 'Your browser blocked clipboard access.' })
    }
  }

  /**
   * The trimmed text, as a file.
   *
   * ── The name carries where it came from ──────────────────────────────────
   *
   * A file called `output.md` in a downloads folder is a file nobody can place
   * a week later. Where a file was opened, the download keeps its name and its
   * extension and marks it: `CLAUDE.md` comes back as `CLAUDE.trimmed.md`, so
   * it sorts beside the original and cannot be mistaken for it.
   *
   * The extension follows the source rather than always being `.md`, because
   * the thing that went in might have been TypeScript or a log, and a `.md`
   * suffix on either is a small lie that breaks an editor's syntax colouring.
   */
  function downloadOut() {
    if (!out) return
    const src = loaded?.name ?? ''
    const dot = src.lastIndexOf('.')
    const name = dot > 0
      ? `${src.slice(0, dot)}.trimmed${src.slice(dot)}`
      : `token-flow-trimmed-${new Date().toISOString().slice(0, 10)}.md`

    const url = URL.createObjectURL(new Blob([out], { type: 'text/plain;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
    // Long enough for the download to have started; revoking at once cancels
    // it in some browsers.
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    showToast({ severity: 'success', title: 'Saved', body: name })
  }

  /**
   * The whole tool, as one file.
   *
   * Built from the app's own tables, so the copy somebody carries to a tablet
   * cannot price a model this page has dropped. It is stamped with today's
   * date, because a file that lives on a device for a year should be able to
   * say how old its prices are.
   */
  function downloadStandalone() {
    const html = buildStandaloneHtml({
      models: MODELS,
      ratesChecked: RATES_CHECKED,
      charsPerToken: CHARS_PER_TOKEN,
      cacheReadRatio: CACHE_READ_RATIO,
      generatedAt: new Date().toISOString().slice(0, 10),
    })
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'token-flow.html'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    showToast({
      severity: 'success',
      title: 'token-flow.html saved',
      body: 'One file — open it on any device. No install, no network.',
    })
  }

  return (
    <div className="page-transition flex flex-col flex-1 min-h-0">
      <div className="px-6 pt-6 pb-4">
        <div className="flex items-start justify-between gap-4">
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
            <Calculator size={20} className="text-[color:var(--color-success)]" />
            Token Flow
          </h1>
          <button
            onClick={downloadStandalone}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-medium transition-colors flex-shrink-0"
            style={{
              background: 'var(--color-bg-glass)',
              border: '1px solid var(--color-border-subtle)',
              color: 'var(--color-text-secondary)',
            }}
            title="Download this tool as a single HTML file — works offline, on any device."
          >
            <Download size={13} />
            Take it with you
          </button>
        </div>
        <p className="text-[13px] text-[color:var(--color-text-tertiary)] mt-1">
          See what a prompt costs before you send, then convert it and see what you saved.
          Everything here runs in this browser — nothing is uploaded, nothing is stored.
        </p>
      </div>

      {/* A container query rather than a viewport one: the panels sit inside a
          left rail and, half the time, a chat panel, so how much room they have
          has little to do with how wide the window is. */}
      <div className="px-6 pb-6 flex-1 min-h-0 @container flex flex-col overflow-y-auto">
        {/* `flex-1` and deliberately no `min-h-0`.
            Growing is what makes the tool fill the window: spare height goes to
            the grid, the row stretches, the panels stretch, and the text boxes
            take up the slack — they are the only flexible thing in a panel.
            Not shrinking is what stops it breaking. A flex item without
            `min-h-0` will not go below its content, and a grid box shorter than
            its rows does not squeeze them — it lets them spill over whatever
            comes next, which put the modes on top of the panel below. So when
            there genuinely is not room, this stays its own size and the area
            above scrolls. The text boxes' floor is what keeps that rare. */}
        <div className="grid gap-4 grid-cols-1 flex-1 isolate @[900px]:[grid-template-columns:minmax(420px,1fr)_auto_minmax(420px,1fr)]">

          {/* ── Input ── */}
          {/* No `min-h-0` on the panel, deliberately. Its automatic minimum is
              its content — the header, the field at its own floor, the buttons
              and the modes — and that floor is what stops it collapsing under
              them when the column is narrow and both panels have to stack. The
              area above scrolls instead, which is the right answer when there
              genuinely is not room. */}
          <div className="glass-panel p-5 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <div className="text-[13px] font-semibold">What you were going to send</div>
              <div className="flex items-center gap-3">
                <input
                  ref={fileRef}
                  type="file"
                  accept={ACCEPT}
                  className="hidden"
                  onChange={(e) => { loadFile(e.target.files?.[0]); e.target.value = '' }}
                />
                <ToolButton
                  onClick={() => fileRef.current?.click()}
                  data-fm-landmark="token-flow-upload"
                  icon={Upload}
                  // The two rules a person can break, in the order they break
                  // them: the wrong kind of file, and too much of it. Both were
                  // only stated in the refusal afterwards.
                  title={`Read a text file from this machine — source, config, Markdown, CSV or a `
                    + `log, up to ${fmtBytes(MAX_FILE_BYTES)}. It is read in the browser and never `
                    + 'uploaded.'}
                >
                  Open a file
                </ToolButton>
                <ToolButton
                  onClick={() => { setRaw(SAMPLE); setOut(''); setModeId(null); setLoaded(null); setRewrite(null) }}
                >
                  Load a sample
                </ToolButton>
                {raw && (
                  <ToolButton
                    onClick={() => { setRaw(''); setOut(''); setModeId(null); setLoaded(null); setRewrite(null) }}
                    icon={Trash2}
                    title="Clear"
                    danger
                  />
                )}
              </div>
            </div>

            {/* ── The field and its readout, in one box ──
                A textarea cannot hold anything, so the count cannot literally
                go inside it. The border comes off the textarea and onto a
                wrapper instead, and both sit within that — which is the thing
                the eye was after: one object with the text at the top and what
                it costs along the bottom, rather than a box and a tray under
                it. `focus-within` carries the focus ring the textarea gave up. */}
            <div
              className="flex-1 min-h-0 flex flex-col rounded-lg overflow-hidden transition-colors focus-within:border-[color:var(--color-accent)]"
              style={{
                // Black rather than the app's input token, which is a
                // translucent white and reads as pale grey against the panel.
                // Overridden here rather than changed at the token, which would
                // repaint every input in FlowAgent to fix two boxes.
                background: TEXT_FIELD_BG,
                border: `1px solid ${dragging ? 'var(--color-accent)' : 'var(--color-border-subtle)'}`,
              }}
            >
              <textarea
                value={raw}
                onChange={(e) => { setRaw(e.target.value); setOut(''); setModeId(null); setLoaded(null); setRewrite(null) }}
                onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDragging(false)
                  loadFile(e.dataTransfer?.files?.[0])
                }}
                // The second line is the part a tooltip could not carry: it is
                // visible on a touch screen, visible to somebody who never
                // hovers, and it is on screen at the moment the box is empty —
                // which is the moment somebody is deciding what to put in it.
                placeholder={'Paste a prompt, a file, a git log, terminal output — or drop a file here.'
                  + `\n\nText files only — source, config, Markdown, CSV, logs. Up to `
                  + `${fmtBytes(MAX_FILE_BYTES)}. A PDF or an image has to be converted to text first.`}
                spellCheck={false}
                // A floor, not a size: tall enough to still be a text box on a
                // short window, low enough that the page fits on one.
                className="w-full flex-1 min-h-20 p-3 text-[12px] font-mono leading-relaxed resize-none outline-none bg-transparent block"
                style={{ color: 'var(--color-text-primary)' }}
              />

              {loaded && (
                <div className="flex items-center gap-2 px-3 pb-2 text-[11px] text-[color:var(--color-text-tertiary)]">
                  <FileText size={11} />
                  <span className="truncate" title={loaded.name}>{loaded.name}</span>
                  <span className="tabular-nums">· {fmtBytes(loaded.bytes)}</span>
                  <span className="ml-auto">read in this browser, not uploaded</span>
                </div>
              )}

              <div
                className="grid grid-cols-3 gap-4 px-3.5 py-3"
                style={{ background: READOUT_BG, borderTop: '1px solid var(--color-border-subtle)' }}
              >
                {/* The rewrite has a ceiling, and it used to announce itself
                    only as a refusal after the button was pressed. Past it the
                    local model is not given the instruction at all, so this is
                    a number somebody needs before they act, not after. */}
                <Stat
                  label="Tokens"
                  value={fmtTokens(stats.inTok)}
                  hint={`${raw.length.toLocaleString()} characters`}
                  sub={`${raw.length.toLocaleString()} / ${aiLimit.toLocaleString()} chars`}
                  subColour={overAiLimit ? 'var(--color-warning)' : undefined}
                  subAlert={overAiLimit}
                />
                <Stat label="If sent new" value={fmtCost(stats.inCost)} colour="var(--color-warning)" />
                <Stat
                  label="If cache hits"
                  value={fmtCost(stats.cachedCost)}
                  colour="var(--color-success)"
                  hint="A cache read is a tenth of the input price."
                />
              </div>
            </div>

            <div>
              {/* ── The primary option, above the four ──
                  It is not one of them and never joins the grid: those answer
                  "what did you paste", run instantly, and all four ship in the
                  download. This reads the prompt rather than its shape, needs
                  Ollama, and stays in the app. Violet rather than any of the
                  four colours, and filled rather than outlined, so it reads as
                  the recommended route rather than a fifth of a set. */}
              <button
                onClick={runRewrite}
                // Over the ceiling the call cannot work — the instruction is
                // evicted from the context window before the model sees it — so
                // the button says so instead of accepting a press and refusing.
                disabled={busy || !OLLAMA_CONFIG.enabled || overAiLimit}
                title={!OLLAMA_CONFIG.enabled
                  ? 'Ollama is switched off — turn it on in the gear menu'
                  : overAiLimit
                    ? `Too long for the local model: ${raw.length.toLocaleString()} characters, `
                      + `and it has room for about ${aiLimit.toLocaleString()}`
                    : 'Flow AI rewrites the prompt on this machine, keeping what it asks for'}
                className="flex w-full items-start gap-2 px-4 py-3 rounded-lg text-left transition-transform hover:-translate-y-[1px] active:translate-y-0 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0"
                style={{
                  // "Reevaluate with Flow.AI" from Venture Flow's feasibility
                  // table: the teal-to-indigo Flow.AI gradient at a tenth of the
                  // strength, a teal keyline, and teal type.
                  //
                  // This is the pairing the brightness problem was asking for.
                  // The solid fill reads as an alert at any size much past a
                  // small button, because a saturated block is the loudest thing
                  // on a page of dark panels. At 18% it is a tint the panel
                  // carries, so the button can take the full width — which is
                  // what it wanted all along — without shouting over the two
                  // text boxes that are the reason anyone is here.
                  // Red once the paste is past the ceiling. Teal is this
                  // product's "this is fine" and the button is not fine — it
                  // cannot run at all — so keeping the recommending colour on
                  // a control that refuses to work reads as a button somebody
                  // should keep pressing.
                  background: overAiLimit
                    ? 'var(--color-danger-bg)'
                    : OLLAMA_CONFIG.enabled
                      ? 'linear-gradient(135deg, rgba(20,184,166,0.18) 0%, rgba(99,102,241,0.18) 100%)'
                      : 'var(--color-bg-glass)',
                  border: `1px solid ${overAiLimit
                    ? 'var(--color-danger-border)'
                    : modeId === REWRITE_ID ? 'rgba(45,212,191,0.65)' : 'rgba(45,212,191,0.3)'}`,
                  // Neutral, not teal. A shadow tinted the same hue as the thing
                  // casting it reads as light coming off the surface rather than
                  // the surface sitting above the panel — which is why the
                  // borrowed one glowed. Black at two offsets is a drop shadow.
                  boxShadow: '0 1px 2px rgba(0,0,0,0.30), 0 3px 8px rgba(0,0,0,0.32)',
                  color: overAiLimit
                    ? 'var(--color-danger)'
                    : OLLAMA_CONFIG.enabled
                      ? 'rgba(94,234,212,0.9)' : 'var(--color-text-tertiary)',
                }}
              >
                {/* Sparkles is the mark for "a model will do something here".
                    On a button that cannot run it promises the opposite of
                    what the label says, so past the ceiling it becomes the
                    same triangle the count carries. */}
                {busy
                  ? <Loader2 size={13} className="animate-spin flex-shrink-0 mt-0.5" />
                  : overAiLimit
                    ? <TriangleAlert size={13} className="flex-shrink-0 mt-0.5" />
                    : <Sparkles size={13} className="flex-shrink-0 mt-0.5" />}
                <span className="min-w-0">
                  <span className="block text-[12.5px] font-semibold">
                    {busy
                      ? 'Flow AI is rewriting it…'
                      : overAiLimit ? 'Too long for Flow AI' : 'Let Flow AI rewrite it'}
                  </span>
                  {/* Back inside the button, where it started. What made the
                      first version too heavy was the width, not the words: it
                      stretched the fill across the whole panel. Capped, it is a
                      button carrying its own caption. */}
                  {/* Neutral rather than teal: two lines of saturated colour is
                      harder to read than one, and the title already carries the
                      hue that says which button this is. */}
                  <span
                    className="block text-[10.5px] leading-snug mt-0.5"
                    style={{ color: 'var(--color-text-tertiary)' }}
                  >
                    {!OLLAMA_CONFIG.enabled
                      ? 'Needs Ollama, which is switched off. Turn it on in the gear menu.'
                      : overAiLimit
                        ? `${raw.length.toLocaleString()} characters, and the local model has room `
                          + `for about ${aiLimit.toLocaleString()}. Run one of the four modes below `
                          + 'first, then rewrite what those leave you.'
                        // The ceiling is part of what the button offers, so it
                        // is stated here and not only once somebody has gone
                        // past it.
                        : 'Keeps what you asked for, drops what you did not need to say. Runs on this '
                          + 'machine, and it is the only one that can change your meaning. '
                          + `Takes up to ${aiLimit.toLocaleString()} characters.`}
                  </span>
                </span>
              </button>

              {rewrite && !rewrite.ok && (
                <p className="mt-2 text-[11px] text-amber-400/90">{rewrite.reason}</p>
              )}

              <div className="text-[11px] text-[color:var(--color-text-tertiary)] mt-4 mb-2">
                Or do it yourself — what did you paste?
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {MODES.map((m) => {
                  const Icon = m.icon
                  const active = modeId === m.id
                  return (
                    <button
                      key={m.id}
                      onClick={() => runMode(m)}
                      title={m.blurb}
                      className="p-3 rounded-lg text-left flex flex-col gap-1.5 transition-colors"
                      style={{
                        background: active ? 'var(--color-bg-glass-strong)' : 'var(--color-bg-glass)',
                        border: `1px solid ${active ? m.colour : 'var(--color-border-subtle)'}`,
                      }}
                    >
                      <span
                        className="flex items-center gap-1.5 text-[12px] font-semibold"
                        style={{ color: active ? m.colour : 'var(--color-text-primary)' }}
                      >
                        <Icon size={13} style={{ color: m.colour }} />
                        {m.label}
                      </span>
                      <span className="text-[10.5px] leading-snug text-[color:var(--color-text-tertiary)]">
                        {m.sub}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          {/* ── Which way the text goes ──
              Points right beside the panels and down when they stack, which is
              the only orientation that is ever true. It lights up once there is
              something in the output, so it reads as a state and not a label. */}
          <div
            className="relative flex items-center justify-center min-h-12 @[900px]:w-10 @[900px]:min-h-0"
            aria-hidden="true"
          >
            <span
              className="pointer-events-none absolute left-1/2 top-1/2 -z-10 -translate-x-1/2 -translate-y-1/2 w-[680px] h-[680px] rounded-full"
              style={{ background: GAP_GLOW }}
            />
            <span
              className="relative flex items-center justify-center w-8 h-8 rounded-full transition-colors"
              style={{
                background: 'var(--color-bg-glass)',
                border: `1px solid ${out ? 'var(--color-success)' : 'var(--color-border-subtle)'}`,
              }}
            >
              <ArrowRight
                size={15}
                // Tailwind 4 sets the standalone `rotate` property, which
                // `transition-transform` does not cover.
                className="rotate-90 @[900px]:rotate-0 transition-colors"
                style={{ color: out ? 'var(--color-success)' : 'var(--color-text-tertiary)' }}
              />
            </span>
          </div>

          {/* ── Output ──
              Dimmed until there is something in it. Everything here — the
              counts, the saving, the two buttons — is about a conversion that
              has not happened yet, and at full strength a panel of zeroes reads
              as a result rather than as a waiting room. */}
          <div
            className="glass-panel p-5 flex flex-col gap-2 transition-opacity duration-200"
            style={{
              opacity: out ? 1 : 0.5,
              // Flat and empty while it waits: no lift, no fill, just the
              // keyline. A panel that is dimmed but still raised and still
              // filled reads as broken rather than as not started.
              boxShadow: out ? undefined : 'none',
              background: out ? undefined : 'transparent',
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="text-[13px] font-semibold flex items-center gap-2">
                What you could send instead
                {out && stats.savedPct > 0 && (
                  <span
                    className="text-[10px] font-bold px-2 py-0.5 rounded-full tabular-nums"
                    style={{
                      background: 'rgba(45,212,191,0.12)',
                      color: 'var(--color-success)',
                      border: '1px solid rgba(45,212,191,0.25)',
                    }}
                  >
                    −{stats.savedPct}%
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <ToolButton
                  onClick={copyOut}
                  disabled={!out}
                  icon={copied ? Check : Copy}
                >
                  {copied ? 'Copied' : 'Copy'}
                </ToolButton>
                <ToolButton
                  onClick={downloadOut}
                  disabled={!out}
                  icon={Download}
                  title="Save the trimmed text as a file"
                >
                  Save
                </ToolButton>
              </div>
            </div>

            {/* Same shape as the input: one box, text above, counts along the
                bottom. `flex-1` moves to the wrapper so the box fills the panel
                and the textarea grows inside it. */}
            <div
              className="flex-1 min-h-0 flex flex-col rounded-lg overflow-hidden"
              style={{ background: TEXT_FIELD_BG, border: '1px solid var(--color-border-subtle)' }}
            >
              <textarea
                value={out}
                readOnly
                placeholder="Pick one of the four modes on the left and the compressed version lands here."
                spellCheck={false}
                className="w-full flex-1 min-h-20 p-3 text-[12px] font-mono leading-relaxed resize-none outline-none bg-transparent block"
                style={{ color: out ? 'var(--color-success)' : 'var(--color-text-tertiary)' }}
              />

              <div
                className="grid grid-cols-3 gap-4 px-3.5 py-3"
                style={{ background: READOUT_BG, borderTop: '1px solid var(--color-border-subtle)' }}
              >
                <Stat label="Tokens now" value={fmtTokens(stats.outTok)} colour={out ? 'var(--color-success)' : undefined} />
                <Stat label="Tokens saved" value={fmtTokens(stats.saved)} />
                <Stat label="Saved per send" value={fmtCost(stats.savedCost)} colour="var(--color-success)" />
              </div>
            </div>

            {/* What the check made of the rewrite. Shown, not acted on: a
                dropped number is fatal to one prompt and irrelevant to the
                next, and only the person who wrote it knows which. */}
            {rewrite && rewrite.ok && (rewrite.missing.length > 0 || rewrite.grew) && (
              <div
                className="rounded-lg p-3 text-[11.5px] leading-relaxed flex gap-2.5"
                style={{
                  background: 'rgba(251,191,36,0.07)',
                  border: '1px solid rgba(251,191,36,0.28)',
                  color: 'var(--color-text-secondary)',
                }}
              >
                <TriangleAlert size={14} className="flex-shrink-0 mt-0.5" style={{ color: '#fbbf24' }} />
                <div className="min-w-0">
                  {rewrite.grew && (
                    <div className="mb-1.5">
                      This came back <strong>longer than what you pasted</strong>. Send the original.
                    </div>
                  )}
                  {rewrite.missing.length > 0 && (
                    <>
                      <div>
                        {rewrite.missing.length} thing{rewrite.missing.length === 1 ? '' : 's'} in your
                        prompt {rewrite.missing.length === 1 ? 'is' : 'are'} not in the rewrite:
                      </div>
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {rewrite.missing.slice(0, 14).map((lit) => (
                          <code
                            key={lit}
                            className="px-1.5 py-0.5 rounded text-[10.5px] font-mono"
                            style={{ background: 'var(--color-bg-input)', color: 'var(--color-text-primary)' }}
                          >
                            {lit}
                          </code>
                        ))}
                        {rewrite.missing.length > 14 && (
                          <span className="text-[10.5px] self-center">
                            and {rewrite.missing.length - 14} more
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            <div
              className="rounded-lg p-3 text-[11.5px] leading-relaxed"
              style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-tertiary)' }}
            >
              {modeId === REWRITE_ID
                ? 'Flow AI rewrote this on your machine. It is the only mode here that understands '
                  + 'your prompt — which is also why it is the only one that can change what you '
                  + 'asked for. Read it against the original before you send it.'
                : mode
                  ? mode.hint
                  : 'Each mode is a plain text transform. Read what it produced before you send it — none of them understands your prompt, they only recognise its shape.'}
            </div>
          </div>
        </div>

        {/* ── The model and what it costs ── */}
        <div className="glass-panel p-5 mt-4">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <div className="text-[13px] font-semibold">Priced against</div>
              <div className="text-[11.5px] text-[color:var(--color-text-tertiary)] mt-0.5">
                Input tokens only. Output is priced separately and cannot be known before the model replies.
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {MODELS.map((m) => (
                <button
                  key={m.id}
                  onClick={() => setModelId(m.id)}
                  className="px-3 py-1.5 rounded-lg text-[11.5px] font-medium transition-colors"
                  style={{
                    background: modelId === m.id ? 'var(--color-bg-glass-strong)' : 'transparent',
                    // Teal, which is now the one accent on this page. Magenta
                    // here was the last thing pulling in a second direction.
                    border: `1px solid ${modelId === m.id ? 'var(--color-success)' : 'var(--color-border-subtle)'}`,
                    color: modelId === m.id ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
                  }}
                >
                  {m.label}
                  <span className="text-[color:var(--color-text-tertiary)] ml-1.5 tabular-nums">
                    ${m.input.toFixed(2)}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* ── Said where the numbers are, not in a footnote ──
              A token count presented without its error bar gets acted on as
              exact, and this one is characters divided by a constant. */}
          <div
            className="mt-4 pt-4 text-[11.5px] leading-relaxed text-[color:var(--color-text-tertiary)]"
            style={{ borderTop: '1px solid var(--color-border-subtle)' }}
          >
            Token counts are an estimate — roughly {CHARS_PER_TOKEN} characters each, which is close
            enough to tell a small paste from an expensive one and not close enough to bill anyone.
            The real count comes from the model&apos;s own tokeniser. Prices are per million input
            tokens and were last checked on {RATES_CHECKED}; they move, so confirm them before you
            plan around a number here.
          </div>
        </div>
      </div>
    </div>
  )
}
