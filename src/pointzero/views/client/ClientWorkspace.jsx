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
import { useEffect, useRef } from 'react'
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
import { PhaseTabs, WorkspaceBody } from '../sprint/parts.jsx'
import ReviewView from '../review/ReviewView.jsx'
import { setCopilotHost } from '../../core/copilot/host.js'
import { pendingCount } from '../../core/review.js'
import { trackerSummary, projectTitle, maskItem, aliasOf } from '../../core/clientDiscovery.js'
import { readiness } from '../../core/hypotheses.js'
import { nextClientAction } from '../../core/clientFlow.js'
import { businessSummary, intentMap, pendingByPhase, accepted } from '../../core/discovery.js'
import { researchSummary } from '../../core/journeys.js'
import FramePhase from './FramePhase.jsx'
import ValidatePhase from './ValidatePhase.jsx'
import BusinessPhase from './BusinessPhase.jsx'
import UsersPhase from './UsersPhase.jsx'
import ResearchPhase from './ResearchPhase.jsx'
import { focusIntake } from './focusIntake.js'
import ReportButton from '../sprint/ReportButton.jsx'
import OutputsPanel from '../path/OutputsPanel.jsx'
import { downloadSprintPdf } from '../sprint/downloads.js'
import { showToast } from '../../ui/toastStore.js'
import TeamBar, { PhaseTeam } from '../team/TeamBar.jsx'
import PresenceLayer from '../team/PresenceLayer.jsx'
import OpenAssumptions from './OpenAssumptions.jsx'
import ClientRunBar from './ClientRunBar.jsx'
import { useClientRun } from './useClientRun.js'
import { useTeam } from '../team/presence.js'
import { clientPhases, IDEA_KEYS } from '../../core/clientIdea.js'
import { phaseStates as ideaPhaseStates } from '../../core/sprintFlow.js'
import DefinePhase from '../sprint/DefinePhase.jsx'
import AnalysePhase from '../sprint/AnalysePhase.jsx'
import DecidePhase from '../sprint/DecidePhase.jsx'
import BuildPhase from '../sprint/BuildPhase.jsx'

// Problem definition, Analyse, Decide and Build are tabs on every client project (core/clientIdea.js, user 2026-12-07).
const PHASE_VIEW = { frame: FramePhase, business: BusinessPhase, users: UsersPhase, research: ResearchPhase, validate: ValidatePhase, define: DefinePhase, analyse: AnalysePhase, decide: DecidePhase, build: BuildPhase }

/** Each phase's state on the stepper. */
function phaseStates(item, current, running) {
  const t = trackerSummary(item)
  const r = readiness(item)
  const b = businessSummary(item)
  const m = intentMap(item)
  const pend = pendingByPhase(item)
  const rs = researchSummary(item)
  const personas = accepted(item, 'personas').length
  const researchBits = [rs.journeys && `${rs.journeys} ${rs.journeys === 1 ? 'journey' : 'journeys'}`, rs.findings && `${rs.findings} ${rs.findings === 1 ? 'finding' : 'findings'}`, rs.questions && `${rs.questions} ${rs.questions === 1 ? 'question' : 'questions'}`].filter(Boolean)
  const review = (n) => (n ? `, ${n} to review` : '')
  const note = {
    frame: `${t.completeness}% known`,
    business: b.total || personas || pend.business ? `${b.total} ${b.total === 1 ? 'entry' : 'entries'}${personas ? `, ${personas} ${personas === 1 ? 'persona' : 'personas'}` : ''}${review(pend.business)}` : 'Not started',
    users: m.counts.intents || pend.users ? `${m.counts.intents} ${m.counts.intents === 1 ? 'intent' : 'intents'}, ${m.counts.gaps} ${m.counts.gaps === 1 ? 'gap' : 'gaps'}${review(pend.users)}` : 'Not started',
    research: researchBits.length || pend.research ? `${researchBits.join(', ') || 'Drafts only'}${review(pend.research)}` : 'Not started',
    validate: r.total || r.pending ? `${r.total} ${r.total === 1 ? 'hypothesis' : 'hypotheses'}${review(r.pending)}` : 'Not started',
  }
  const done = { frame: t.completeness >= 100, business: false, users: false, research: false, validate: false }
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
  const [params, setParams] = useSearchParams()
  const requested = params.get('phase')
  const reviewing = params.get('view') === 'review'
  const phases = clientPhases(item)
  const PHASE_KEYS = phases.map((p) => p.key)
  const states = phaseStates(item, requested, s.running)
  // A locked phase cannot be opened, even from a link (as on idea projects).
  const phase = PHASE_KEYS.includes(requested) && states[requested]?.state !== 'locked' ? requested : 'frame'
  const goTo = (p) => setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', p); n.delete('view'); return n })
  const openReview = () => setParams((cur) => { const n = new URLSearchParams(cur); n.set('view', 'review'); return n })
  // Another phase starts at the top of the page (usability test, 2026-12-03); see SprintWorkspace.
  const phaseRegion = useRef(null)
  // The page column's width, for full-width blocks (base.css .pz-bleed).
  const pageRef = useRef(null)
  usePageWidth(pageRef)
  useArrival(reviewing ? 'review' : phase, { target: phaseRegion, keepFocusOutside: phaseRegion, message: () => (reviewing ? 'Review' : `${phases.find((p) => p.key === phase)?.label} phase`) })
  const nba = nextClientAction(item)
  // Every output on the path, drafted in one process from the start (user, 2026-12-07).
  const run = useClientRun(s)
  const alias = aliasOf(item)
  const pending = pendingCount(item)
  // One primary, no button twice (PZ-UX-011): where this screen has the step's own button, the header gives only the reason.
  const headerButton = nba && !(reviewing === false && nba.onScreen === phase)

  // Copilot sees the project only as a masked copy; it has no idea actions here.
  useEffect(() => setCopilotHost({
    kind: 'client',
    item: maskItem(item),
    phase,
    latest: () => maskItem(s.latest.current),
    env: {},
    navigate: (to) => (PHASE_KEYS.includes(to) ? goTo(to) : undefined),
    // /export and Export the PDF: the client report, masked like the rest (UX review G4).
    exportPdf: async () => {
      try { showToast({ severity: 'success', title: 'Report saved', body: await downloadSprintPdf(s.latest.current) }) }
      catch (e) { showToast({ severity: 'error', title: 'The PDF could not be made', body: `${e?.message ?? e} Use Report, then Markdown.` }); throw e }
    },
  }), [item, phase]) // eslint-disable-line react-hooks/exhaustive-deps

  function doNext() {
    // A draft step starts drafting in its phase, not only opens it (usability test, 2026-12-03).
    if (nba.id?.startsWith('draft')) requestDraft(nba.id)
    goTo(nba.phase)
    if (nba.field) setTimeout(() => focusIntake(nba.field), 60)
  }

  const current = phases.find((p) => p.key === phase)
  const title = projectTitle(item)
  const View = PHASE_VIEW[phase]

  return (
    <div ref={pageRef} className="flex flex-col">
      <div ref={headRef} className="sticky top-4 z-20 bg-page shadow-raised">
        <div className="flex w-full flex-col gap-2 px-10 pt-4">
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
              <Button pzId="sprint.review" variant="secondary" size="sm" icon={ClipboardList} onClick={openReview}>Review ({pending})</Button>
            )}
            <OpenAssumptions item={item} goTo={goTo} save={(fn) => s.save(fn(s.latest.current))} />
            <OutputsPanel s={s} onShow={goTo} onStart={(row) => { if (START_DRAFT[row.key]) requestDraft(START_DRAFT[row.key]); goTo(row.home) }} onRegenerate={phases.some((p) => p.key === 'analyse') ? (ref) => { goTo('analyse'); s.run({ only: [ref] }) } : null} />
            <ReportButton item={item} latest={s.latest} />
            <TeamBar projectId={item.id} members={team} onSave={saveTeamList} myPhase={reviewing ? null : phase} />
          </div>
        </div>
        <div className="px-10 pb-3 pt-4">
          <PhaseTabs phases={phases.map((p) => ({ id: p.key, label: p.label }))} states={phaseStates(item, phase, s.running)} current={reviewing ? null : phase} onSelect={goTo}
            extra={(p) => <PhaseTeam members={team} phase={p} />} />
        </div>
      </div>

      {isPractice(item) && <PracticeBanner client />}
      <ClientRunBar run={run} onReview={openReview} goTo={(p, draft) => { if (draft) requestDraft(draft); goTo(p) }} />
      <WorkspaceBody regionRef={phaseRegion} regionLabel={reviewing ? 'Review' : `${current.label} phase`}>
        {/* The simulated teammates you invited: their cursors and where they are (user, 2026-12-06: as on idea projects). */}
        <PresenceLayer members={team} myPhase={reviewing ? null : phase} openPhases={PHASE_KEYS} goTo={goTo} regionRef={phaseRegion} projectId={item.id} />
        {reviewing ? <ReviewView s={s} /> : View ? <View s={s} next={headerButton ? null : nba?.id} /> : (
          <EmptyState icon={Lock} title={current.label}>
            {`${current.purpose} This phase comes in a later update of PointZero. What you record in Define and the register now will be used by it.`}
          </EmptyState>
        )}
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
