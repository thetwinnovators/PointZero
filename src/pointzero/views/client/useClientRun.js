// src/pointzero/views/client/useClientRun.js — runs core/clientRun.js: every
// output on the path drafted in one process, from the start (user, 2026-12-07).
// It lives in the workspace, so it keeps going while you move between phases.

import { useEffect, useRef, useState } from 'react'
import { runPlan, journeyPersonas, shouldAutoRun, RUN_STEPS } from '../../core/clientRun.js'
import { draftSection } from './draftSection.js'
import { draftFromFrame } from './draftHypotheses.js'
import { showToast } from '../../ui/toastStore.js'
import { agentRun, undoFor } from '../sprint/agentUndoStore.js'

const stamp = (s, patch) => s.save({ ...s.latest.current, clientRun: { ...(s.latest.current.clientRun ?? {}), ...patch } })

/**
 * `state`: null, or { running, step, done, total, added, problems, needs }.
 * Each problem is { text, retry }: `retry` the sections to draft again.
 * `start()` drafts what is not started; `retry(sections)` drafts only those
 * steps again (user, 2026-12-08: a failed step offers Retry, no dead ends);
 * `stop()` stops after the current call.
 */
export function useClientRun(s) {
  const [state, setState] = useState(null)
  const abort = useRef(null)
  const auto = useRef(false)

  async function start(only = null) {
    if (abort.current) return
    const base = s.latest.current
    const plan = runPlan(base)
    const needs = plan.needs
    const todo = only ? RUN_STEPS.filter((x) => only.includes(x.section)) : plan.todo
    if (!todo.length) {
      setState({ running: false, step: null, done: 0, total: 0, added: 0, problems: [], needs })
      showToast({ severity: 'info', title: 'Every output on your path has something in it', body: needs.length ? needs.map((n) => `${n.label}: ${n.need}`).join(' ') : 'Review the drafts, or draft one again in its phase.' })
      return
    }
    const ctrl = new AbortController()
    abort.current = ctrl
    let added = 0
    const problems = []
    let done = 0
    const total = todo.length
    setState({ running: true, step: todo[0].label, done, total, added, problems, needs })
    await stamp(s, { startedAt: new Date().toISOString(), finishedAt: null })
    // The whole run is one .0 change you can undo (user, 2026-12-10).
    const { entry } = await agentRun(s, 'Drafts by .0', async () => { try {
      for (const step of todo) {
        if (ctrl.signal.aborted) break
        setState((cur) => ({ ...cur, step: step.label, done }))
        if (step.section === 'hypotheses') {
          const r = await draftFromFrame(s, { signal: ctrl.signal })
          added += r.added?.length ?? 0
          if (r.problem) problems.push({ text: `${step.label}: ${r.problem}`, retry: [step.section] })
        } else if (step.section === 'journeys') {
          const people = journeyPersonas(s.latest.current)
          if (!people.length) problems.push({ text: 'Journey maps: no personas were drafted, so there is no one to map.', retry: ['personas', 'journeys'] })
          for (const p of people) {
            if (ctrl.signal.aborted) break
            const r = await draftSection(s, 'journeys', { signal: ctrl.signal, personaId: p.id, withDrafts: true })
            added += r.added?.length ?? 0
            if (r.problem) problems.push({ text: `${step.label}: ${r.problem}`, retry: [step.section] })
          }
        } else {
          const r = await draftSection(s, step.section, { signal: ctrl.signal, withDrafts: true })
          added += r.added?.length ?? 0
          if (r.problem) problems.push({ text: `${step.label}: ${r.problem}`, retry: [step.section] })
        }
        done += 1
        setState((cur) => ({ ...cur, done, added, problems: [...problems] }))
      }
    } finally {
      const stopped = ctrl.signal.aborted
      abort.current = null
      await stamp(s, { finishedAt: new Date().toISOString(), stopped })
      setState((cur) => ({ ...cur, running: false, step: null, done, added, problems: [...problems], stopped }))
    } })
    if (entry && added) showToast({ severity: 'success', title: `${added} ${added === 1 ? 'draft' : 'drafts'} added by .0`, body: 'Review each one. Undo removes what .0 added in this run; anything you changed afterwards is kept.', durationMs: 10000, actions: undoFor(s, entry) })
  }

  function stop() { abort.current?.abort() }

  // A new project starts drafting on its own: the outputs were asked for at the start.
  useEffect(() => {
    if (auto.current || !shouldAutoRun(s.latest.current ?? s.item)) return
    auto.current = true
    const t = setTimeout(() => { start() }, 400)
    return () => clearTimeout(t)
  })

  // Stop the model when the project closes.
  useEffect(() => () => abort.current?.abort(), [])

  return { state, start: () => start(), retry: (sections) => start(sections), stop, dismiss: () => setState(null) }
}
