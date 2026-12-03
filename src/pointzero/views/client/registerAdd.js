// src/pointzero/views/client/registerAdd.js — adding a hypothesis made from an
// entry, and showing where it went.
//
// Usability test, 2026-12-03: "It made the hypothesis, but where did it go?
// The button's still there." Adding now says so in a toast (announced, since
// the toast region is a live region) with the register's new count and a Show
// me link; Show me opens the register with the new row in view, focused and
// highlighted for two seconds.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { sendToRegister } from '../../core/discovery.js'
import { register, isPending } from '../../core/hypotheses.js'
import { showToast, dismissToast } from '../../ui/toastStore.js'
import { announce, focusQuietly } from '../../ui/arrival.js'

let pendingShow = null

/** For tests. */
export const _pendingShow = () => pendingShow

/** Open the register (phase 5) with hypothesis `id` in view. */
export function useShowInRegister() {
  const [params, setParams] = useSearchParams()
  const here = params.get('phase') === 'validate' && !params.get('view')
  return useCallback((id) => {
    pendingShow = id
    if (here) { window.dispatchEvent(new Event('pz-show-hypothesis')); return }
    setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', 'validate'); n.delete('view'); return n })
  }, [here, setParams])
}

/**
 * Add a hypothesis made from entry `id` in `section`, linked to it, and say
 * where it went. Returns the hypothesis, or null when the entry is gone.
 */
export async function addToRegister(s, section, id, fields, show) {
  const { item, hypothesis } = sendToRegister(s.latest.current, section, id, fields)
  if (!hypothesis) return null
  await s.save(item)
  const n = register(item).filter((h) => !isPending(h)).length
  showToast({
    severity: 'success',
    title: 'Hypothesis added to the register',
    body: `The register now has ${n} ${n === 1 ? 'hypothesis' : 'hypotheses'}. It stays linked to this entry.`,
    durationMs: 8000,
    actions: show ? [{ label: 'Show me', onClick: (tid) => { dismissToast(tid); show(hypothesis.id) } }] : null,
  })
  return hypothesis
}

const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * In the register: when asked to show a hypothesis, bring its row into view,
 * focus it and highlight it for two seconds. Returns the highlighted id.
 */
export function useShownHypothesis() {
  const [lit, setLit] = useState(null)
  const timer = useRef(null)
  useEffect(() => {
    function show() {
      if (!pendingShow) return
      const id = pendingShow
      pendingShow = null
      // After the phase's own arrival (which moves focus to the phase) has run.
      setTimeout(() => {
        const row = document.querySelector(`[data-pz-id="validate.hypothesis"][data-pz-entity-id="${id}"]`)
        if (!row) return
        row.scrollIntoView?.({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' })
        focusQuietly(row)
        setLit(id)
        announce('The new hypothesis, in the register.')
        clearTimeout(timer.current)
        timer.current = setTimeout(() => setLit(null), 2000)
      }, 0)
    }
    show()
    window.addEventListener('pz-show-hypothesis', show)
    return () => { window.removeEventListener('pz-show-hypothesis', show); clearTimeout(timer.current) }
  }, [])
  return lit
}
