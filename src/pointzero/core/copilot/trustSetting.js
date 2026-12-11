// src/pointzero/core/copilot/trustSetting.js — the person's trust level for
// Do it for me (Copilot update §6.2), chosen in Settings. Kept in this
// browser and on the server (user, 2026-12-07: "save the user's preference"),
// so the choice follows the person to every browser and paired device.
// Copilot has no action that changes it.

import { validTrust } from './doit.js'
import { getPreferences, savePreferences } from '../api.js'

const KEY = 'pz_copilot_trust'

export function getTrustSetting() {
  try { return validTrust(localStorage.getItem(KEY)) } catch { return 'auto' }
}

export function setTrustSetting(value) {
  const v = validTrust(value)
  try { localStorage.setItem(KEY, v) } catch { /* storage blocked: the setting lasts this visit only */ }
  savePreferences({ copilotTrust: v }).catch(() => { /* server unreachable: this browser keeps it */ })
  return v
}

/**
 * At start-up: the server's saved choice wins (it was made in Settings, here
 * or elsewhere); a server with none yet takes this browser's, when it has one.
 */
export async function syncTrustSetting() {
  let saved
  try { saved = (await getPreferences())?.copilotTrust } catch { return getTrustSetting() }
  if (saved) { try { localStorage.setItem(KEY, validTrust(saved)) } catch { /* this visit only */ } return validTrust(saved) }
  let here = null
  try { here = localStorage.getItem(KEY) } catch { /* none */ }
  if (here) savePreferences({ copilotTrust: validTrust(here) }).catch(() => {})
  return getTrustSetting()
}
