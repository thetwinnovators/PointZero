// src/pointzero/views/client/useSectionDraft.js — running "Draft from Define"
// for a section of phases 2 and 3: which section is drafting, Stop, and the
// message afterwards. One draft at a time per screen.

import { useEffect, useRef, useState } from 'react'
import { showToast, dismissToast } from '../../ui/toastStore.js'
import { SECTIONS } from '../../core/discovery.js'
import { draftSection } from './draftSection.js'
import { agentRun, undoFor } from '../sprint/agentUndoStore.js'

export function useSectionDraft(s) {
  const [drafting, setDrafting] = useState(null)
  const abort = useRef(null)
  useEffect(() => () => abort.current?.abort(), [])

  async function start(section, opts = {}) {
    const ctrl = new AbortController()
    abort.current = ctrl
    setDrafting(section)
    const what = SECTIONS[section].title.toLowerCase()
    try {
      const { result: r, entry } = await agentRun(s, `${SECTIONS[section].title} drafted by .0`, () => draftSection(s, section, { signal: ctrl.signal, ...opts }))
      if (r.stopped) showToast({ severity: 'info', title: 'Drafting stopped', body: 'Nothing was added.', durationMs: 4000 })
      else if (r.problem) showToast({ severity: 'error', title: `Nothing drafted for ${what}`, body: `${r.problem} The model's answer is kept with the project.`, durationMs: 9000,
        actions: [{ label: 'Try again', onClick: (id) => { dismissToast(id); start(section, opts) } }] })
      else showToast({ severity: 'success', title: `${r.added.length} drafted for ${what}`, body: 'Review each one: accept, edit or reject it. Drafts count for nothing until you accept them.', durationMs: 8000, actions: undoFor(s, entry) })
    } finally {
      setDrafting(null)
      abort.current = null
    }
  }

  return { drafting, start, stop: () => abort.current?.abort() }
}
