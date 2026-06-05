// src/lib/flowAI/finnyComposer.js
//
// Picks a Finny catchphrase for the opener or closer slot, respecting the
// cadence ceiling (at most 1 catchphrase per 3 user turns, tracked in
// localStorage). interpolate() resolves {user_name} / {amount} / {goal_name}
// style variables before render so the cadence layer never leaks {braces}.

import { FINNY_CATCHPHRASES } from './finnyCatchphrases.js'

const COOLDOWN_KEY = 'fm_catchphrase_cooldown'
const COOLDOWN_TURNS = 3

function readCooldown() {
  try { return Number(localStorage.getItem(COOLDOWN_KEY) ?? 0) } catch { return 0 }
}
function tickCooldown(spent) {
  try {
    const next = spent ? COOLDOWN_TURNS : Math.max(0, readCooldown() - 1)
    localStorage.setItem(COOLDOWN_KEY, String(next))
  } catch { /* ignore */ }
}

function pickByUseCase(position, useCase, fallbackUseCases = []) {
  const candidates = FINNY_CATCHPHRASES.filter((c) =>
    c.position === position && (c.useCase === useCase || fallbackUseCases.includes(c.useCase)),
  )
  if (!candidates.length) return null
  return candidates[Math.floor(Math.random() * candidates.length)]
}

export function pickFinnyOpener(ctx) {
  if (readCooldown() > 0) { tickCooldown(false); return null }
  const useCase = ctx.openerUseCase
  if (!useCase) { tickCooldown(false); return null }
  const phrase = pickByUseCase('beginning', useCase)
  if (phrase) tickCooldown(true)
  return phrase
}

export function pickFinnyCloser(ctx) {
  if (readCooldown() > 0) { tickCooldown(false); return null }
  const useCase = ctx.closerUseCase
  if (!useCase) { tickCooldown(false); return null }
  const phrase = pickByUseCase('end', useCase)
  if (phrase) tickCooldown(true)
  return phrase
}

export function interpolate(text, vars = {}) {
  return text.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`)
}
