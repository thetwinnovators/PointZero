// src/pointzero/views/client/ClientResearchPhase.jsx — Research, on a client
// project (user, 2026-12-08: the navigation follows the discovery and ideation
// process). The people: the user interview, the personas with their empathy
// maps, the intent map, an experience review of the interface, and the
// competitors. Each is a sub-tab, curated to the project's path.

import PhaseParts from '../sprint/PhaseParts.jsx'
import DefinePhase from '../sprint/DefinePhase.jsx'
import { Competitors } from '../sprint/AnalysePhase.jsx'
import ResearchPhase from './ResearchPhase.jsx'
import BusinessPhase from './BusinessPhase.jsx'
import UsersPhase from './UsersPhase.jsx'
import { outputsInUse } from '../../core/outputState.js'
import { partsFor } from '../../core/navigation.js'
import { isClientProject } from '../../core/clientDiscovery.js'

/**
 * Problem definition, on a client project (and an idea project with Journey
 * map on its path, which has personas to map): the problem and its framing, and
 * the pain points: the journey maps per persona, where it hurts, beside the
 * analysis's pain point map when the path has it.
 */
export function ClientDefinePhase({ s, next }) {
  const { item } = s
  // Each its own sub-tab, never a switch inside one (user, 2026-12-09: "please no sub-sub tabs").
  const hasJourney = outputsInUse(item).has('journey')
  // The journey's own pain points sit under its map; Pain points is the analysis's pain point map only (user, 2026-12-09: "two pain points pages?").
  const journeys = hasJourney ? (
    <ResearchPhase s={s} next={next} only={['journeys', 'pains']} stack title="Journey maps"
      description={`How each persona likely moves through ${isClientProject(item) ? "the client's service" : 'the service'}, stage by stage, and where it hurts. Rate each pain point under the map. A hypothesis until you check it with real users.`} />
  ) : null
  return <DefinePhase s={s} journeys={journeys} />
}

export default function ClientResearchPhase({ s, next }) {
  const { item } = s
  const node = {
    interview: (
      <ResearchPhase s={s} next={next} only={['interview']} title="User interview"
        description="The questions to ask the people who have the problem, and their answers. The analysis and the hypotheses read them." />
    ),
    personas: <BusinessPhase s={s} only={['personas']} title="Personas & empathy maps" />,
    intents: <UsersPhase s={s} embedded only="map" />,
    inventory: <UsersPhase s={s} embedded only="inventory" />,
    review: (
      <ResearchPhase s={s} next={next} only={['heuristics']} title="Experience review"
        description="Likely usability problems in the client's interface, from a review against the 10 usability heuristics. Each is a hypothesis until real users show it." />
    ),
    competitors: <Competitors s={s} asPage />,
  }
  const parts = partsFor('research', { inUse: outputsInUse(item), client: true }).map((p) => ({ ...p, node: node[p.id] }))
  return (
    <PhaseParts phase="research" title="CX research" parts={parts}
      description="The people behind the problem: what they say, who they are, what they are trying to do and where the service gets in their way. All of it is a hypothesis until you check it." />
  )
}
