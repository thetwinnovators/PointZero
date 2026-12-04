// src/pointzero/views/review/reviewHubStore.js — whether the Review modal is
// open, for which project, and the open project's own save (so a decision on
// the project you are in goes through its live copy, not storage).

import { useSyncExternalStore } from 'react'
import { waitingFor, onProposals } from '../../core/claudeReview.js'

let state = { open: false, projectId: null }
let host = null
const listeners = new Set()
const emit = () => { for (const fn of listeners) fn() }

export const openReview = (projectId = null) => { state = { open: true, projectId }; emit() }
export const closeReview = () => { state = { ...state, open: false }; emit() }
/** The project page registers { projectId, latest(), save(item) } while it is open. */
export const setReviewHost = (h) => { host = h }
export const reviewHost = () => host

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
export const useReviewHub = () => useSyncExternalStore(subscribe, () => state, () => state)

/** How many of Claude's proposals wait in this project, live. */
export function useClaudeWaiting(projectId) {
  const get = () => waitingFor(projectId).length
  return useSyncExternalStore(onProposals, get, get)
}
