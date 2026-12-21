// src/pointzero/views/client/ClientWorkspace.jsx — one Understand a client
// project (Client Discovery update §3, CD-2): a sticky header (title, kind,
// next step), the five-phase stepper, and the current phase. Same layout as
// an idea project's workspace, so both kinds are learned once (UX-2, UX-8).
//
// Built so far: Define (D1), the business and intents phases (D3) and the
// hypothesis register in phase 5 (D2). Phase 4 says what it will hold and
// that it comes in a later update.
// Copilot gets a masked copy of the project (CD-14) and cannot run idea
// actions here (its host kind is 'client'). Drafted hypotheses also wait in
// Review, the same queue an idea project uses (CD-20).

import { intentsOf, intentsLabel } from '../../core/intents.js'
import { useEffect, useRef, useState } from 'react'
import { requestDraft } from './requestedDraft.js'

/**
 * What Start on a Not started output begins in its phase (user, 2026-12-07:
 * "nothing there starts the process"): the phase's own draft, or, where the
 * draft needs something from you first, the place to give it.
 */
const START_DRAFT = {
  businessModel: 'draft-business', operations: 'draft-business', stakeholders: 'draft-business',
  intents: 'draft-intents', valueProp: 'draft-value', personas: 'draft-personas', empathyMap: 'draft-personas',
  journey: 'draft-journey', usability: 'start-heuristics', researchPlan: 'draft-questions', register: 'draft',
}
import { useArrival } from '../../ui/arrival.js'
import { usePageWidth } from '../../ui/fullBleed.js'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, Building2, ClipboardList, EyeOff, LayoutGrid, Lock } from 'lucide-react'
import { isPractice } from '../../core/practice.js'
import PracticeBanner from '../../ui/PracticeBanner.jsx'
import StickyActionBar from '../../ui/StickyActionBar.jsx'
import EditableTitle from '../../ui/EditableTitle.jsx'
import { renameProject } from '../../core/projectName.js'
import Button from '../../design/components/Button.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { EmptyState } from '../../design/components/Misc.jsx'
import { WorkspaceBody } from '../sprint/parts.jsx'
import ReviewView from '../review/ReviewView.jsx'
import { setCopilotHost } from '../../core/copilot/host.js'
import { openReview as openReviewHub, setReviewHost } from '../review/reviewHubStore.js'
import { applyOrigin } from '../../core/provenance.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { pendingCount } from '../../core/review.js'
import { trackerSummary, projectTitle, maskItem, aliasOf } from '../../core/clientDiscovery.js'
import { readiness } from '../../core/hypotheses.js'
import { nextClientAction } from '../../core/clientFlow.js'
import { businessSummary, intentMap, pendingByPhase, accepted } from '../../core/discovery.js'
import { researchSummary } from '../../core/journeys.js'
import FramePhase from './FramePhase.jsx'
import ValidatePhase from './ValidatePhase.jsx'
import BusinessPhase from './BusinessPhase.jsx'
import ClientResearchPhase, { ClientDefinePhase } from './ClientResearchPhase.jsx'
import { focusIntake } from './focusIntake.js'
import ReportButton from '../sprint/ReportButton.jsx'
import OutputsPanel from '../path/OutputsPanel.jsx'
import { downloadSprintPdf } from '../sprint/downloads.js'
import { showToast } from '../../ui/toastStore.js'
import TeamBar from '../team/TeamBar.jsx'
import ProjectOverview from '../project/ProjectOverview.jsx'
import StageRail from '../project/StageRail.jsx'
import StageInvite from '../project/StageInvite.jsx'
import { InRail } from '../sprint/railContext.js'
import { projectStages, stageOfPhase } from '../../core/stages.js'
import PresenceLayer from '../team/PresenceLayer.jsx'
import OpenAssumptions from './OpenAssumptions.jsx'
import ClientRunBar from './ClientRunBar.jsx'
import { useClientRun } from './useClientRun.js'
import { useTeam } from '../team/presence.js'
import { useClaudeGuard, useProjectFiles } from '../team/claudeHooks.js'
import { clientPhases, IDEA_KEYS } from '../../core/clientIdea.js'
import { phaseStates as ideaPhaseStates, stageStates } from '../../core/sprintFlow.js'
import AnalysisMenu from '../sprint/AnalysePhase.jsx'
import IdeatePhase from '../sprint/IdeatePhase.jsx'
import { STAGE_HOME, LEGACY_PHASE } from '../../core/navigation.js'
import DecidePhase from '../sprint/DecidePhase.jsx'
import BuildPhase from '../sprint/BuildPhase.jsx'

// The discovery and ideation process (user, 2026-12-08): Define, Business context, Research,
// Problem definition, Ideate, the hypotheses, Decide and Build, each on the path that needs it.
const PHASE_VIEW = { frame: FramePhase, business: BusinessPhase, research: ClientResearchPhase, define: ClientDefinePhase, ideate: IdeatePhase, validate: ValidatePhase, decide: DecidePhase, build: BuildPhase }

/** Each phase's state on the stepper. */
function phaseStates(item, current, running) {
  const t = trackerSummary(item)
  const r = readiness(item)
  const b = businessSummary(item)
  const m = intentMap(item)
  const pend = pendingByPhase(item)
  const rs = researchSummary(item)
  const personas = accepted(item, 'personas').length
  const n = (k, one, many) => (k ? `${k} ${k === 1 ? one : many}` : null)
  // Research is about the people (user, 2026-12-08): personas, intents and the experience review.
  const researchBits = [n(personas, 'persona', 'personas'), n(m.counts.intents, 'intent', 'intents'), n(m.counts.gaps, 'gap', 'gaps'), n(rs.findings, 'finding', 'findings')].filter(Boolean)
  const review = (n) => (n ? `, ${n} to review` : '')
  const note = {
    frame: `${t.completeness}% known`,
    business: b.total || pend.business ? `${b.total} ${b.total === 1 ? 'entry' : 'entries'}${review(pend.business)}` : 'Not started',
    research: researchBits.length || pend.research ? `${researchBits.join(', ') || 'Drafts only'}${review(pend.research)}` : 'Not started',
    validate: r.total || r.pending ? `${r.total} ${r.total === 1 ? 'hypothesis' : 'hypotheses'}${review(r.pending)}` : 'Not started',
  }
  const done = { frame: t.completeness >= 100, business: false, research: false, validate: false }
  const idea = ideaPhaseStates(item, { running })
  return Object.fromEntries(clientPhases(item).map((p) => [p.key, IDEA_KEYS.includes(p.key)
    ? (idea[p.key].state === 'open' && current === p.key ? { ...idea[p.key], state: 'current' } : idea[p.key])
    : p.ready
      ? { state: done[p.key] ? 'done' : current === p.key ? 'current' : 'open', note: note[p.key] }
      : { state: 'locked', note: 'In a later update' }]))
}

export default function ClientWorkspace({ s, headRef }) {
  const { item } = s
  // Share and the team, as on every project (user, 2026-12-06: "Where is the dark share button?").
  const [team, saveTeamList] = useTeam(item.id)
  // Claude is dropped while Anonymize is off and the protection is on (user, 2026-12-20).
  useClaudeGuard(item, team, saveTeamList)
  const files = useProjectFiles(item.id)
  const [params, setParams] = useSearchParams()
  // Old links (Analyze's result tabs, Intent discovery) open where those are now.
  const legacy = LEGACY_PHASE[params.get('phase')]
  useEffect(() => {
    if (!legacy) return
    const [ph, part] = legacy[params.get('tab') ?? ''] ?? legacy['']
    setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', ph); n.set('part', part); n.delete('tab'); return n }, { replace: true })
  }, [legacy, params, setParams])
  const requested = params.get('phase')
  const reviewing = params.get('view') === 'review'
  // A project opens on its overview (user, 2026-12-09: the stage cards); a tab is in the address.
  const overview = !requested && !reviewing && !legacy
  const toOverview = () => setParams(new URLSearchParams())
  const [inviting, setInviting] = useState(null)
  const phases = clientPhases(item)
  const PHASE_KEYS = phases.map((p) => p.key)
  const states = phaseStates(item, requested, s.running)
  // The phase whose analysis stage is running shows a spinner on its tab (user, 2026-12-09).
  const busy = stageStates(item, { running: s.running }).filter((x) => x.state === 'running').map((x) => STAGE_HOME[x.key]?.[0]).filter(Boolean)
  // A locked phase cannot be opened, even from a link (as on idea projects).
  const phase = PHASE_KEYS.includes(requested) && states[requested]?.state !== 'locked' ? requested : 'frame'
  // A tab, and optionally its sub-tab (core/navigation.js).
  // extra: more address parameters, such as view=review or add=<type> (2026-12-10).
  const goTo = (p, part = null, extra = null) => setParams((cur) => {
    const n = new URLSearchParams(cur); n.set('phase', p); n.delete('view')
    if (part) n.set('part', part); else if (cur.get('phase') !== p) n.delete('part')
    for (const [k, v] of Object.entries(extra ?? {})) n.set(k, v)
    return n
  })
  const openReview = () => setParams((cur) => { const n = new URLSearchParams(cur); n.set('view', 'review'); return n })
  // Another phase starts at the top of the page (usability test, 2026-12-03); see SprintWorkspace.
  const phaseRegion = useRef(null)
  // The page column's width, for full-width blocks (base.css .pz-bleed).
  const pageRef = useRef(null)
  usePageWidth(pageRef)
  useArrival(overview ? 'overview' : reviewing ? 'review' : phase, { target: phaseRegion, keepFocusOutside: phaseRegion, message: () => (overview ? 'Project overview' : reviewing ? 'Review' : `${phases.find((p) => p.key === phase)?.label} phase`) })
  const nba = nextClientAction(item)
  // Every output on the path, drafted in one process from the start (user, 2026-12-07).
  const run = useClientRun(s)
  const alias = aliasOf(item)
  const pending = pendingCount(item)
  // One primary, no button twice (PZ-UX-011): where this screen has the step's own button, the header gives only the reason.
  const headerButton = nba && !(reviewing === false && nba.onScreen === phase)

  // .0 sees the project only as a masked copy; it has no idea actions here.
  // It may draft the problem statement or title, which you apply (user,
  // 2026-12-09). Only that field is written onto the real project, with the
  // client's name put back for the alias; Undo restores your exact text.
  // The Review modal works on this project's live copy, as in an idea project.
  useEffect(() => {
    setReviewHost({ projectId: item.id, latest: () => s.latest.current, save: s.save })
    return () => setReviewHost(null)
  }, [item.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const lastApply = useRef(null)
  const applyDraft = (field, value, meta = {}) => {
    if (field !== 'problemStatement' && field !== 'title') return undefined
    const real = s.latest.current
    const alias = aliasOf(real)
    const name = real.clientProfile?.clientName
    const was = lastApply.current
    const text = was && was.field === field && value === was.masked
      ? was.original
      : alias && name ? String(value).split(alias).join(name) : value
    lastApply.current = { field, masked: maskItem(real)[field], original: real[field] }
    return s.save(applyOrigin({ ...real, [field]: text, updatedAt: new Date().toISOString() }, field, meta, OLLAMA_CONFIG.model))
  }
  useEffect(() => setCopilotHost({
    kind: 'client',
    item: maskItem(item),
    phase,
    latest: () => maskItem(s.latest.current),
    env: {},
    updateField: applyDraft,
    // Comments are kept on the real project (not the masked copy); only `comments` changes.
    commentsItem: () => s.latest.current,
    saveComments: (fn) => s.save(fn(s.latest.current)),
    navigate: (to, a) => (PHASE_KEYS.includes(to) ? goTo(to, a?.part ?? null) : undefined),
    // /export and Export the PDF: the client report, masked like the rest (UX review G4).
    exportPdf: async () => {
      try { showToast({ severity: 'success', title: 'Report saved', body: await downloadSprintPdf(s.latest.current) }) }
      catch (e) { showToast({ severity: 'error', title: 'The PDF could not be made', body: `${e?.message ?? e} Use Report, then Markdown.` }); throw e }
    },
  }), [item, phase]) // eslint-disable-line react-hooks/exhaustive-deps

  function doNext() {
    // A draft step starts drafting in its phase, not only opens it (usability test, 2026-12-03).
    if (nba.id?.startsWith('draft')) requestDraft(nba.id)
    goTo(nba.phase, nba.part ?? null)
    if (nba.field) setTimeout(() => focusIntake(nba.field), 60)
  }

  const current = phases.find((p) => p.key === phase)
  const title = projectTitle(item)
  const View = PHASE_VIEW[phase]

  const labels = Object.fromEntries(phases.map((p) => [p.key, p.label]))
  const phaseList = phases.map((p) => ({ id: p.key, label: p.label }))
  const startRow = (row) => { if (START_DRAFT[row.key]) requestDraft(START_DRAFT[row.key]); goTo(row.home, row.part) }
  // The title row. The overview keeps Review, the assumptions, the PDF and Share: its
  // stage cards carry the counts (user, 2026-12-09, project stages). Inside a stage the tools are back.
  const titleRow = (
    <div className="flex flex-wrap items-center gap-3">
      <nav aria-label="Breadcrumb" className="flex">
        <Link to="/ideas" data-pz-id="sprint.breadcrumb.link" aria-label="Projects" title="All projects"
          className="inline-flex h-8 w-8 items-center justify-center rounded-xs text-ink hover:bg-tray hover:text-primary">
          <LayoutGrid size={16} strokeWidth={1.75} aria-hidden="true" />
        </Link>
      </nav>
      <EditableTitle pzId="client.title" value={title} onSave={(t) => s.save(renameProject(s.latest.current, t))}
        className="line-clamp-2 min-w-[12rem] flex-1 text-h3 text-heading" />
      <Chip icon={Building2} tone="primary">{intentsLabel(intentsOf(item))}</Chip>
      {alias && <span title={`The client's name is replaced by "${alias}" in prompts, reports and file names.`}><Chip icon={EyeOff}>Anonymized</Chip></span>}
      {pending > 0 && !reviewing && (
        <Button pzId="sprint.review" variant="secondary" size="sm" icon={ClipboardList} aria-haspopup="dialog" onClick={() => openReviewHub(item.id)}>Review ({pending})</Button>
      )}
      <OpenAssumptions item={item} goTo={goTo} save={(fn) => s.save(fn(s.latest.current))} />
      {/* The analysis, when the path has it: run it here, each stage opens where its result is (user, 2026-12-08). */}
      {!overview && <AnalysisMenu s={s} phases={phaseList} goTo={goTo} />}
      {!overview && <OutputsPanel s={s} onShow={goTo} onStart={startRow} />}
      <ReportButton item={item} latest={s.latest} />
      <TeamBar projectId={item.id} members={team} onSave={saveTeamList} myPhase={reviewing || overview ? null : phase}
        item={item} files={files} onTurnOnAnonymize={() => setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', 'frame'); n.delete('view'); n.delete('part'); n.delete('file'); n.set('focus', 'anonymize'); return n })} />
    </div>
  )

  if (overview) {
    return (
      <div ref={pageRef} className="flex flex-col">
        <ProjectOverview s={s} header={titleRow} phases={phaseList} states={states} nextPhase={nba?.phase} members={team} saveMembers={saveTeamList} goTo={goTo}
          notice={<>{isPractice(item) && <PracticeBanner client />}<ClientRunBar run={run} onReview={openReview} goTo={(p, draft, part) => { if (draft) requestDraft(draft); goTo(p, part) }} /></>} />
        {/* Add to path opens the Outputs panel's path editor (editPath.js). */}
        <OutputsPanel s={s} onShow={goTo} onStart={startRow} button={false} />
      </div>
    )
  }

  return (
    <div ref={pageRef} className="flex flex-col">
      <div ref={headRef} data-pz-project-head="" className="pz-project-head sticky top-4 z-20 bg-page shadow-raised">
        {/* The stages and their tabs are in the rail on the left (user, 2026-12-09, project stages). */}
        <div className="flex w-full flex-col gap-2 px-10 pb-4 pt-4">
          {titleRow}
        </div>
      </div>

      {isPractice(item) && <PracticeBanner client />}
      <ClientRunBar run={run} onReview={openReview} goTo={(p, draft, part) => { if (draft) requestDraft(draft); goTo(p, part) }} />
      <WorkspaceBody regionRef={phaseRegion} regionLabel={reviewing ? 'Review' : `${current.label} phase`} eyebrow={reviewing ? null : stageOfPhase(phase)?.label ?? null}
        rail={<StageRail item={item} stages={projectStages(PHASE_KEYS)} labels={labels} phaseStates={states} phase={reviewing ? null : phase} part={params.get('part')}
          nextPhase={nba?.phase} busy={busy} onSelect={goTo} onOverview={toOverview} />}>
        {/* The simulated teammates you invited: their cursors and where they are (user, 2026-12-06: as on idea projects). */}
        <PresenceLayer members={team} myPhase={reviewing ? null : phase} openPhases={PHASE_KEYS} goTo={goTo} regionRef={phaseRegion} projectId={item.id} item={item} files={files} />
        {reviewing ? <ReviewView s={s} /> : View ? <InRail.Provider value><View s={s} next={headerButton ? null : nba?.id} /></InRail.Provider> : (
          <EmptyState icon={Lock} title={current.label}
            action={<Button pzId="client.future.to-define" variant="secondary" iconRight={ArrowRight} onClick={() => goTo('frame')}>Go to Define</Button>}>
            {`${current.purpose} This phase comes in a later update of PointZero. What you record in Define and the register now will be used by it.`}
          </EmptyState>
        )}
        <StageInvite stage={inviting} projectId={item.id} members={team} onSave={saveTeamList} onClose={() => setInviting(null)} />
        {/* The next step in the fixed bar above the footer, as on the questions (user, 2026-12-04: it was in the header). */}
        {headerButton && (
          <>
            <div aria-hidden="true" className="h-8" />
            <StickyActionBar>
              <div className="flex flex-wrap items-center justify-end gap-3">
                <span className="text-caption font-normal text-ink-soft" id="client-nba-reason">{nba.reason}</span>
                <Button pzId="client.next-step" variant={!reviewing && nba.phase === phase ? 'dark' : 'primary'} iconRight={ArrowRight} aria-describedby="client-nba-reason" onClick={doNext}>
                  {nba.label}
                </Button>
              </div>
            </StickyActionBar>
          </>
        )}
      </WorkspaceBody>
    </div>
  )
}
