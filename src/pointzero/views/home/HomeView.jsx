// src/pointzero/views/home/HomeView.jsx — the composer, PointZero's home page.
//
// D1 (Client Discovery update §2.4): two cards choose the kind of project.
// Evaluate an idea (chosen first) shows the problem box below; Understand a
// client swaps in a short start (the problem, the client's name, Anonymize)
// and Start opens the full intake in its Frame phase. The timeline under the
// form shows the chosen kind's steps.
//
// Layout from the user's reference (2026-12-01) in the PRD's light palette:
// a headline, one large problem box, "Research thoroughly", Start, a strip
// showing who does each step, and a way to the Projects list ("View all", and an
// "N in progress" pill). The PRD's required title is proposed from the
// statement and stays editable; once edited it is never overwritten.
// Start is disabled until the rules in core/newSprint.js pass, with the first
// failing rule shown beside it (FR-3).

import { TechFrame } from '../../design/components/Frame.jsx'
import { SLOGAN } from '../../ui/AppFooter.jsx'
import { markAI, markEdited, markYou } from '../../core/provenance.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import ModeCards from './ModeCards.jsx'
import StepTimeline from './StepTimeline.jsx'
import { CD_PHASES, DEFAULT_ALIAS, PROBLEM_MIN, validateClientStart, clientProjectTitle } from '../../core/clientDiscovery.js'
import { attachmentInfo } from '../../core/api.js'
import Button from '../../design/components/Button.jsx'
import DictateButton from '../../ui/DictateButton.jsx'
import { TextArea, TextField, Checkbox } from '../../design/components/Field.jsx'
import { loadItems, saveItem, createItem } from '../../core/storage.js'
import { validateNewSprint, proposeTitle, STATEMENT_MIN } from '../../core/newSprint.js'
import { IN_PROGRESS } from '../../core/ideaRows.js'
import { showToast } from '../../ui/toastStore.js'
import { setCopilotHost, askCopilot } from '../../core/copilot/host.js'
import { Sparkles, Wand2 } from 'lucide-react'
import { startDoIt } from '../copilot/doitStore.js'
import { ZERO } from '../../design/components/logoPaths.js'

// The landing page's waves load after the page, as their own chunk.
const LandingWaves = lazy(() => import('../../design/components/LandingWaves.jsx'))

const IDEA_STEPS = [
  { n: 1, phase: 'Define', who: 'You', text: 'State the problem and answer a few discovery questions.' },
  { n: 2, phase: 'Analyse', who: 'PointZero', text: 'Six stages: the problem, pain points, solutions, feasibility, a scorecard and a report.' },
  { n: 3, phase: 'Web research', who: 'PointZero', text: 'Recent sources from the web, for you to confirm.', research: true, offText: 'Turned on by "Research thoroughly".' },
  { n: 4, phase: 'Decide', who: 'You', text: 'Read the score, the evidence behind it and the verdict; set what happens next.' },
  { n: 5, phase: 'Build', who: 'PointZero', text: 'A PRD, a technical specification and exports.' },
]
const CLIENT_STEPS = CD_PHASES.map((p) => ({ n: p.n, phase: p.label, who: p.who, text: p.purpose }))

/** Who wrote the statement and the title. A proposed title comes from your own statement, by rule, not by the AI: it is yours. */
function withOrigins(it, origin) {
  let out = it
  for (const f of ['title', 'problemStatement']) {
    const by = origin[f] ?? 'you'
    out = by === 'ai' ? markAI(out, f, { model: OLLAMA_CONFIG.model, via: 'copilot' })
      : by === 'ai-edited' ? markEdited(markAI(out, f, { model: OLLAMA_CONFIG.model, via: 'copilot' }), f)
        : markYou(out, f)
  }
  return out
}

export default function HomeView() {
  const navigate = useNavigate()
  const [statement, setStatement] = useState('')
  const [title, setTitle] = useState('')
  const [titleEdited, setTitleEdited] = useState(false)
  const [research, setResearch] = useState(false)
  // Who wrote the statement and the title (provenance.js): Copilot's drafts
  // are AI; your typing after that makes them "AI, edited by you".
  const [origin, setOrigin] = useState({})
  const youEdit = (field) => setOrigin((o) => ({ ...o, [field]: o[field] === 'ai' || o[field] === 'ai-edited' ? 'ai-edited' : 'you' }))
  const [touched, setTouched] = useState({ statement: false, title: false, problem: false })
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [inProgress, setInProgress] = useState(null)
  // Which kind of project (D1), and the client start's fields.
  const [mode, setMode] = useState('idea')
  // The panel's entrance plays once, on load; switching tabs does not replay it (user, 2026-12-02).
  const [entering, setEntering] = useState(true)
  const [problem, setProblem] = useState('')
  const [clientName, setClientName] = useState('')
  const [anonymize, setAnonymize] = useState({ enabled: false, alias: '' })
  // Whether the model server is on another computer (CD-14's warning).
  const [remote, setRemote] = useState(false)
  useEffect(() => {
    if (mode !== 'client_discovery') return
    let live = true
    attachmentInfo().then((i) => { if (live) setRemote(!!i?.ollamaRemote) }).catch(() => {})
    return () => { live = false }
  }, [mode])

  useEffect(() => {
    let live = true
    loadItems()
      .then((items) => { if (live) setInProgress(items.filter((i) => IN_PROGRESS.includes(i.status)).length) })
      .catch(() => { if (live) setInProgress(null) })
    return () => { live = false }
  }, [])

  const effectiveTitle = titleEdited ? title : proposeTitle(statement)

  // Copilot drafts into the composer's fields (PRD CP-3); nothing is saved
  // until the person starts or saves the sprint.
  useEffect(() => setCopilotHost({
    kind: 'composer',
    item: null,
    latest: () => null,
    env: {},
    // In client mode, Copilot's /improve works on the client problem (user, 2026-12-02).
    composer: () => (mode === 'client_discovery'
      ? { title: '', problemStatement: problem, research: false }
      : { title: effectiveTitle, problemStatement: statement, research }),
    updateField: (field, value, meta = {}) => {
      if (field === 'problemStatement' && mode === 'client_discovery') { setProblem(value); return }
      if (field === 'problemStatement') setStatement(value)
      if (field === 'title') { setTitle(value); setTitleEdited(true) }
      setOrigin((o) => ({ ...o, [field]: 'restore' in meta ? meta.restore?.by : meta.by ?? 'you' }))
    },
    navigate: () => {},
    typeField: (field, value) => {
      if (field === 'problemStatement' && mode === 'client_discovery') { setProblem(value); return }
      if (field === 'problemStatement') setStatement(value)
      if (field === 'title') { setTitle(value); setTitleEdited(true) }
    },
    // Do it for me's "Create the project": the composer's own save, then open it.
    createSprint: async ({ title: t, problemStatement }) => {
      const created = withOrigins({ ...createItem(t, problemStatement), deepResearchEnabled: false, researchSettings: null }, origin)
      await saveItem(created)
      return created.id
    },
  }), [effectiveTitle, statement, research, origin, mode, problem])
  const check = useMemo(() => validateNewSprint({ title: effectiveTitle, statement }), [effectiveTitle, statement])
  const show = (field) => (tried || touched[field]) && check.errors[field]

  const clientCheck = useMemo(() => validateClientStart({ problem }), [problem])
  const steps = mode === 'idea' ? IDEA_STEPS.map((x) => ({ ...x, off: x.research && !research })) : CLIENT_STEPS

  /** Start a client project: save what was typed, and open its Frame phase
   *  for the rest of the intake. As a draft (user, 2026-12-02): save it and
   *  open the Projects list instead; any problem text is enough. */
  async function createClient(draft = false, { guess = false } = {}) {
    setTried(true)
    if (draft ? !problem.trim() : !clientCheck.ok) return
    setBusy(true)
    try {
      const anon = anonymize.enabled ? { enabled: true, alias: anonymize.alias.trim() } : { enabled: false, alias: '' }
      const p = problem.trim()
      const name = clientName.trim()
      const item = markYou(markYou({
        ...createItem(clientProjectTitle({ clientName: name, problem: p }, anon), p, { mode: 'client_discovery' }),
        clientProfile: { problemYours: p, ...(name ? { clientName: name } : {}) },
        // What you typed about the problem and the client's name came from
        // you; the rest of the intake waits on the next screen.
        knownUnknown: { problemYours: { state: 'known-client' }, ...(name ? { clientName: { state: 'known-client' } } : {}) },
        anonymize: anon,
      }, 'title'), 'problemStatement')
      await saveItem(item)
      if (!draft) navigate(`/sprints/${item.id}?phase=frame`, guess ? { state: { guessIntake: true } } : undefined)
      else {
        showToast({ severity: 'success', title: 'Saved as a draft', body: item.title, durationMs: 4000 })
        navigate('/ideas')
      }
    } catch (e) {
      showToast({ severity: 'error', title: 'Could not save the project', body: `${e?.message ?? e}. Check that the PointZero server is running, then try again.` })
    } finally {
      setBusy(false)
    }
  }

  async function create(run) {
    setTried(true)
    if (run && !check.ok) return
    if (!run && !effectiveTitle.trim()) return
    setBusy(true)
    try {
      // researchSettings.enabled is what the server checks before any web search;
      // deepResearchEnabled is kept for older readers.
      const item = withOrigins({ ...createItem(effectiveTitle.trim(), statement.trim()), deepResearchEnabled: research, researchSettings: research ? { enabled: true, timeRange: 'year' } : null }, origin)
      await saveItem(item)
      if (run) navigate(`/sprints/${item.id}?run=questions`)
      else {
        showToast({ severity: 'success', title: 'Saved as a draft', body: item.title, durationMs: 4000 })
        navigate('/ideas')
      }
    } catch (e) {
      showToast({ severity: 'error', title: 'Could not save the project', body: `${e?.message ?? e}. Check that the PointZero server is running, then try again.` })
    } finally {
      setBusy(false)
    }
  }

  return (
    <TechFrame backdrop={<Suspense fallback={null}><LandingWaves className="absolute inset-0" /></Suspense>}>
    <div className="mx-auto flex max-w-[880px] flex-col gap-4 px-6 pb-16 pt-5 md:pt-6">
      {/* Centred above the panel (user, 2026-12-02). */}
      <div className="flex flex-col items-center gap-3 text-center">
        {/* The page's name, and one way to your projects with how many are under way. */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 self-stretch">
        <p className="font-brand text-caption font-medium uppercase tracking-[0.12em] text-primary">{SLOGAN}</p>
        <Link to="/ideas" data-pz-id="home.view-all" className="group inline-flex items-center gap-1.5 text-body text-primary underline-offset-2 hover:underline">
          Your projects
          {inProgress > 0 && <span className="tabular-nums text-ink">{` (${inProgress} in progress)`}</span>}
          <ArrowRight size={14} strokeWidth={1.5} className="transition-transform duration-200 ease-out-soft group-hover:translate-x-0.5" aria-hidden="true" />
        </Link>
        </div>
        <h1 className="text-balance text-display font-semibold tracking-[-0.025em] text-ink md:text-[56px] md:leading-[60px] lg:whitespace-nowrap">{mode === 'idea' ? 'What problem do you want to solve' : 'What is your client trying to solve'}<span className="pz-teal-dot">?<span aria-hidden="true">?</span></span></h1>
        <p className="mx-auto max-w-[600px] text-h3 font-normal text-ink">
          {mode === 'idea'
            ? 'Say what is broken, who it hurts, when it happens and why it matters. PointZero turns it into a scored, evidence-aware verdict.'
            : 'Say what you know about the client and their problem. PointZero helps you form hypotheses to check with them.'}
        </p>
      </div>

      {/* The kind of project and its form sit on one frosted glass panel, so they
          read as a unit above the waves (user, 2026-12-02). */}
      {/* The logo's point and zero behind the panel's corners: the teal point
          bottom left, the white zero top right (user, 2026-12-02). On load they
          start hidden behind the panel and slide out with a little overshoot,
          and the panel's content cascades in (base.css, pz-peek, pz-cascade).
          Hidden on phones, where the panel meets the screen edge. */}
      <div className="relative">
      <span aria-hidden="true" className="pz-peek-point pointer-events-none absolute -bottom-4 -left-4 hidden h-12 w-12 bg-focus md:block" />
      <svg aria-hidden="true" focusable="false" viewBox="20 8 40 48" className="pz-peek-zero pointer-events-none absolute -right-6 -top-6 hidden h-[77px] w-16 fill-page md:block">
        <path d={ZERO} fillRule="evenodd" />
      </svg>
      <div data-pz-id="home.composer" className={`pz-glass relative ${entering ? 'pz-cascade ' : ''}flex flex-col gap-5 rounded-none px-5 py-4 md:px-7 md:py-5`}>
      <ModeCards value={mode} onChange={(m) => { setMode(m); setTried(false); setEntering(false) }} />

      {mode === 'idea' ? (
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => { e.preventDefault(); create(true) }}
        noValidate
      >
        <TextArea
          pzId="home.composer.statement"
          label="Problem statement"
          required
          rows={3}
          value={statement}
          onChange={(e) => { setStatement(e.target.value); youEdit('problemStatement') }}
          onBlur={() => setTouched((t) => ({ ...t, statement: true }))}
          placeholder="Example: Independent gym owners lose members in the first 90 days because they cannot see who has stopped coming until the membership lapses."
          error={show('statement')}
          counter={statement.trim().length < STATEMENT_MIN ? `${statement.trim().length} / ${STATEMENT_MIN}` : null}
          className="resize-y text-body"
          // Speak the problem instead of typing it, as on the client form (user, 2026-12-02).
          action={<DictateButton pzId="home.composer.dictate" onText={(t) => { setStatement((p) => (p.trim() ? `${p.trimEnd()} ${t}` : t)); youEdit('problemStatement') }} />}
        />

        <TextField
          pzId="home.composer.title"
          label="Title"
          required
          value={effectiveTitle}
          onChange={(e) => { setTitle(e.target.value); setTitleEdited(true); youEdit('title') }}
          onBlur={() => setTouched((t) => ({ ...t, title: true }))}
          hint={titleEdited ? undefined : 'Proposed from your statement. Edit it if you like.'}
          error={show('title')}
          maxLength={160}
        />

        <Checkbox
          pzId="home.composer.research"
          label="Research thoroughly"
          description="Also search the web for recent sources. Your queries leave this computer and go to your search service."
          checked={research}
          onChange={(e) => setResearch(e.target.checked)}
        />

        <div className="flex flex-wrap items-center gap-3">
          <Button pzId="home.composer.improve" variant="tertiary" icon={Sparkles} onClick={() => askCopilot('/improve')} disabled={statement.trim().length < 10 || busy}>
            Improve with Copilot
          </Button>
          <Button pzId="home.composer.save-draft" variant="tertiary" onClick={() => create(false)} disabled={!effectiveTitle.trim() || busy}>
            Save as draft
          </Button>
          {/* Do it for me sits beside Start (user, 2026-12-02). */}
          <Button pzId="home.composer.do-it" className="ml-auto" variant="secondary" icon={Wand2} onClick={() => startDoIt({ request: statement, research })} disabled={busy}>
            Do it for me
          </Button>
          <Button pzId="home.composer.start" type="submit" variant="primary" iconRight={ArrowRight} disabled={!check.ok || busy} loading={busy}>
            Start new project
          </Button>
        </div>
        {!check.ok && (
          <p className="-mt-3 text-right text-caption font-normal text-ink" aria-live="polite">{check.reason}</p>
        )}
      </form>
      ) : (
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => { e.preventDefault(); createClient() }}
        noValidate
      >
        <TextArea
          pzId="home.client.problem"
          label="The problem, in your words"
          required
          // Speak instead of typing (user, 2026-12-02): turned into text on this computer.
          action={<DictateButton pzId="home.client.dictate" disabled={busy} onText={(t) => setProblem((p) => (p.trim() ? `${p.trimEnd()} ${t}` : t))} />}
          rows={3}
          value={problem}
          onChange={(e) => setProblem(e.target.value)}
          onBlur={() => setTouched((t) => ({ ...t, problem: true }))}
          hint="PointZero builds every hypothesis from this. You add what else you know on the next screen."
          placeholder="Example: Patients call the pharmacy several times to ask whether a repeat prescription is ready, and staff lose hours a day answering."
          error={(tried || touched.problem) && clientCheck.errors.problem}
          counter={problem.trim().length < PROBLEM_MIN ? `${problem.trim().length} / ${PROBLEM_MIN}` : null}
          className="resize-y text-body"
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            pzId="home.client.name"
            label="Client name"
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            hint="Optional."
            placeholder="Example: Northwind Pharmacies"
            maxLength={120}
          />
          {anonymize.enabled && (
            <TextField
              pzId="home.client.alias"
              label="Call them"
              value={anonymize.alias}
              onChange={(e) => setAnonymize((a) => ({ ...a, alias: e.target.value }))}
              hint={`Used instead of the name. Empty means "${DEFAULT_ALIAS}".`}
              placeholder={DEFAULT_ALIAS}
              maxLength={60}
            />
          )}
        </div>

        <Checkbox
          pzId="home.client.anonymize"
          label="Anonymize client"
          description="Replace the client's name in prompts, reports and file names. It stays on this computer either way."
          checked={anonymize.enabled}
          onChange={(e) => setAnonymize((a) => ({ ...a, enabled: e.target.checked }))}
        />
        {remote && (
          <p role="note" className="rounded-md border border-park-accent bg-provisional-tint px-3 py-2 text-caption font-normal text-ink">
            Your model server is on another computer, so what you type here is sent there to be analysed. Turn on Anonymize to keep the client&apos;s name out of it.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button pzId="home.client.improve" variant="tertiary" icon={Sparkles} onClick={() => askCopilot('/improve')} disabled={problem.trim().length < 10 || busy}>
            Improve with Copilot
          </Button>
          <Button pzId="home.client.save-draft" variant="tertiary" onClick={() => createClient(true)} disabled={!problem.trim() || busy}>
            Save as draft
          </Button>
          {/* Do it for me (user, 2026-12-02): make the project and let the model fill the rest of Frame, each guess marked for you to check. */}
          <Button pzId="home.client.do-it" className="ml-auto" variant="secondary" icon={Wand2} onClick={() => createClient(false, { guess: true })} disabled={!clientCheck.ok || busy}>
            Do it for me
          </Button>
          <Button pzId="home.client.start" type="submit" variant="primary" iconRight={ArrowRight} disabled={!clientCheck.ok || busy} loading={busy}>
            Start new project
          </Button>
        </div>
        {!clientCheck.ok && (
          <p className="-mt-3 text-right text-caption font-normal text-ink" aria-live="polite">{clientCheck.reason}</p>
        )}
      </form>
      )}
      </div>
      </div>

      <section aria-labelledby="how-heading" className="flex flex-col gap-5 pt-6">
        <h2 id="how-heading" className="text-center text-h2 tracking-[-0.01em] text-ink">{mode === 'idea' ? 'How evaluating an idea runs' : 'How understanding a client runs'}</h2>
        <StepTimeline steps={steps} label={mode === 'idea' ? 'The steps of evaluating an idea' : 'The phases of understanding a client'} />
      </section>
    </div>
    </TechFrame>
  )
}
