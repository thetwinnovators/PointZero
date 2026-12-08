// src/pointzero/views/client/FrameFirst.jsx — the way to Frame wherever a
// draft waits for the problem to be described (user, 2026-12-08: never a
// "do X first" without a control that does it). The note says why; the
// button opens Frame with the cursor in the problem field.

import { useSearchParams } from 'react-router-dom'
import { PenLine } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { focusIntake } from './focusIntake.js'

/** Open Frame and put the cursor in "The problem, in your words". */
function useGoToFrame() {
  const [, setParams] = useSearchParams()
  return () => {
    setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', 'frame'); n.delete('view'); return n })
    setTimeout(() => focusIntake('problemYours'), 60)
  }
}

/** `pzId` is the caller's anchor; `children` the reason, if not the usual one. */
export default function FrameFirst({ pzId, children = 'Describe the problem in Frame to draft from it.' }) {
  const go = useGoToFrame()
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span>{children}</span>
      <Button pzId={pzId} variant="tertiary" size="sm" icon={PenLine} onClick={go}>Go to Frame</Button>
    </span>
  )
}
