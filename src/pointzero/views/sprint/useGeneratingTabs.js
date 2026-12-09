// src/pointzero/views/sprint/useGeneratingTabs.js — which tabs are generating
// something (user, 2026-12-09: "show a progress spinner when the tab or page is
// generating something"). Every progress block is a <Generating> with
// data-pz-generating; a block inside a part's panel (data-phase-part) marks that
// part, and one anywhere in the work area marks the open phase. Agent .0's
// panel is outside both, so a chat reply never marks a tab.

import { useEffect, useState } from 'react'

const read = () => {
  const parts = new Set()
  let page = false
  for (const el of document.querySelectorAll('[data-pz-generating]')) {
    const panel = el.closest('[data-phase-part]')
    if (panel?.dataset.phase) parts.add(`${panel.dataset.phase}:${panel.dataset.phasePart}`)
    if (panel || el.closest('[data-pz-bar-span]')) page = true
  }
  return `${page ? 1 : 0}|${[...parts].sort().join(',')}`
}

/** { page, parts }: page is true while the open phase is generating; parts holds "phase:part" keys. */
export function useGeneratingTabs() {
  const [key, setKey] = useState(() => (typeof document === 'undefined' ? '0|' : read()))
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return undefined
    let frame = 0
    const check = () => { frame = 0; setKey(read()) }
    const obs = new MutationObserver(() => { if (!frame) frame = requestAnimationFrame(check) })
    obs.observe(document.body, { childList: true, subtree: true })
    check()
    return () => { obs.disconnect(); if (frame) cancelAnimationFrame(frame) }
  }, [])
  const [page, list] = key.split('|')
  return { page: page === '1', parts: new Set(list ? list.split(',') : []) }
}
