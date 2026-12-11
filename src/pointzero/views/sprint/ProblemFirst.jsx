// src/pointzero/views/sprint/ProblemFirst.jsx — "Write the problem statement
// first", with the control that does it (user, 2026-12-08: never a dead end).
// Shown where a step waits for the problem: the questions, the framing and the
// personas in Problem definition. `note={null}` when the text around it already says so.

import { Pencil } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import Button from '../../design/components/Button.jsx'
import { openProblemEditor } from './problemEditor.js'

export default function ProblemFirst({ note = 'Write the problem statement first.', className = '' }) {
  const [, setParams] = useSearchParams()
  // The statement is on this page (a client's Problem definition) or in Define (an idea project).
  const write = () => {
    openProblemEditor()
    if (!document.getElementById('define-problem')) setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', 'frame'); n.delete('part'); n.delete('view'); return n })
  }
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      {note && <span className="text-caption font-normal text-ink-soft">{note}</span>}
      <Button pzId="define.problem.write" variant="tertiary" size="sm" icon={Pencil} onClick={write}>Write the problem statement</Button>
    </div>
  )
}
