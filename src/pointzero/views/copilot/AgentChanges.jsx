// src/pointzero/views/copilot/AgentChanges.jsx — what .0 changed in this
// project since the page opened, each with Undo (user, 2026-12-10: "Allow
// users to undo anything that .0 does"). Top of the Activities tab. Undo puts
// back only what is still as .0 left it (core/agentUndo.js).

import { Undo2 } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { useAgentChanges, undoInProject } from '../sprint/agentUndoStore.js'

const time = (at) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

export default function AgentChanges({ projectId }) {
  const list = useAgentChanges(projectId).filter((e) => !e.undone)
  if (!list.length) return null
  return (
    <section aria-labelledby="agent-changes-h" data-pz-id="audit.undo" className="flex flex-col gap-2 rounded-md border border-line bg-page px-3 py-3">
      <div className="flex flex-col gap-0.5">
        <h3 id="agent-changes-h" className="text-body font-semibold text-heading">Undo what .0 did</h3>
        <p className="text-caption font-normal text-ink-soft">Since you opened this project. Anything you changed afterwards is kept.</p>
      </div>
      <ul className="flex flex-col divide-y divide-line">
        {list.map((e) => (
          <li key={e.id} data-pz-id="audit.undo.row" data-pz-entity-id={e.id} className="flex items-center justify-between gap-3 py-2 first:pt-1 last:pb-0">
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-caption font-semibold text-ink">{e.label}</span>
              <span className="text-caption font-normal text-ink-soft">{time(e.at)}, {e.size} {e.size === 1 ? 'change' : 'changes'}</span>
            </span>
            <Button pzId="audit.undo.go" data-pz-entity-id={e.id} variant="secondary" size="sm" icon={Undo2}
              aria-label={`Undo: ${e.label}`} onClick={() => undoInProject(projectId, e.id)}>Undo</Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
