/**
 * Flow Code › Build (spec §9).
 *
 * Three views: the projects list, the intake form, and the run workspace.
 * Routed by local state rather than the router, because a build is a workspace
 * you are inside rather than a page you navigate to, and a browser back button
 * that dropped you out of a running build mid-approval would be wrong.
 *
 * The model-capability warning (§3) is shown on intake and again in the run
 * header. It is the one thing this interface must not let a user miss: a
 * critic without vision produces a build whose design was never looked at, and
 * every other number in the report will still say it passed.
 */

import { useState, useEffect, useCallback } from 'react'
import { useRef } from 'react'
import { Plus, Cpu, AlertTriangle, Hammer, Upload, X, FileCode2, ArrowLeft, ChevronRight, Trash2 } from 'lucide-react'
import { buildApi } from './api.js'
import { Panel, Button, StatusChip, Busy, Problem, SectionLabel, when } from './components/shared.jsx'
import RunView from './components/RunView.jsx'

/**
 * A concept, as a directory name the daemon will accept.
 *
 * ── The order of the last two steps is the whole function ───────────────
 *
 * Trimming the hyphens used to happen before the truncation, so whenever the
 * 48-character cut landed on a word boundary the slug came back ending in a
 * hyphen — and the daemon requires a slug to end in a letter or a digit,
 * quite rightly, because it names a folder.
 *
 * "I want to update my PDA workshop companion tool by changing the fonts to
 * Roboto" is exactly that case: character 48 is the hyphen after "tool". The
 * build could not be started, and the message blamed a slug the person had
 * never seen, let alone typed.
 *
 * So the trim goes last. Nothing else can put a hyphen back afterwards.
 */
function slugify(text) {
  const slug = String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .slice(0, 48)
    .replace(/^-+|-+$/g, '')

  // The daemon's pattern needs a first and a last character, so one letter is
  // not a valid slug however reasonable it looks.
  return slug.length >= 2 ? slug : 'build'
}

/** §3's warning, in the place it can still change a decision. */
function CapabilityNotice({ models }) {
  if (!models?.warning) return null
  return (
    <div
      className="rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-4 py-3"
      role="alert"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle size={14} className="text-[var(--color-danger)] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm text-[var(--color-text-primary)] leading-relaxed">{models.warning}</p>
          <ul className="mt-2 space-y-0.5">
            {models.roles.map((r) => (
              <li key={r.role} className="text-xs text-[var(--color-text-tertiary)] font-mono">
                {r.role}: {r.model}
                {r.capabilities.source === 'reported'
                  ? ` — tools ${r.capabilities.tools ? 'yes' : 'no'}, vision ${r.capabilities.vision ? 'yes' : 'no'}`
                  : ' — capabilities unknown'}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}

const PHASE_LABEL = {
  gate0: 'Gate 0', research: 'Research', architecture: 'Architecture', design: 'Design',
  implementation: 'Implementation', critique: 'Critique', hardening: 'Hardening', done: 'Done',
}

/** How far along a run is, from its own nodes rather than from its phase name. */
function progressOf(run, nodesByRun) {
  const nodes = nodesByRun?.[run.id]
  if (!nodes) return null
  const done = nodes.filter((n) => n.status === 'done').length
  return { done, total: nodes.length }
}

/**
 * Centred, and the same height as the cards beside it.
 *
 * `h-full` on the item and the button is what makes that true: the grid
 * stretches the row to its tallest card, and without it this one sat at its
 * own content height and left a hole in the row.
 */
function NewBuildCard({ onNew }) {
  return (
    <li className="h-full">
      <button
        type="button"
        onClick={onNew}
        className="flex h-full w-full flex-col items-center justify-center gap-3 rounded-lg border
          border-dashed p-4 text-center transition-colors border-[var(--color-border-default)]
          hover:border-[var(--color-border-strong)]"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg
          border border-[var(--color-accent-border)] bg-[var(--color-accent-bg)]">
          <Plus size={18} className="text-[var(--color-accent-text)]" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block text-lg font-semibold leading-tight tracking-tight
            text-[var(--color-text-primary)]">New build</span>
          <span className="mt-1.5 block text-xs font-light leading-relaxed
            text-[var(--color-text-quaternary)]">
            A concept, some HTML, or a design reference
          </span>
        </span>
      </button>
    </li>
  )
}

/**
 * The bar beside the title, coloured by what the run is doing.
 *
 * It carries the status twice over — the chip says it in words, this says it
 * in a colour you read without reading. Scanning a dozen builds for the one
 * that stopped should not require reading a dozen labels.
 */
const STATUS_BAR = {
  running: 'bg-[var(--color-accent-text)]',
  awaiting_user: 'bg-[var(--color-info)]',
  blocked: 'bg-[var(--color-danger)]',
  done: 'bg-[var(--color-success)]',
  cancelled: 'bg-[var(--color-border-strong)]',
  pending: 'bg-[var(--color-border-strong)]',
  invalidated: 'bg-[var(--color-border-strong)]',
}

/**
 * ── Why this card is laid out the way it is ──────────────────────────────
 *
 * The previous one put an icon, a title, a status chip, a description and a
 * metadata line into a single left-aligned block, and the cards came out
 * different heights because the metadata wrapped to two lines when a stack was
 * recorded and one when it was not. A grid of cards that do not line up reads
 * as broken before anybody works out why.
 *
 * So: one region per job, each with a fixed call on its height.
 *
 *  · The status sits top-right on its own row, where the eye goes first and
 *    where it cannot push the title around.
 *  · The title gets a coloured bar, which is the thing you actually scan for.
 *  · The description is clamped to two lines *and* given the height of two,
 *    so a one-line concept and a three-line one occupy the same space.
 *  · A divider separates what this is from where it has got to.
 *  · The footer is pushed to the bottom with `mt-auto`, so every card's
 *    footer sits on the same line whatever is above it.
 */
function BuildCard({ run, project, onOpen, onDelete }) {
  const phase = run.currentPhase ?? 'gate0'
  const bar = STATUS_BAR[run.status] ?? STATUS_BAR.pending
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  /*
   * ── Why the card is not a button ──────────────────────────────────────
   *
   * It was, and that forced every other control to be an overlay on top of
   * it — a button inside a button is invalid HTML, so there was nowhere else
   * to put them. The delete control landed at top-right, which is exactly
   * where the status chip sits, and on hover the bin covered the word
   * "Blocked".
   *
   * Moving it somewhere else would have been choosing a different collision:
   * the eyebrow occupies the top-left, the timestamp and the Open affordance
   * occupy the footer. The card has no empty corner because it is a
   * well-filled card.
   *
   * So the card is a div, and the open target is a transparent button
   * stretched across it underneath the content. The content ignores pointer
   * events and the controls inside it take them back, which leaves the whole
   * card clickable *and* lets the chip and the bin sit next to each other in
   * ordinary flow, where neither can land on the other.
   */
  const [problem, setProblem] = useState(null)

  const remove = async () => {
    setBusy(true)
    setProblem(null)
    try {
      const result = await onDelete(project?.id ?? run.projectId)
      /*
       * ── The dialog promises the folder goes, so it has to say when it did not ──
       *
       * On Windows a process still holding the directory open makes the
       * removal fail, and the records are already gone by then. Silence would
       * leave a folder nobody can reach from here and a promise quietly
       * broken — the card simply vanishes and the disk still has the code.
       */
      if (result && result.workspaceRemoved === false) {
        setProblem(
          `The build was removed, but its folder could not be deleted${
            result.workspaceError ? `: ${result.workspaceError}` : ''
          }. Something may still be using it.`,
        )
        return
      }
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e))
      return
    } finally {
      setBusy(false)
    }
    setConfirming(false)
  }

  return (
    <li className="group relative h-full">
      {confirming && (
        <div className="absolute inset-0 z-20 flex flex-col justify-center gap-3 rounded-lg
          border border-[var(--color-danger-border)] bg-[var(--color-bg-deep)] p-4">
          <p className="text-sm font-semibold text-[var(--color-text-primary)]">
            Delete “{project?.name ?? 'this build'}”?
          </p>
          {/*
            Says what goes, because the workspace is the part people do not
            expect — the records disappearing is obvious, the generated code
            disappearing with them is not.
          */}
          <p className="text-xs leading-relaxed text-[var(--color-text-tertiary)]">
            This removes the build, everything it recorded, and the workspace folder with the
            generated code in it. There is no undo.
          </p>
          {problem && (
            <p className="text-xs leading-relaxed text-[var(--color-danger)]">{problem}</p>
          )}
          <div className="flex gap-2">
            <Button variant="danger" size="sm" onClick={remove} disabled={busy}>
              {busy ? 'Deleting…' : 'Delete'}
            </Button>
            <Button size="sm" onClick={() => setConfirming(false)} disabled={busy}>Cancel</Button>
          </div>
        </div>
      )}

      <div
        className="relative flex h-full w-full flex-col rounded-lg border border-[var(--color-border-subtle)]
          bg-[var(--color-bg-glass)] p-4 text-left transition-colors
          group-hover:border-[var(--color-border-strong)]"
      >
        {/*
          The open target: the whole card, underneath everything, so the card
          reads as one large button while the controls above it stay real.
        */}
        <button
          type="button"
          onClick={() => onOpen(run.id)}
          className="absolute inset-0 z-0 rounded-lg"
        >
          <span className="sr-only">Open {project?.name ?? 'this build'}</span>
        </button>

        {/*
          Above the target but transparent to the mouse, so a click anywhere
          that is not a control still opens the card.
        */}
        <div className="pointer-events-none relative z-10 flex h-full flex-col">
        {/*
          ── Four roles, four treatments ───────────────────────────────────

          The previous version set the eyebrow, the title, the description and
          the footer at nearly the same weight, with the title one step above
          the body — 14px against 12px — which is not a step anyone sees. Four
          things competing at the same volume read as a paragraph, not a card.

          The ladder is built from weight, colour, case and tracking rather
          than from size, because sizes make cards taller and there is one
          piece of information here that deserves to be big.

           1. Eyebrow — which phase. Uppercase, tracked, quietest colour:
              unmistakably metadata, and it carries something that actually
              varies. It used to read "Build" on every card, beside a status
              pill, saying nothing twice.
           2. Title — 16px, semibold, tight. The one thing you are scanning
              for, and now the only thing at that size.
           3. Description — 12px, relaxed, tertiary. Pushed back a step so it
              supports the title instead of competing with it.
           4. Action — the only accent-coloured text on the card, which is how
              you know it is the thing to press.
        */}
        <span className="mb-2.5 flex items-center justify-between gap-2">
          <span className="min-w-0 flex-1 truncate text-xs font-medium uppercase tracking-wider
            text-[var(--color-text-quaternary)]">
            {PHASE_LABEL[phase] ?? phase}
          </span>
          <StatusChip status={run.status} />
          {/*
            Beside the chip, not on top of it. Hidden until the card is hovered
            or something inside it has focus — `focus-within` is what keeps it
            reachable by keyboard, since opacity alone would hide a tab stop
            that is genuinely there.
          */}
          <button
            type="button"
            onClick={() => setConfirming(true)}
            aria-label={`Delete ${project?.name ?? 'this build'}`}
            className="pointer-events-auto -mr-1 shrink-0 rounded p-1 text-[var(--color-text-quaternary)]
              opacity-0 transition-opacity transition-colors hover:bg-[var(--color-danger-bg)]
              hover:text-[var(--color-danger)] focus-visible:opacity-100
              group-hover:opacity-100 group-focus-within:opacity-100"
          >
            <Trash2 size={13} aria-hidden="true" />
          </button>
        </span>

        {/* The bar is the scannable part; the title is the readable one. */}
        <span className="flex items-start gap-2.5">
          <span className={`mt-1 w-0.5 shrink-0 self-stretch rounded-full ${bar}`} aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-lg font-semibold leading-tight tracking-tight
            text-[var(--color-text-primary)]">
            {project?.name ?? 'Build'}
          </span>
        </span>

        {/*
          Clamped to two lines and sized for two, so the cards line up.

          Quaternary and light: against an 18px semibold title this has to
          recede, and the gap between them is what makes the title read as the
          heading rather than as the first line of the paragraph.
        */}
        {/*
          ── `block` and `line-clamp-2` both set display, and block was winning ──

          So the clamp never worked. Every card looked right anyway, because a
          concept is usually a sentence or two and two lines is what it wanted
          regardless — until somebody pasted a specification into the box and
          the card grew to 4,984 pixels, taking the whole grid row with it.

          `line-clamp-2` brings its own `display: -webkit-box`, so there is
          nothing for `block` to add here and everything for it to break.
          `max-h-8` is the belt to that braces: whatever happens to the
          display, the element cannot exceed two lines.
        */}
        <span className="mt-2 line-clamp-2 min-h-8 max-h-8 overflow-hidden text-xs font-light
          leading-relaxed text-[var(--color-text-quaternary)]">
          {run.input?.concept || 'No concept recorded'}
        </span>

        <span className="my-3 block border-t border-[var(--color-border-subtle)]" aria-hidden="true" />

        {/* `mt-auto` puts every footer on the same line, whatever is above. */}
        <span className="mt-auto flex items-center justify-between gap-2">
          <span className="min-w-0 flex-1 truncate text-xs text-[var(--color-text-quaternary)]">
            {when(run.updatedAt)}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold
            text-[var(--color-accent-text)]">
            Open
            <ChevronRight size={13} className="transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </span>
        </span>
        </div>
      </div>
    </li>
  )
}

function ProjectsView({ onNew, onOpen }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    try {
      const [projects, runs] = await Promise.all([buildApi.listProjects(), buildApi.listRuns()])
      setData({ projects: projects.projects ?? [], runs: runs.runs ?? [] })
      setError(null)
    } catch (e) { setError(e) }
  }, [])

  useEffect(() => { void load() }, [load])

  if (error) return <Problem error={error} onRetry={load} />
  if (!data) return <Busy label="Reading your builds…" />

  return (
    <section aria-label="Builds">
      <h2 className="mb-2 text-xs font-semibold text-[var(--color-text-tertiary)]">Your builds</h2>
      {/*
        Three columns across a 1800px window gave each card 600px to hold a
        title and two lines of description, which is why they read as stretched
        rather than as cards. More columns as the window grows keeps a card
        roughly a card's width — around 340px — at every size.

        `items-stretch` is the grid default and is written out because it is
        load-bearing here: it is what makes every card in a row the same
        height.
      */}
      <ul className="grid items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
        <NewBuildCard onNew={onNew} />
        {data.runs.map((run) => (
          <BuildCard
            key={run.id}
            run={run}
            project={data.projects.find((p) => p.id === run.projectId)}
            onOpen={onOpen}
            onDelete={async (projectId) => {
              const result = await buildApi.deleteProject(projectId)
              // Re-read rather than splice: deleting a project takes its other
              // runs with it, so the list after is not this list minus one row.
              await load()
              // Handed back so the card can say if the folder outlived the records.
              return result
            }}
          />
        ))}
      </ul>
    </section>
  )
}

/**
 * Bringing your own HTML and CSS.
 *
 * Read in the browser and sent as text, because that is what they are. The
 * daemon writes them into the workspace under `source/`, and from there the
 * refactor pipeline takes over: the originals are snapshotted and inventoried
 * before anything touches them, your CSS is parsed rather than replaced, and
 * Hardening blocks the build if any content, link or form field went missing.
 */
const ACCEPT = '.html,.htm,.css,.scss,.json,.svg'
const MAX_FILE_BYTES = 2 * 1024 * 1024

function FileDrop({ files, onFiles, disabled }) {
  const inputRef = useRef(null)
  const [over, setOver] = useState(false)
  const [rejected, setRejected] = useState([])

  const take = async (list) => {
    const accepted = []
    const refused = []
    for (const file of Array.from(list)) {
      if (!/\.(html?|css|scss|json|svg)$/i.test(file.name)) {
        refused.push(`${file.name} — Build can only work from HTML, CSS, token JSON or SVG`)
        continue
      }
      if (file.size > MAX_FILE_BYTES) {
        refused.push(`${file.name} — ${Math.round(file.size / 1024)}KB is over the 2MB limit`)
        continue
      }
      accepted.push({ name: file.name, content: await file.text() })
    }
    setRejected(refused)
    if (accepted.length) onFiles([...files, ...accepted])
  }

  return (
    <div className="mb-5">
      <span className="mb-2 block text-xs font-semibold text-[var(--color-text-tertiary)]">
        Your HTML and CSS <span className="font-normal text-[var(--color-text-quaternary)]">(optional)</span>
      </span>

      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files) }}
        className={`rounded-lg border border-dashed p-4 transition-colors
          ${over ? 'border-[var(--color-accent-border)] bg-[var(--color-accent-bg)]' : 'border-[var(--color-border-default)]'}`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT}
          className="sr-only"
          disabled={disabled}
          onChange={(e) => { void take(e.target.files); e.target.value = '' }}
        />
        <div className="flex items-center gap-3">
          <Upload size={15} className="shrink-0 text-[var(--color-text-quaternary)]" aria-hidden="true" />
          <p className="flex-1 text-xs leading-relaxed text-[var(--color-text-secondary)]">
            Drop an existing page and its stylesheet here, or{' '}
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={disabled}
              className="font-semibold text-[var(--color-accent-text)] hover:underline"
            >
              choose files
            </button>
            . Build keeps every word, link and form field, and tells you if anything would be lost.
          </p>
        </div>

        {files.length > 0 && (
          <ul className="mt-3 space-y-1 border-t border-[var(--color-border-subtle)] pt-3">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center gap-2">
                <FileCode2 size={11} className="shrink-0 text-[var(--color-text-quaternary)]" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-[var(--color-text-secondary)]">{f.name}</span>
                <span className="text-xs text-[var(--color-text-quaternary)]">
                  {Math.max(1, Math.round(f.content.length / 1024))}KB
                </span>
                <button
                  type="button"
                  onClick={() => onFiles(files.filter((_, j) => j !== i))}
                  aria-label={`Remove ${f.name}`}
                  className="text-[var(--color-text-quaternary)] hover:text-[var(--color-text-primary)]"
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {rejected.length > 0 && (
        <ul className="mt-2 space-y-0.5">
          {rejected.map((r) => (
            <li key={r} className="text-xs leading-relaxed text-[var(--color-danger)]">{r}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** How people start a sentence when they are asking for something built. */
const LEAD_IN = /^\s*(?:i(?:'d like| would like| want)? to\s+|please\s+|can you\s+|build(?:\s+me)?\s+|create\s+|make(?:\s+me)?\s+|a\s+|an\s+|the\s+)+/i

/** Words a name should not end on, and where a noun phrase usually stops. */
const PHRASE_BREAK = new Set([
  'for', 'with', 'that', 'which', 'where', 'by', 'to', 'in', 'on', 'from',
  'and', 'or', 'of', 'so', 'then', 'using', 'when', 'while',
])

/**
 * A name from a concept, for the field to start from.
 *
 * ── Why it cuts at a phrase and not at a word count ─────────────────────
 *
 * The first version took the first six words, which produced "A booking tool
 * for an independent" — a sentence sliced mid-thought, and worse than no
 * suggestion because somebody has to notice it is wrong before fixing it.
 *
 * So it drops the way people open a request ("I want to", "Build me a") and
 * stops at the word where the noun phrase ends. "A booking tool for an
 * independent climbing gym" becomes "Booking tool"; "Build a local-first
 * personal scheduler with create, edit and delete" becomes "Local-first
 * personal scheduler".
 *
 * It keeps capitals and punctuation, unlike the slug this replaced — the slug
 * names a directory and has rules a title should not have to obey.
 */
function suggestName(concept) {
  /*
   * Markdown first, because people paste specifications in here.
   *
   * A pasted document starts "# PDA Workshop Companion: rebuild guide", and
   * the name came out with the hash still on it. The heading is in fact the
   * best title in the file — it just needs its syntax taken off.
   */
  const firstLine = String(concept)
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.length > 0) ?? ''

  const plain = firstLine
    .replace(/^#{1,6}\s+/, '')          // heading
    .replace(/^[-*+]\s+/, '')           // list item
    .replace(/^>\s+/, '')               // quote
    .replace(/\*\*(.+?)\*\*/g, '$1')    // bold
    .replace(/`(.+?)`/g, '$1')          // code span
    .trim()

  const firstSentence = plain.split(/[.!?]|\s+[–—-]\s+/)[0]?.trim() ?? ''
  if (!firstSentence) return ''

  const words = firstSentence.replace(LEAD_IN, '').split(/\s+/).filter(Boolean)
  if (words.length === 0) return ''

  // Up to the phrase break, but never fewer than two words — cutting at the
  // first break can leave a single verb, which says less than the slice did.
  let end = words.findIndex((w, i) => i >= 2 && PHRASE_BREAK.has(w.toLowerCase().replace(/[^a-z-]/g, '')))
  if (end === -1) end = Math.min(words.length, 5)
  end = Math.min(end, 5)

  const kept = words.slice(0, Math.max(end, Math.min(2, words.length)))
  while (kept.length > 1 && PHRASE_BREAK.has(kept[kept.length - 1].toLowerCase().replace(/[^a-z-]/g, ''))) {
    kept.pop()
  }

  const joined = kept.join(' ').replace(/[,;:]+$/, '')
  return joined.charAt(0).toUpperCase() + joined.slice(1)
}

/**
 * The phases a run may leave out, and why somebody would.
 *
 * `done` is absent on purpose: it is where the run's verdict is drawn, and a
 * run that skipped its own ending would have no conclusion at all.
 * Implementation and Hardening are absent because a build that skips both is
 * not a build.
 */
const OPTIONAL_PHASES = [
  { id: 'gate0', label: 'Gate 0', why: 'Scores whether the idea is worth building. Pointless when you already know.' },
  { id: 'research', label: 'Research', why: 'Looks the problem up, and inventories any HTML you supplied.' },
  { id: 'architecture', label: 'Architecture', why: 'Decides the stack and the file plan. Skip it if your spec already has one.' },
  { id: 'design', label: 'Design', why: 'Produces a brief, three directions and the tokens. Skip it and the look is the model’s own.' },
  { id: 'critique', label: 'Critique', why: 'Screenshots the result and scores it against the brief.' },
]

function IntakeView({ models, onStarted, onCancel }) {
  const [concept, setConcept] = useState('')
  const [name, setName] = useState('')
  /*
   * ── Why the name stops following the concept ──────────────────────────
   *
   * The field fills itself in as you describe the build, which is what makes
   * it feel like a suggestion rather than a chore. The moment you edit it, it
   * is yours and nothing overwrites it — a field that kept rewriting what
   * somebody had just typed would be worse than no field at all.
   */
  const [nameEdited, setNameEdited] = useState(false)
  const [stack, setStack] = useState('')
  const [skipPhases, setSkipPhases] = useState([])
  const [autoDirection, setAutoDirection] = useState(false)
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const effectiveName = (nameEdited ? name : suggestName(concept)).trim()

  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      /*
       * ── The name is the person's; the slug is the machine's ────────────
       *
       * These used to be the same string. The project name was the slug with
       * its hyphens turned back into spaces, so a build came out called
       * "i want to update my pda workshop companion tool" — lowercase,
       * punctuation gone, a fragment of a sentence standing in for a title.
       * The card showed a name nobody had chosen, and there was nowhere to
       * choose one.
       *
       * Now the name is typed and kept verbatim, and the slug is derived from
       * it for the directory. They can differ, which is the point: a folder
       * has rules a title should not have to obey.
       */
      const finalName = effectiveName || 'Untitled build'
      const slug = slugify(finalName)
      let project
      try {
        project = (await buildApi.createProject(slug, finalName)).project
      } catch (e) {
        // A slug collision is not a failure; reuse the project.
        const existing = (await buildApi.listProjects()).projects.find((p) => p.slug === slug)
        if (!existing) throw e
        project = existing
      }
      // Files first: the run's Research phase inventories them, so they have to
      // be in the workspace before it starts.
      let supplied = { htmlFiles: [], tokenFiles: [], references: [] }
      if (files.length > 0) {
        const result = await buildApi.uploadFiles(project.id, files)
        supplied = result.input
        if (result.rejected?.length) {
          setError(new Error(`Not everything could be used: ${result.rejected.map((r) => r.reason).join('; ')}`))
        }
      }

      const { run } = await buildApi.startRun(project.id, {
        concept: concept.trim(),
        ...(stack.trim() ? { stack: stack.trim() } : {}),
        ...(skipPhases.length > 0 ? { skipPhases } : {}),
        ...(autoDirection ? { autoDirection: true } : {}),
        ...supplied,
      })
      onStarted(run.id)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 max-w-2xl">
      <CapabilityNotice models={models} />

      <Panel title="New build">
        {/*
          ── The form now has the two fields the card has always shown ──────

          A card carries a name and a description. The form asked for one
          thing, so the name was invented from the first sentence of the
          other — which is why builds ended up called
          "i want to update my pda workshop companion tool".

          Description first, because that is what somebody arrives wanting to
          write; the name fills itself in underneath as they type, and stays
          theirs once touched.
        */}
        <label className="block mb-4">
          <span className="block text-xs font-semibold text-[var(--color-text-tertiary)] mb-2">
            What are you building?
          </span>
          <textarea
            value={concept}
            onChange={(e) => setConcept(e.target.value)}
            rows={5}
            className="glass-input w-full text-sm"
            placeholder="A booking tool for an independent climbing gym. Members book induction sessions and belay tests; staff see who is in the building and which sessions are short of an instructor."
          />
          <span className="mt-1.5 block text-xs text-[var(--color-text-quaternary)] leading-relaxed">
            Say who uses it and what they are trying to do. Build scores this before it starts, and a
            one-line request usually comes back as &ldquo;this would be generic&rdquo; with suggestions.
          </span>
        </label>

        <label className="block mb-5">
          <span className="block text-xs font-semibold text-[var(--color-text-tertiary)] mb-2">
            Call it
          </span>
          <input
            value={effectiveName}
            onChange={(e) => { setNameEdited(true); setName(e.target.value) }}
            maxLength={120}
            className="glass-input w-full text-sm"
            placeholder="Gym bookings"
          />
          <span className="mt-1.5 block text-xs text-[var(--color-text-quaternary)] leading-relaxed">
            {nameEdited
              ? 'This is the name on the card and at the top of the build. You can change it later.'
              : 'Filled in from your description — type over it if you would rather call it something else.'}
          </span>
        </label>

        {/*
          ── The phases are a choice, not a conveyor belt ──────────────────

          Every build used to run all eight and stop at the direction pick,
          whether or not any of it applied. Somebody arriving with a
          specification already written should be able to say "just build it"
          — and a run that is really an edit does not need a design critique.

          A phase left out is recorded as skipped, never as done, so the run
          stays honest about what it did not do.
        */}
        <fieldset className="mb-5">
          <legend className="block text-xs font-semibold text-[var(--color-text-tertiary)] mb-2">
            Phases <span className="normal-case font-normal">(all on by default)</span>
          </legend>
          <div className="rounded-lg border border-[var(--color-border-default)] p-3">
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {OPTIONAL_PHASES.map((p) => (
                <li key={p.id}>
                  <label className="flex items-start gap-2 text-xs leading-relaxed
                    text-[var(--color-text-secondary)]">
                    <input
                      type="checkbox"
                      checked={!skipPhases.includes(p.id)}
                      onChange={(e) => setSkipPhases((prev) => (e.target.checked
                        ? prev.filter((x) => x !== p.id)
                        : [...prev, p.id]))}
                      className="mt-0.5 shrink-0 accent-[var(--color-accent-text)]"
                    />
                    <span className="min-w-0">
                      <span className="font-medium text-[var(--color-text-primary)]">{p.label}</span>
                      <span className="block text-[var(--color-text-quaternary)]">{p.why}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>

            <label className="mt-3 flex items-start gap-2 border-t border-[var(--color-border-subtle)]
              pt-3 text-xs leading-relaxed text-[var(--color-text-secondary)]">
              <input
                type="checkbox"
                checked={autoDirection}
                onChange={(e) => setAutoDirection(e.target.checked)}
                className="mt-0.5 shrink-0 accent-[var(--color-accent-text)]"
              />
              <span className="min-w-0">
                <span className="font-medium text-[var(--color-text-primary)]">
                  Choose the design direction for me
                </span>
                <span className="block text-[var(--color-text-quaternary)]">
                  Design otherwise stops and asks you to pick one of three. All three are still
                  written to directions.md either way.
                </span>
              </span>
            </label>
          </div>
        </fieldset>

        <label className="block mb-5">
          <span className="block text-xs font-semibold text-[var(--color-text-tertiary)] mb-2">
            Pin a stack <span className="normal-case font-normal">(optional)</span>
          </span>
          <input
            value={stack}
            onChange={(e) => setStack(e.target.value)}
            className="glass-input w-full text-sm"
            placeholder="vite-react"
          />
        </label>

        <FileDrop files={files} onFiles={setFiles} disabled={busy} />

        {error && <div className="mb-4"><Problem error={error} /></div>}

        <div className="flex gap-2">
          <Button variant="primary" onClick={start} disabled={busy || (concept.trim().length < 10 && files.length === 0)}>
            {busy ? 'Starting…' : 'Start the build'}
          </Button>
          <Button onClick={onCancel} disabled={busy}>Cancel</Button>
        </div>
      </Panel>

      {models && !models.warning && (
        <Panel title="Models">
          <ul className="space-y-1">
            {models.roles.map((r) => (
              <li key={r.role} className="flex items-center gap-2 text-xs">
                <Cpu size={11} className="text-[var(--color-text-quaternary)]" aria-hidden="true" />
                <span className="w-20 text-[var(--color-text-tertiary)]">{r.role}</span>
                <span className="font-mono text-[var(--color-text-secondary)]">{r.model}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  )
}

export default function BuildPage() {
  const [view, setView] = useState('projects')
  const [runId, setRunId] = useState(null)
  const [models, setModels] = useState(null)

  useEffect(() => {
    buildApi.models().then(setModels).catch(() => setModels(null))
  }, [])

  return (
    <section id="flow-code-build" aria-label="Build" className="p-6">
      {/*
        On a run the page header belongs to the build, not to the section — the
        same way a Flow Reports project page is titled after the project rather
        than after "Flow Reports". So this collapses to a back link and RunView
        provides the header.
      */}
      {view === 'run' && runId && (
        <button
          type="button"
          onClick={() => { setRunId(null); setView('projects') }}
          className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-tertiary)]
            transition-colors hover:text-[var(--color-text-primary)]"
        >
          <ArrowLeft size={13} aria-hidden="true" /> All builds
        </button>
      )}

      {view !== 'run' && (
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
        <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5
          text-[var(--color-text-primary)]">
          <Hammer size={20} className="text-[var(--color-accent-soft)]" aria-hidden="true" />
          Build
        </h1>
        {/*
          What this says is what it does. The earlier copy promised a working
          application from a concept, unattended, and a local 7B model does not
          deliver that — it scaffolds something real and then needs a person.
          Saying so here is cheaper than letting somebody find out over an
          afternoon.
        */}
        <p className="mt-1 max-w-3xl text-xs text-[var(--color-text-tertiary)] leading-relaxed">
          Scaffolds a project from a concept, existing HTML or a design reference, in a sandboxed workspace
          on this machine — then you shape it by asking. The passes get you a structure worth editing; the
          judgement is yours. Build stops and asks before installing anything or running a command it does
          not recognise.
        </p>
        </div>
        {/*
          One actions slot, whichever view is showing. The way back used to sit
          in the run's own toolbar, a second row of chrome under a header that
          already had room for it.
        */}
        {view === 'projects'
          ? (
            <Button variant="primary" onClick={() => setView('intake')}>
              <Plus size={13} aria-hidden="true" /> New build
            </Button>
          )
          : (
            <Button onClick={() => setView('projects')} ariaLabel="Back to builds">
              <ArrowLeft size={13} aria-hidden="true" /> Back to builds
            </Button>
          )}
      </header>
      )}

      {view === 'projects' && (
        <div className="flex flex-col gap-4">
          <CapabilityNotice models={models} />
          <ProjectsView
            onNew={() => setView('intake')}
            onOpen={(id) => { setRunId(id); setView('run') }}
          />
        </div>
      )}

      {view === 'intake' && (
        <IntakeView
          models={models}
          onCancel={() => setView('projects')}
          onStarted={(id) => { setRunId(id); setView('run') }}
        />
      )}

      {view === 'run' && runId && (
        <RunView runId={runId} />
      )}
    </section>
  )
}

export { slugify, SectionLabel }
