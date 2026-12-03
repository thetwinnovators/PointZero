// src/pointzero/core/practiceOpen.js — find your practice project, or make
// one (user, 2026-12-03). Show me opens it when the control it should show
// lives inside a project; Help's "Practice project" makes the idea one.
// Loaded on demand, so the sample stages stay out of the first download.

import { loadItems, saveItem } from './storage.js'
import { isPractice, practiceSprint } from './practice.js'
import { practiceClient } from './practiceClient.js'
import { isClientProject } from './clientDiscovery.js'

/** The practice project of `kind` ('idea' or 'client'): the newest one you have, or a new one. Returns its id. */
export async function practiceProjectId(kind) {
  const client = kind === 'client'
  const mine = (await loadItems())
    .filter((it) => isPractice(it) && isClientProject(it) === client)
    .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))[0]
  if (mine) return mine.id
  const fresh = client ? practiceClient() : practiceSprint()
  await saveItem(fresh)
  return fresh.id
}
