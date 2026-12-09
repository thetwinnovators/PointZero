// src/pointzero/views/comments/commentStore.js — comment mode, the open
// composer, and which thread the Comments tab should bring into view.

import { getCopilotHost } from '../../core/copilot/host.js'

let state = { mode: false, composer: null, focus: null }
const listeners = new Set()
const set = (patch) => { state = { ...state, ...patch }; for (const fn of listeners) fn(state) }

export function subscribeComments(fn) { listeners.add(fn); fn(state); return () => listeners.delete(fn) }
export const getComments = () => state

/** C, Ctrl+Alt+M, the menu or Add a comment: point at something to comment on it. */
export function startCommentMode() { set({ mode: true, composer: null }) }
export function stopCommentMode() { set({ mode: false, composer: null }) }
export function toggleCommentMode() { if (state.mode || state.composer) stopCommentMode(); else startCommentMode() }

/** The box beside one thing: { anchor, entity, label, quote, where }. */
export function openComposer(target) { set({ mode: false, composer: target }) }
export function closeComposer() { set({ composer: null }) }

/** A pin was selected: the Comments tab scrolls to this thread. */
export function focusThread(id) { set({ focus: { id, at: Date.now() } }) }

/**
 * Run one comments change (core/comments.js) on the open project and save it
 * through the project's own save. `op(item)` returns { item } or { error };
 * only `comments` differs in what is saved. Returns what op returned.
 */
export async function commitComments(op) {
  const host = getCopilotHost()
  if (!host?.saveComments || !host.commentsItem) return { error: 'Open a project to comment.' }
  const probe = op(host.commentsItem())
  if (probe.error) return probe
  let out = probe
  await host.saveComments((it) => {
    const r = op(it)
    if (r.error) return it
    out = r
    return { ...it, comments: r.item.comments }
  })
  return out
}
