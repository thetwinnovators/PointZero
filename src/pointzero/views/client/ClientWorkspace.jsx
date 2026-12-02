// src/pointzero/views/client/ClientWorkspace.jsx — one Understand a client
// project (Client Discovery update §3, CD-2): a sticky header (title, kind,
// next step), the five-phase stepper, and the current phase. Same layout as
// an idea project's workspace, so both kinds are learned once (UX-2, UX-8).
//
// D1 builds Frame; the other four phases say what they will hold and that
// they come in a later update. Copilot gets a masked copy of the project
// (CD-14) and cannot run idea actions here (its host kind is 'client').

import { useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, Building2, ChevronRight, EyeOff, Lock } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { EmptyState } from '../../design/components/Misc.jsx'
import { Stepper } from '../sprint/parts.jsx'
import { setCopilotHost } from '../../core/copilot/host.js'
import { CD_PHASES, MODES, trackerSummary, projectTitle, maskItem, aliasOf, nextClientAction } from '../../core/clientDiscovery.js'
import FramePhase from './FramePhase.jsx'
import { focusIntake } from './focusIntake.js'

const PHASE_KEYS = CD_PHASES.map((p) => p.key)

/** Each phase's state on the stepper. Only Frame is built so far. */
function phaseStates(item, current) {
  const t = trackerSummary(item)
  return Object.fromEntries(CD_PHASES.map((p) => [p.key, p.ready
    ? { state: t.completeness >= 100 ? 'done' : current === p.key ? 'current' : 'open', note: `${t.completeness}% known` }
    : { state: 'locked', note: 'In a later update' }]))
}

export default function ClientWorkspace({ s, headRef }) {
  const { item } = s
  const [params, setParams] = useSearchParams()
  const requested = params.get('phase')
  const phase = PHASE_KEYS.includes(requested) ? requested : 'frame'
  const goTo = (p) => setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', p); return n })
  const nba = nextClientAction(item)
  const alias = aliasOf(item)

  // Copilot sees the project only as a masked copy; it has no idea actions here.
  useEffect(() => setCopilotHost({
    kind: 'client',
    item: maskItem(item),
    phase,
    latest: () => maskItem(s.latest.current),
    env: {},
    navigate: (to) => (PHASE_KEYS.includes(to) ? goTo(to) : undefined),
  }), [item, phase]) // eslint-disable-line react-hooks/exhaustive-deps

  const current = CD_PHASES.find((p) => p.key === phase)
  const title = projectTitle(item)

  return (
    <div className="flex flex-col">
      <div ref={headRef} className="sticky top-14 z-20 border-b border-line bg-page">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-3 px-6 pt-3">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-caption text-ink">
            <Link to="/ideas" data-pz-id="sprint.breadcrumb.link" className="text-primary hover:underline">Projects</Link>
            <ChevronRight size={12} strokeWidth={1.5} aria-hidden="true" />
            <span aria-current="page" className="truncate">{title}</span>
          </nav>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="line-clamp-2 min-w-[12rem] flex-1 text-h2 text-ink" title={title}>{title}</h1>
            <Chip icon={Building2} tone="primary">{MODES.client_discovery.title}</Chip>
            {alias && <span title={`The client's name is replaced by "${alias}" in prompts, reports and file names.`}><Chip icon={EyeOff}>Anonymized</Chip></span>}
            {nba && (
              <div className="flex items-center gap-2">
                <span className="hidden text-caption font-normal text-ink lg:inline" id="client-nba-reason">{nba.reason}</span>
                <Button pzId="client.next-step" variant="primary" iconRight={ArrowRight} aria-describedby="client-nba-reason" onClick={() => { goTo('frame'); setTimeout(() => focusIntake(nba.field), 60) }}>
                  {nba.label}
                </Button>
              </div>
            )}
          </div>
          <Stepper phases={CD_PHASES.map((p) => ({ id: p.key, label: p.label }))} states={phaseStates(item, phase)} current={phase} onSelect={goTo} />
        </div>
      </div>

      <div role="region" className="mx-auto w-full max-w-[1280px] px-6 py-6" aria-label={`${current.label} phase`}>
        {phase === 'frame' ? <FramePhase s={s} /> : (
          <EmptyState icon={Lock} title={current.label}>
            {`${current.purpose} This phase comes in a later update of PointZero. Everything you record in Frame now will be used by it.`}
          </EmptyState>
        )}
      </div>
    </div>
  )
}
