// src/pointzero/views/home/HomeView.jsx — the composer, PointZero's home page.
//
// Layout from the user's reference (2026-12-01) in the PRD's light palette:
// a headline, one large problem box, "Research thoroughly", Start, a strip
// showing who does each step, and a way to the Ideas list ("View all", and an
// "N in progress" pill). The PRD's required title is proposed from the
// statement and stays editable; once edited it is never overwritten.
// Start is disabled until the rules in core/newSprint.js pass, with the first
// failing rule shown beside it (FR-3).

import { markAI, markEdited, markYou } from '../../core/provenance.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, User, Cpu, Globe } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextArea, TextField, Checkbox } from '../../design/components/Field.jsx'
import { loadItems, saveItem, createItem } from '../../core/storage.js'
import { validateNewSprint, proposeTitle, STATEMENT_MIN } from '../../core/newSprint.js'
import { IN_PROGRESS } from '../../core/ideaRows.js'
import { showToast } from '../../ui/toastStore.js'
import { setCopilotHost, askCopilot } from '../../core/copilot/host.js'
import { Sparkles, Wand2 } from 'lucide-react'
import { startDoIt } from '../copilot/doitStore.js'

const STEPS = [
  { n: 1, phase: 'Define', who: 'You', icon: User, text: 'State the problem and answer a few discovery questions.' },
  { n: 2, phase: 'Analyse', who: 'PointZero', icon: Cpu, text: 'Six stages: the problem, pain points, solutions, feasibility, a scorecard and a report.' },
  { n: 3, phase: 'Web research', who: 'PointZero', icon: Globe, text: 'Recent sources from the web, for you to confirm.', research: true },
  { n: 4, phase: 'Decide', who: 'You', icon: User, text: 'Read the score, the evidence behind it and the verdict; set what happens next.' },
  { n: 5, phase: 'Build', who: 'PointZero', icon: Cpu, text: 'A PRD, a launch kit and exports.' },
]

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
  const [touched, setTouched] = useState({ statement: false, title: false })
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [inProgress, setInProgress] = useState(null)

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
    composer: () => ({ title: effectiveTitle, problemStatement: statement, research }),
    updateField: (field, value, meta = {}) => {
      if (field === 'problemStatement') setStatement(value)
      if (field === 'title') { setTitle(value); setTitleEdited(true) }
      setOrigin((o) => ({ ...o, [field]: 'restore' in meta ? meta.restore?.by : meta.by ?? 'you' }))
    },
    navigate: () => {},
    typeField: (field, value) => {
      if (field === 'problemStatement') setStatement(value)
      if (field === 'title') { setTitle(value); setTitleEdited(true) }
    },
    // Do it for me's "Create the sprint": the composer's own save, then open it.
    createSprint: async ({ title: t, problemStatement }) => {
      const created = withOrigins({ ...createItem(t, problemStatement), deepResearchEnabled: false, researchSettings: null }, origin)
      await saveItem(created)
      return created.id
    },
  }), [effectiveTitle, statement, research, origin])
  const check = useMemo(() => validateNewSprint({ title: effectiveTitle, statement }), [effectiveTitle, statement])
  const show = (field) => (tried || touched[field]) && check.errors[field]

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
      showToast({ severity: 'error', title: 'Could not save the sprint', body: `${e?.message ?? e}. Check that the PointZero server is running, then try again.` })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-10 px-6 pb-16 pt-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {inProgress > 0 ? (
          <Link to="/ideas?status=in-progress" data-pz-id="home.in-progress" className="inline-flex h-7 items-center gap-2 rounded-sm border border-primary-soft bg-primary-tint px-2.5 text-caption text-ink hover:border-primary">
            <span className="tabular-nums">{inProgress}</span> {inProgress === 1 ? 'sprint' : 'sprints'} in progress
          </Link>
        ) : <span />}
        <Link to="/ideas" data-pz-id="home.view-all" className="inline-flex items-center gap-1 text-body text-primary underline-offset-2 hover:underline">
          View all ideas <ArrowRight size={14} strokeWidth={1.5} aria-hidden="true" />
        </Link>
      </div>

      <div className="flex flex-col gap-2">
        <h1 className="text-display font-light text-ink">What problem do you want to solve?</h1>
        <p className="text-body text-ink">Say what is broken, who it hurts, when it happens and why it matters. PointZero turns it into a scored, evidence-aware verdict.</p>
      </div>

      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => { e.preventDefault(); create(true) }}
        noValidate
      >
        <TextArea
          pzId="home.composer.statement"
          label="Problem statement"
          required
          rows={7}
          value={statement}
          onChange={(e) => { setStatement(e.target.value); youEdit('problemStatement') }}
          onBlur={() => setTouched((t) => ({ ...t, statement: true }))}
          placeholder="Example: Independent gym owners lose members in the first 90 days because they cannot see who has stopped coming until the membership lapses."
          error={show('statement')}
          counter={statement.trim().length < STATEMENT_MIN ? `${statement.trim().length} / ${STATEMENT_MIN}` : null}
          className="resize-y text-body"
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
          <Button pzId="home.composer.start" type="submit" variant="primary" iconRight={ArrowRight} disabled={!check.ok || busy} loading={busy}>
            Start
          </Button>
          <Button pzId="home.composer.do-it" variant="secondary" icon={Wand2} onClick={() => startDoIt({ request: statement, research })} disabled={busy}>
            Do it for me
          </Button>
          <Button pzId="home.composer.improve" variant="tertiary" icon={Sparkles} onClick={() => askCopilot('/improve')} disabled={statement.trim().length < 10 || busy}>
            Improve with Copilot
          </Button>
          <Button pzId="home.composer.save-draft" variant="tertiary" onClick={() => create(false)} disabled={!effectiveTitle.trim() || busy}>
            Save as draft
          </Button>
          {!check.ok && (
            <p className="text-caption font-normal text-ink" aria-live="polite">{check.reason}</p>
          )}
        </div>
      </form>

      <section aria-labelledby="how-heading" className="flex flex-col gap-3">
        <h2 id="how-heading" className="text-caption text-ink">How a sprint runs</h2>
        <ol className="grid gap-2 sm:grid-cols-5">
          {STEPS.map((s) => {
            const off = s.research && !research
            const Icon = s.icon
            return (
              <li
                key={s.n}
                className={`flex flex-col gap-1.5 rounded-md border p-3 ${off ? 'border-dashed border-ink-muted bg-page' : 'border-line bg-subtle'}`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-caption tabular-nums text-ink">{s.n}</span>
                  <span className="inline-flex items-center gap-1 text-caption font-normal text-ink">
                    <Icon size={12} strokeWidth={1.5} aria-hidden="true" />{s.who}
                  </span>
                </div>
                <span className="text-body font-medium text-ink">{s.phase}{off && <span className="font-normal"> (off)</span>}</span>
                <span className="text-caption font-normal text-ink">{off ? 'Turned on by “Research thoroughly”.' : s.text}</span>
              </li>
            )
          })}
        </ol>
      </section>
    </div>
  )
}
