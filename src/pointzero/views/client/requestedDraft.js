// src/pointzero/views/client/requestedDraft.js — a draft asked for from the
// project header, started by the phase that owns it.
//
// Usability test, 2026-12-03: "I said draft the business model and it just
// changed tabs." The header's next step ("Draft the business model", "Draft
// intents", …) now opens the phase and starts that phase's own draft, the same
// as pressing its Draft button there, so the button does what it says.

import { useEffect } from 'react'

let pending = null

/** Ask for a draft by its next-step id ('draft-business', 'draft-intents', …); the phase starts it when it shows. */
export function requestDraft(id) { pending = id }

/** For tests. */
export const _pendingDraft = () => pending

/**
 * In a phase: start the requested draft if this phase has a handler for it.
 * `handlers` maps next-step ids to functions that start the draft.
 */
/**
 * Only the handlers for parts this instance shows: `partOf` maps a handler id
 * to its part, `shows(part)` says whether it is here. A page can be mounted
 * hidden in several sub-tabs at once (user, 2026-12-08); only the one with the
 * part takes the request.
 */
export const draftsFor = (handlers, partOf, shows) => Object.fromEntries(Object.entries(handlers).filter(([id]) => shows(partOf[id])))

export function useRequestedDraft(handlers) {
  useEffect(() => {
    if (!pending || !handlers[pending]) return
    const id = pending
    pending = null
    handlers[id]()
  })
}
