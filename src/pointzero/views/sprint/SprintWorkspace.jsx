// src/pointzero/views/sprint/SprintWorkspace.jsx — one sprint (PRD §6.1–6.2).
//
// A sticky header (title, status, verdict, Next best action), the four-phase
// stepper, and the current phase: Problem definition, Analyse, Decide, Build. The phase is
// in the address (?phase=), so links, Back and Copilot's Show me can reach it.
// Replaces the old eight-tab page (views/SprintView.jsx, deleted in Phase 4b).
// An Understand a client project opens ClientWorkspace instead.

import PracticeBanner from '../../ui/PracticeBanner.jsx'
import { isPractice } from '../../core/practice.js'
import { useEffect, useRef, useState } from 'react'
import { loadFileKnowledge } from '../../core/fileKnowledge.js'
import { ProjectContext } from '../../design/components/classic.js'
import { useArrival } from '../../ui/arrival.js'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, AlertOctagon, X, LayoutGrid, RotateCcw, Settings } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextLink } from '../../design/components/TextLink.jsx'
import { TechFrame } from '../../design/components/Frame.jsx'
import { StatusChip, VerdictBadge, Chip } from '../../design/components/Badge.jsx'
import { AiPill } from '../../design/components/Origin.jsx'
import StickyActionBar from '../../ui/StickyActionBar.jsx'
import { provisional } from '../../core/assumptions.js'
import { pendingCount } from '../../core/review.js'
import ReviewView from '../review/ReviewView.jsx'
import FlagDialog from '../review/FlagDialog.jsx'
import { ClipboardList } from 'lucide-react'
import { Hourglass } from 'lucide-react'
import { Skeleton } from '../../design/components/Misc.jsx'
import { WorkspaceBody } from './parts.jsx'
import { useSprint } from './useSprint.js'
import { DefineStart, ResearchStart } from './DefinePhase.jsx'
// Problem definition, with the journey maps when the path has them (idea projects too).
import { ClientDefinePhase } from '../client/ClientResearchPhase.jsx'
import { openProblemEditor } from './problemEditor.js'
import AnalysisMenu from './AnalysePhase.jsx'
import IdeatePhase from './IdeatePhase.jsx'
import { revealById } from './reveal.js'
import { STAGE_HOME, LEGACY_PHASE } from '../../core/navigation.js'
import { interviewView } from '../../core/interviewAnswers.js'
import DecidePhase from './DecidePhase.jsx'
import BuildPhase from './BuildPhase.jsx'
import { whyNotBuild } from '../../core/decision.js'
import { wantsVerdict } from '../../core/intents.js'
import { PHASES, PHASE_LABELS, phaseStates, nextBestAction, itemVerdict, stageStates, needsWork, discoveryDone } from '../../core/sprintFlow.js'
import { buildProblemDiscoveryBatches } from '../../core/sprintDocs.js'
import { DISCOVERY_NOTE } from '../../core/copilot/doit.js'
import { applyOrigin } from '../../core/provenance.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { buildGeneratePRDPayload } from '../../core/sprintChatBridge.js'
import { setCopilotHost } from '../../core/copilot/host.js'
import { draftPeople } from './draftPeople.js'
import { undoInProject } from './agentUndoStore.js'
import { startResearch as apiStartResearch } from '../../core/api.js'
import { downloadSprintPdf } from './downloads.js'
import ReportButton from './ReportButton.jsx'
import OpenAssumptions from '../client/OpenAssumptions.jsx'
import OutputsPanel from '../path/OutputsPanel.jsx'
import { showToast } from '../../ui/toastStore.js'
import { isClientProject } from '../../core/clientDiscovery.js'
import ClientWorkspace from '../client/ClientWorkspace.jsx'
import ValidatePhase from '../client/ValidatePhase.jsx'
import { projectName, nameSuggestion, nameIsSuggested, applySuggestedName, keepOwnName, renameProject } from '../../core/projectName.js'
import EditableTitle from '../../ui/EditableTitle.jsx'
import TeamBar from '../team/TeamBar.jsx'
import { openReview as openReviewHub, setReviewHost, useClaudeWaiting } from '../review/reviewHubStore.js'
import { useTeam } from '../team/presence.js'
import PresenceLayer from '../team/PresenceLayer.jsx'
import ProjectOverview from '../project/ProjectOverview.jsx'
import StageRail from '../project/StageRail.jsx'
import StageInvite from '../project/StageInvite.jsx'
import { InRail } from './railContext.js'
import { projectStages, stageOfPhase } from '../../core/stages.js'

// The discovery and ideation process (user, 2026-12-08): the analysis is not a tab; its results are in Problem definition, Ideate, Decide and Build.
const PHASE_VIEW = { frame: DefineStart, research: ResearchStart, define: ClientDefinePhase, ideate: IdeatePhase, validate: ValidatePhase, decide: DecidePhase, build: BuildPhase }

/**
 * One primary per screen, and no button twice (PZ-UX-001, 002, 011). Where
 * the screen already has a button for the next step, that button is the
 * primary and the header gives only the reason. Build's own job (the launch
 * kit) keeps the primary, so the header's step is secondary there.
 */
// Research's questions and answers are their own controls on the page (user, 2026-12-03).
const ON_SCREEN = { frame: ['write-problem'], research: ['generate-questions', 'answer-questions'], decide: ['gather-evidence'] }
function headerAction(nba, phase, item, part = null) {
  if (!nba) return 'none'
  if (nba.phase === phase && ON_SCREEN[phase]?.includes(nba.id)) {
    // Decide shows Gather evidence only on the Decision page, in What would change the decision
    // (the Priority matrix's side column is gone, user 2026-12-10).
    if (nba.id === 'gather-evidence' && (part !== 'decision' || !whyNotBuild(item).some((w) => w.kind === 'evidence' || w.kind === 'age'))) return 'primary'
    return 'none'
  }
  return phase === 'build' ? 'secondary' : 'primary'
}
const DISPOSITION_LABEL = { validated: 'Validated', parked: 'Parked', dropped: 'Dropped' }

/** A generation's outcome as { ok, message }, for Copilot. */
async function generated(field, promise) {
  const r = await promise
  if (r?.text?.trim()) return { ok: true }
  // Your own writing is never replaced (user, 2026-12-09): kept, and that is not a failure.
  if (r?.kept) return { ok: true, kept: true }
  if (r?.stopped) return { ok: false, message: 'The writing was stopped.' }
  return { ok: false, message: r?.thinking ? 'The model spent its whole answer thinking and wrote nothing. Pick a non-thinking model in Settings.' : `The model sent back nothing for ${field === 'followUpQuestions' ? 'the questions' : 'the answers'}. Ollama may be offline, or the model failed to load.` }
}

// The control may be on a sub-tab that is not open: revealing it opens that sub-tab first.
const scrollTo = (id) => revealById(id)

/** The generations Try again can run once more, by the field that failed: the same calls as their buttons. */
const RETRY = {
  followUpQuestions: (s) => s.generateQuestions(),
  intentDiscovery: (s) => s.generateIntentDiscovery(),
  competitiveResearch: (s) => s.generateCompetitors(),
  prdNotes: (s) => s.generate('prdNotes', buildGeneratePRDPayload(s.latest.current)),
  problemDiscovery: async (s) => {
    await s.rewriteQuestions()
    return s.generate('problemDiscovery', buildProblemDiscoveryBatches(s.latest.current, { numCtx: OLLAMA_CONFIG.numCtx }))
  },
}

/** The user interview, in view (it is on the Research tab). */
function showInterview() {
  scrollTo('define-interview')
}

export default function SprintWorkspace() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const s = useSprint(id)
  const { item } = s
  const autoRun = useRef(false)
  // The simulated team (user, 2026-12-04): invited people, their avatars and cursors.
  const [team, saveTeamList] = useTeam(id)

  // Old links (Analyze's result tabs) open where those results are now.
  const legacy = LEGACY_PHASE[params.get('phase')]
  useEffect(() => {
    if (!legacy) return
    const [ph, part] = legacy[params.get('tab') ?? ''] ?? legacy['']
    setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', ph); n.set('part', part); n.delete('tab'); return n }, { replace: true })
  }, [legacy, params, setParams])
  const requested = params.get('phase')
  // The phases this project's flow uses: Decide only with a verdict on the path (user, 2026-12-06).
  const shown = item && !wantsVerdict(item) ? PHASES.filter((p) => p !== 'decide') : PHASES
  const nba = item ? nextBestAction(item, { running: s.running }) : null
  // A locked phase cannot be opened, even from a link: it falls back to the next step.
  const lockedNow = item && shown.includes(requested) && phaseStates(item, { running: s.running })[requested]?.state === 'locked'
  const phase = shown.includes(requested) && !lockedNow ? requested : (nba?.phase ?? 'frame')
  // A tab, and optionally its sub-tab (core/navigation.js).
  // extra: more address parameters, such as view=review or add=<type> (2026-12-10).
  const goTo = (p, part = null, extra = null) => setParams((cur) => {
    const n = new URLSearchParams(cur); n.set('phase', p); n.delete('run'); n.delete('view'); n.delete('item')
    if (part) n.set('part', part); else if (cur.get('phase') !== p) n.delete('part')
    for (const [k, v] of Object.entries(extra ?? {})) n.set(k, v)
    return n
  })
  const reviewing = params.get('view') === 'review'
  // A project opens on its overview (user, 2026-12-09: the stage cards); a tab is in the address.
  const overview = !requested && !reviewing && !params.get('run') && !legacy
  const toOverview = () => setParams(new URLSearchParams())
  const [inviting, setInviting] = useState(null)
  const claudeWaiting = useClaudeWaiting(id)
  const waiting = (item ? pendingCount(item) : 0) + claudeWaiting
  // The Review modal decides on this project through its live copy.
  useEffect(() => {
    setReviewHost({ projectId: id, latest: () => s.latest.current, save: s.save })
    return () => setReviewHost(null)
  }, [id, s.latest, s.save])
  // .0's notes on this project's files go with every prompt about it (user, 2026-12-07).
  useEffect(() => { if (id) loadFileKnowledge(id) }, [id])
  // Another phase starts at the top of the page (usability test, 2026-12-03). Focus on a
  // phase tab or header button stays there; focus that was in the old phase moves to the new one.
  const phaseRegion = useRef(null)
  useArrival(overview ? 'overview' : reviewing ? 'review' : phase, { target: phaseRegion, keepFocusOutside: phaseRegion, message: () => (overview ? 'Project overview' : reviewing ? 'Review' : `${PHASE_LABELS[phase]} phase`) })

  // From the home page's Start: write the discovery questions once.
  useEffect(() => {
    if (!item || autoRun.current || params.get('run') !== 'questions') return
    autoRun.current = true
    setParams((cur) => { const n = new URLSearchParams(cur); n.delete('run'); n.set('phase', 'research'); return n }, { replace: true })
    // The framing first, then the questions (user, 2026-12-04).
    if (!(item.followUpQuestions ?? '').trim()) s.generateQuestions()
  }, [item, params, setParams, s])

  // Copilot acts on this sprint through the same functions as the buttons here.
  useEffect(() => {
    // A client project sets its own, masked host (ClientWorkspace).
    if (!item || isClientProject(item)) return undefined
    return setCopilotHost({
      kind: 'sprint',
      item,
      phase,
      // On the overview (the stage cards), `phase` is only the next step's tab.
      overview,
      latest: () => s.latest.current,
      env: { running: s.running, generating: s.generating },
      save: s.save,
      refresh: s.refresh,
      // meta says who wrote it (provenance.js); Undo passes { restore } to put the old origin back.
      updateField: (field, value, meta = {}) => s.save(applyOrigin({ ...s.latest.current, [field]: value, updatedAt: new Date().toISOString() }, field, meta, OLLAMA_CONFIG.model)),
      saveHistory: (history) => s.save({ ...s.latest.current, copilotHistory: history }),
      // Comments (core/comments.js): the change function returns the project with only `comments` changed.
      commentsItem: () => s.latest.current,
      saveComments: (fn) => s.save(fn(s.latest.current)),
      run: s.run,
      cancelRun: s.cancelRun,
      navigate: (to, a) => goTo(to, a?.part ?? null),
      exportPdf: async () => {
        try { showToast({ severity: 'success', title: 'PDF saved', body: await downloadSprintPdf(s.latest.current) }) }
        catch (e) { showToast({ severity: 'error', title: 'The PDF could not be made', body: `${e?.message ?? e}` }); throw e }
      },
      startResearch: async (body) => { await apiStartResearch(s.latest.current.id, body); goTo('decide'); setTimeout(() => s.refresh(), 1500) },
      // Do it for me (Copilot update §4): the same Generate the Problem definition buttons use.
      typeField: (field, value) => s.editField(field, value, { by: 'ai' }),
      saveCopilot: (patch) => s.save({ ...s.latest.current, ...patch }),
      generateQuestions: () => generated('followUpQuestions', s.generateQuestions()),
      generateDiscovery: async (context) => {
        const base = s.latest.current
        // Every item a question, then every question answered, 20 per call (user, 2026-12-07).
        await s.rewriteQuestions()
        const r = await generated('problemDiscovery', s.generate('problemDiscovery', buildProblemDiscoveryBatches(s.latest.current ?? base, { context, numCtx: OLLAMA_CONFIG.numCtx })))
        if (r.ok) await s.save({ ...s.latest.current, problemDiscovery: `> ${DISCOVERY_NOTE}\n\n${s.latest.current.problemDiscovery}`, updatedAt: new Date().toISOString() })
        return r
      },
      generateIntentDiscovery: () => s.generateIntentDiscovery(),
      // Personas with their empathy maps, and journey maps, when the path has them (user, 2026-12-21).
      draftPeople: (opts) => draftPeople(s, opts),
      undoAgentChange: (entryId) => undoInProject(s.latest.current?.id, entryId),
      // Only after the person approved the web research decision point; the
      // same save the Decide checkbox makes. Copilot cannot propose this itself.
      enableResearchApproved: () => s.save({ ...s.latest.current, researchSettings: { ...(s.latest.current.researchSettings ?? {}), enabled: true, timeRange: s.latest.current.researchSettings?.timeRange ?? 'year' }, updatedAt: new Date().toISOString() }),
    })
  }, [item, phase, overview, s.running, s.generating]) // eslint-disable-line react-hooks/exhaustive-deps

  // Where content can stick below the sprint header (the Analyse stages
  // column): the header's bottom edge, kept current as it changes height.
  const headRef = useRef(null)
  useEffect(() => {
    const el = headRef.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const set = () => document.documentElement.style.setProperty('--pz-sprint-top', `${Math.round(el.getBoundingClientRect().height) + 16 + 16}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => ro.disconnect()
  })

  if (s.missing) {
    return (
      <div className="mx-auto mt-24 max-w-lg px-6 text-center" role="alert">
        <h1 className="mb-2 text-h2 text-heading">Project not found</h1>
        <p className="mb-6 text-body text-ink">It may have been deleted, or the PointZero server is not running.</p>
        <TextLink pzId="sprint.missing.ideas" href="/ideas" className="text-body">Go to your projects</TextLink>
      </div>
    )
  }
  if (!item) {
    return (
      <div className="w-full space-y-3 px-10 py-8" role="status" aria-label="Loading the project">
        <Skeleton className="h-8 w-80" /><Skeleton className="h-16 w-full" /><Skeleton className="h-64 w-full" />
      </div>
    )
  }

  // Understand a client has its own phases and header (Client Discovery D1).
  // Project buttons are 40 px with 14 px text (user, 2026-12-06).
  if (isClientProject(item)) return <ProjectContext.Provider value><ClientWorkspace s={s} headRef={headRef} /></ProjectContext.Provider>

  const verdict = itemVerdict(item)
  const states = phaseStates(item, { running: s.running })
  // The phase whose analysis stage is running shows a spinner on its tab (user, 2026-12-09).
  const busy = stageStates(item, { running: s.running }).filter((x) => x.state === 'running').map((x) => STAGE_HOME[x.key]?.[0]).filter(Boolean)
  // Asked but not answered: the Research bar says so instead of "Your answers are in" (user, 2026-12-09).
  // The same test that unlocks the analysis, so simulated and older answers count too.
  const noAnswers = interviewView(item).rows.length > 0 && !discoveryDone(item)
  const View = PHASE_VIEW[phase]

  function doNext() {
    const a = nba
    const stageHome = a.id === 'retry-failed' ? STAGE_HOME[stageStates(item).find(needsWork)?.key]?.[1] : null
    goTo(a.phase, stageHome ?? (a.id === 'run' || a.id === 'watch' ? 'pains' : a.id === 'gather-evidence' || a.id === 'set-disposition' ? 'decision' : null))
    if (a.id === 'write-problem') setTimeout(openProblemEditor, 60)
    else if (a.id === 'generate-questions') s.generateQuestions()
    else if (a.id === 'answer-questions') scrollTo('define-problem')
    else if (a.id === 'run') s.run()
    else if (a.id === 'retry-failed') {
      const broken = stageStates(item).filter(needsWork).map((x) => x.key)
      s.run({ only: broken })
    } else if (a.id === 'gather-evidence') scrollTo('decide-research')
    else if (a.id === 'generate-prd') s.generate('prdNotes', buildGeneratePRDPayload(item))
    else if (a.id === 'set-disposition') scrollTo('decide-disposition')
    else if (a.id === 'export') scrollTo('build-exports')
  }
  const headerKind = reviewing ? 'primary' : headerAction(nba, phase, item, params.get('part'))
  const nbaBusy = (nba.id === 'run' || nba.id === 'retry-failed') ? s.running : (nba.id === 'generate-questions' || nba.id === 'generate-prd') && !!s.generating

  const phaseList = shown.map((p) => ({ id: p, label: PHASE_LABELS[p] }))
  // The title row. The overview keeps Review, the PDF and Share: its stage cards carry
  // the counts (user, 2026-12-09, project stages mockup). Inside a stage the tools are back.
  const titleRow = (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <nav aria-label="Breadcrumb" className="flex">
          <Link to="/ideas" data-pz-id="sprint.breadcrumb.link" aria-label="Projects" title="All projects"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xs text-ink hover:bg-tray hover:text-primary">
            <LayoutGrid size={16} strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </nav>
        <EditableTitle pzId="sprint.title" value={projectName(item)} onSave={(t) => s.save(renameProject(s.latest.current, t))}
          className="min-w-[12rem] max-w-full flex-1 truncate text-h3 text-heading" />
        {/* The AI named it: the shared AI pill (user, 2026-12-03). */}
        {nameIsSuggested(item) && <AiPill label="Suggested name" detail="Named by the AI from the analysis. Rename it any time." />}
        <StatusChip status={s.running ? 'running' : item.status} />
        {verdict && <VerdictBadge verdict={verdict.verdict} title={verdict.rationale} />}
        {verdict && provisional(item) && <Chip icon={Hourglass} tone="provisional">Provisional</Chip>}
        {/* One Review for .0 and Claude: the Review modal, this project (user, 2026-12-04). */}
        {waiting > 0 && (
          <Button pzId="sprint.review" variant="secondary" size="sm" icon={ClipboardList} onClick={() => openReviewHub(id)}>Review ({waiting})</Button>
        )}
        {item.disposition?.value && <Chip>Decision: {DISPOSITION_LABEL[item.disposition.value]}</Chip>}
        {/* The Info registry, as in a client project (user, 2026-12-09: "where is the Info Registry?"). */}
        <OpenAssumptions item={item} goTo={goTo} save={(fn) => s.save(fn(s.latest.current))} />
        {/* The analysis is run from here, and each stage opens where its result is (user, 2026-12-08). */}
        {!overview && <AnalysisMenu s={s} phases={shown.map((p) => ({ id: p, label: PHASE_LABELS[p] }))} goTo={goTo} />}
        {!overview && <OutputsPanel s={s} onShow={goTo} />}
        <ReportButton item={item} latest={s.latest} onGo={goTo} openPhases={shown.filter((p) => states[p]?.state !== 'locked')} />
        <TeamBar projectId={id} members={team} onSave={saveTeamList} myPhase={reviewing || overview ? null : phase} />
      </div>
      {/* The analysis's concept name is offered, never applied (usability test, 2026-12-03). */}
      {nameSuggestion(item) && (
        <div data-pz-id="sprint.name.suggestion" className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-soft">
          <span>Suggested name from the analysis: <span className="font-semibold">{nameSuggestion(item)}</span></span>
          <Button pzId="sprint.name.use" variant="tertiary" size="sm" onClick={() => s.save(applySuggestedName(s.latest.current))}>Use this</Button>
          <Button pzId="sprint.name.keep" variant="tertiary" size="sm" onClick={() => s.save(keepOwnName(s.latest.current))}>Keep mine</Button>
        </div>
      )}
    </>
  )

  if (overview) {
    return (
      <TechFrame wide grid>
        <ProjectContext.Provider value>
          <ProjectOverview s={s} header={titleRow} notice={isPractice(item) ? <PracticeBanner /> : null} phases={phaseList} states={states} nextPhase={nba?.phase} members={team} saveMembers={saveTeamList} goTo={goTo} />
          {/* Add to path opens the Outputs panel's path editor (editPath.js). */}
          <OutputsPanel s={s} onShow={goTo} button={false} />
        </ProjectContext.Provider>
      </TechFrame>
    )
  }

  return (
    <TechFrame wide grid>
      {/* The honeycomb behind the top of the page (user, 2026-12-11: "add the patterns to the project pages"). */}
      <ProjectContext.Provider value>
      <div className="flex flex-col">
        <div ref={headRef} data-pz-project-head="" className="pz-project-head sticky top-4 z-20 bg-page shadow-raised">
          {/* The stages and their tabs are in the rail on the left (user, 2026-12-09, project stages). */}
          {/* One line (user, 2026-12-03: "streamline this header"): Projects, the
              name, its status, then Outputs and the PDF. The next step is not up
              here; it sits at the end of the phase, by the work it follows. */}
          {/* 24 px above the row and 24 px below it (16 + the 8 px gap) (user, 2026-12-03). */}
          {/* A white band (user, 2026-12-05: "reimagine the design"): Projects above
              the name, the status and outputs on the right; the phases are in the rail. */}
          {/* The mockup's header (user, 2026-12-05): the name on one row with its
              status and actions, the phases as tabs below it. */}
          <div className="flex w-full flex-col gap-2 px-10 pb-4 pt-4">
            {titleRow}
          </div>
        </div>

        {isPractice(item) && <PracticeBanner />}
        <WorkspaceBody regionRef={phaseRegion} regionLabel={reviewing ? 'Review' : `${PHASE_LABELS[phase]} phase`} eyebrow={reviewing ? null : stageOfPhase(phase)?.label ?? null}
          rail={<StageRail item={item} stages={projectStages(shown)} labels={PHASE_LABELS} phaseStates={states} phase={reviewing ? null : phase} part={params.get('part')}
            nextPhase={nba?.phase} busy={busy} onSelect={goTo} onOverview={toOverview} />}>
          {s.generateError && (
            <div role="alert" className="mb-5 flex items-start gap-3 rounded-md border border-drop-accent bg-drop-tint px-4 py-3">
              <AlertOctagon size={18} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-drop-accent" aria-hidden="true" />
              <div className="flex flex-1 flex-col gap-2 text-body text-ink">
                <div>
                  <p className="font-medium">Generation failed</p>
                  <p>{s.generateError.message} Check that Ollama is running and a model is installed, then try again.</p>
                </div>
                {/* Never a dead end (user, 2026-12-08): the model is set in Settings, and the same step can run again. */}
                <div className="flex flex-wrap gap-2">
                  {RETRY[s.generateError.field] && (
                    <Button pzId="sprint.error.retry" variant="secondary" size="sm" icon={RotateCcw} disabled={!!s.generating || s.running}
                      onClick={() => { const f = s.generateError.field; s.clearGenerateError(); RETRY[f](s) }}>Try again</Button>
                  )}
                  <Button pzId="sprint.error.settings" variant="tertiary" size="sm" icon={Settings} to="/settings">Open Settings</Button>
                </div>
              </div>
              <Button pzId="sprint.error.dismiss" variant="tertiary" size="icon" icon={X} aria-label="Dismiss" onClick={s.clearGenerateError} />
            </div>
          )}
          {reviewing ? <ReviewView s={s} /> : <InRail.Provider value><View s={s} next={headerKind === 'none' ? nba.id : null} /></InRail.Provider>}
          {/* The next step, at the end of the phase's work (user, 2026-12-03: it was in
              the header, away from where it applies). Not shown when the phase already
              has that action on screen. */}
          {/* Problem definition always ends on the way forward (user, 2026-12-03: "How would the user
              know when to move to the next screen?"): Continue to Analyse, locked with the
              reason until there are answers. */}
          {!reviewing && phase === 'frame' ? (
            <>
              <div aria-hidden="true" className="h-8" />
              <StickyActionBar full>
                <div className="flex flex-wrap items-center justify-end gap-3">
                  {/* Problem definition comes right after Define (user, 2026-12-09). */}
                  <span className="text-caption font-normal text-ink-soft" id="frame-next-reason">
                    {states.frame?.state === 'done' ? 'Next, the problem and its pain points in Problem definition.' : 'Say what you want to do first.'}
                  </span>
                  <Button pzId="frame.continue" variant="primary" iconRight={ArrowRight} onClick={() => goTo('define', 'problem')} aria-describedby="frame-next-reason">
                    Continue to Problem definition
                  </Button>
                </div>
              </StickyActionBar>
            </>
          ) : !reviewing && phase === 'research' ? (
            <>
              <div aria-hidden="true" className="h-8" />
              <StickyActionBar full>
                <div className="flex flex-wrap items-center justify-end gap-3">
                  {/* Research comes after Problem definition (user, 2026-12-09): with answers in, the
                      framing runs back in Problem definition; once it is framed, Ideate is next. */}
                  <span className="text-caption font-normal text-ink-soft" id="define-next-reason">
                    {states.analyse?.state === 'locked'
                      ? `The analysis ${states.analyse.note.replace(/^Runs/, 'runs')}. One answer is enough.`
                      : noAnswers
                        ? 'No answers yet. The analysis reads what people tell you, so answer at least one question.'
                        : states.define?.state !== 'done'
                        ? 'Your answers are in. Next, frame the problem and its pain points in Problem definition.'
                        : states.ideate?.state === 'locked' ? `${states.ideate.note}.` : 'Next, the solution concepts in Ideate.'}
                  </span>
                  {/* The answers it waits for are one click away (user, 2026-12-08: never a dead end). */}
                  {states.analyse?.state === 'locked' || noAnswers ? (
                    <Button pzId="define.continue.interview" variant="primary" onClick={showInterview}>Go to User interview</Button>
                  ) : states.define?.state !== 'done' ? (
                    <Button pzId="define.continue" variant="primary" icon={ArrowLeft} onClick={() => goTo('define', 'problem')} aria-describedby="define-next-reason">
                      Back to Problem definition
                    </Button>
                  ) : (
                    <Button pzId="research.continue" variant="primary" iconRight={ArrowRight} onClick={() => goTo('ideate', 'concepts')}
                      disabled={states.ideate?.state === 'locked'} aria-describedby="define-next-reason">
                      Continue to Ideate
                    </Button>
                  )}
                </div>
              </StickyActionBar>
            </>
          ) : !reviewing && phase === 'define' && !['run', 'watch', 'retry-failed'].includes(nba.id) ? (
            <>
              <div aria-hidden="true" className="h-8" />
              <StickyActionBar full>
                <div className="flex flex-wrap items-center justify-end gap-3">
                  {/* Research is next in the order (user, 2026-12-09); the framing waits for its answers. */}
                  <span className="text-caption font-normal text-ink-soft" id="problem-next-reason">
                    {states.analyse?.state === 'locked'
                      ? 'The problem framing reads your interview answers. Next, the user interview in Research.'
                      : 'Next, the people and the market in Research.'}
                  </span>
                  <Button pzId="problem.continue" variant="primary" iconRight={ArrowRight} onClick={() => goTo('research', 'interview')} aria-describedby="problem-next-reason">
                    Continue to Research
                  </Button>
                </div>
              </StickyActionBar>
            </>
          ) : headerKind !== 'none' && (
            <>
              <div aria-hidden="true" className="h-8" />
              <StickyActionBar full>
                <div className="flex flex-wrap items-center justify-end gap-3">
                  <span className="text-caption font-normal text-ink-soft" id="nba-reason">{nba.reason}</span>
                  <Button pzId="sprint.next-best-action" variant={headerKind} iconRight={ArrowRight} onClick={doNext} disabled={nbaBusy} aria-describedby="nba-reason">
                    {nba.label}
                  </Button>
                </div>
              </StickyActionBar>
            </>
          )}
          <PresenceLayer members={team} myPhase={reviewing ? null : phase} openPhases={shown.filter((p) => states[p]?.state !== 'locked')} goTo={goTo} regionRef={phaseRegion} projectId={id} />
          <StageInvite stage={inviting} projectId={id} members={team} onSave={saveTeamList} onClose={() => setInviting(null)} />
          <FlagDialog s={s} onFlagged={(r) => setParams((cur) => { const n = new URLSearchParams(cur); n.set('view', 'review'); n.set('item', r.id); return n })} />
        </WorkspaceBody>
      </div>
      </ProjectContext.Provider>
    </TechFrame>
  )
}
