// src/pointzero/core/copilot/trustSetting.js — the person's trust level for
// Do it for me (Copilot update §6.2), chosen in Settings. Kept in this
// browser, like the model choice. Copilot has no action that changes it.

import { validTrust } from './doit.js'

const KEY = 'pz_copilot_trust'

export function getTrustSetting() {
  try { return validTrust(localStorage.getItem(KEY)) } catch { return 'auto' }
}

export function setTrustSetting(value) {
  const v = validTrust(value)
  try { localStorage.setItem(KEY, v) } catch { /* storage blocked: the setting lasts this visit only */ }
  return v
}
