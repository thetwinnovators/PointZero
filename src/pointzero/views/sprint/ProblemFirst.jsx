// src/pointzero/views/sprint/ProblemFirst.jsx — "Write the problem statement
// first", with the control that does it (user, 2026-12-08: never a dead end).
// Shown where a step waits for the problem: the questions, the framing and the
// personas in Define. `note={null}` when the text around it already says so.

import { Pencil } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { openProblemEditor } from './problemEditor.js'

export default function ProblemFirst({ note = 'Write the problem statement first.', className = '' }) {
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      {note && <span className="text-caption font-normal text-ink-soft">{note}</span>}
      <Button pzId="define.problem.write" variant="tertiary" size="sm" icon={Pencil} onClick={openProblemEditor}>Write the problem statement</Button>
    </div>
  )
}
