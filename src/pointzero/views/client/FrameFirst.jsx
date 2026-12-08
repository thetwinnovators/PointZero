// src/pointzero/views/client/FrameFirst.jsx — the way to Define wherever a
// draft waits for the problem to be described (user, 2026-12-08: never a
// "do X first" without a control that does it). The note says why; the
// button opens Define with the cursor in the problem field.

import { useSearchParams } from 'react-router-dom'
import { PenLine } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { focusIntake } from './focusIntake.js'

/** Open Define and put the cursor in "The problem, in your words". */
// An idea project has no Define: its problem is stated in Problem definition (user, 2026-12-08).
function useGoToFrame(phase) {
  const [, setParams] = useSearchParams()
  return () => {
    setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', phase); n.delete('view'); return n })
    if (phase === 'frame') setTimeout(() => focusIntake('problemYours'), 60)
  }
}

/** `pzId` is the caller's anchor; `children` the reason, if not the usual one. */
export default function FrameFirst({ pzId, phase = 'frame', children = 'Describe the problem in Define to draft from it.' }) {
  const go = useGoToFrame(phase)
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span>{children}</span>
      <Button pzId={pzId} variant="tertiary" size="sm" icon={PenLine} onClick={go}>{phase === 'frame' ? 'Go to Define' : 'Go to Problem definition'}</Button>
    </span>
  )
}
