// src/pointzero/views/sprint/IdeatePhase.jsx — Ideate (user, 2026-12-08: the
// navigation follows the discovery and ideation process). The solution
// concepts, each naming the pains it answers, and on a client project the
// value proposition. Curated to the project's path.

import PhaseParts from './PhaseParts.jsx'
import { SectionLook } from './sectionLook.js'
import { StageSolutions } from './AnalysePhase.jsx'
import ResearchPhase from '../client/ResearchPhase.jsx'
import { isClientProject } from '../../core/clientDiscovery.js'
import { outputsInUse } from '../../core/outputState.js'
import { partsFor } from '../../core/navigation.js'

export default function IdeatePhase({ s }) {
  const { item } = s
  const client = isClientProject(item)
  const node = {
    concepts: <StageSolutions s={s} />,
    value: client ? (
      <ResearchPhase s={s} only={['value']} title="Value proposition"
        description="What the client's customers need done, what gets in their way and what they hope for, against what the client offers. A hypothesis until customers confirm it." />
    ) : null,
  }
  const parts = partsFor('ideate', { inUse: outputsInUse(item), client }).map((p) => ({ ...p, node: node[p.id] }))
  return (
    <SectionLook.Provider value="panel">
      <PhaseParts phase="ideate" title="Ideate" parts={parts}
        description="Ways to solve the problem worth solving. Each concept names the pains it answers; change or add your own." />
    </SectionLook.Provider>
  )
}
