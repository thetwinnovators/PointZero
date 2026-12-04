// src/pointzero/ui/CopyButton.jsx — a small copy icon beside a block of
// content (user, 2026-12-04: "quick copy icons so that there's a way for
// users to copy the content on the page"). It copies the text it is given, or
// the visible text of the element `target` returns; the icon turns to a tick
// for a moment when it worked.

import { useState } from 'react'
import { Copy, Check } from 'lucide-react'
import Button from '../design/components/Button.jsx'
import { copyText, textOf } from './copyText.js'

export default function CopyButton({ text, target, pzId, label = 'Copy' }) {
  const [done, setDone] = useState(false)
  const copy = async () => {
    const value = text ?? textOf(typeof target === 'function' ? target() : target?.current)
    if (await copyText(value)) { setDone(true); setTimeout(() => setDone(false), 1500) }
  }
  return (
    <Button pzId={pzId} variant="tertiary" size="icon" icon={done ? Check : Copy}
      aria-label={label} title={label} onClick={copy} />
  )
}
