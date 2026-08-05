// Live read — what should be done with a signal RIGHT NOW.
//
// Not a restatement of entry/stop/target (those are already on screen as
// numbers). This measures where price actually IS against the setup and
// re-derives the action on every tick, because a plan can be sound while the
// moment for it has passed. One implementation, shared by the dashboard card
// and the detail page, so the two can never disagree.

/** Entry zones are a band around the trigger bar's close, and which END is the
 *  trigger depends on side: a long triggers at the LOW of the band (close,
 *  band extends up), a short at the HIGH. Treating `entry` as the trigger on
 *  both sides overstates a short's risk by the width of the band. */
export function triggerLevels(sym) {
  const isLong = sym.direction !== 'short'
  const lo = Math.min(sym.entry ?? Infinity, sym.entryZoneHigh ?? sym.entry ?? Infinity)
  const hi = Math.max(sym.entry ?? -Infinity, sym.entryZoneHigh ?? sym.entry ?? -Infinity)
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    return { isLong, zoneLo: null, zoneHi: null, trigger: null, risk: null, reward: null }
  }
  const trigger = isLong ? lo : hi
  return {
    isLong, zoneLo: lo, zoneHi: hi, trigger,
    risk:   sym.stop   != null ? Math.abs(trigger - sym.stop)   : null,
    reward: sym.target != null ? Math.abs(sym.target - trigger) : null,
  }
}

export const READ_TONE = {
  act:     { fg: 'rgba(45,212,191,0.95)',  bg: 'rgba(45,212,191,0.07)',  br: 'rgba(45,212,191,0.25)',  icon: '✦' },
  wait:    { fg: 'rgba(251,191,36,0.95)',  bg: 'rgba(251,191,36,0.07)',  br: 'rgba(251,191,36,0.25)',  icon: '⏳' },
  late:    { fg: 'rgba(251,191,36,0.95)',  bg: 'rgba(251,191,36,0.07)',  br: 'rgba(251,191,36,0.25)',  icon: '⏳' },
  done:    { fg: 'rgba(255,255,255,0.75)', bg: 'rgba(255,255,255,0.04)', br: 'rgba(255,255,255,0.12)', icon: '✓' },
  invalid: { fg: 'rgba(248,113,113,0.95)', bg: 'rgba(248,113,113,0.07)', br: 'rgba(248,113,113,0.25)', icon: '✕' },
  expired: { fg: 'rgba(255,255,255,0.6)',  bg: 'rgba(255,255,255,0.03)', br: 'rgba(255,255,255,0.10)', icon: '·' },
}

/**
 * @returns {{verdict, headline, detail, short: string}|null}
 *   `short` is a one-line form for the dashboard card; `detail` is the full
 *   reasoning for the detail page.
 */
export function computeLiveRead(sym) {
  if (!sym || sym.entry == null || sym.stop == null || sym.target == null || !sym.direction) return null
  const { isLong, zoneLo, zoneHi, trigger, risk } = triggerLevels(sym)
  if (trigger == null || risk == null || risk <= 0) return null

  const px      = sym.price
  const short   = !isLong
  const zoneTxt = zoneHi > zoneLo ? `$${zoneLo.toFixed(2)}–$${zoneHi.toFixed(2)}` : `$${trigger.toFixed(2)}`
  const live    = !!(sym.signalId && sym.expiresAt && new Date(sym.expiresAt).getTime() > Date.now())
  const gated   = sym.autopilotTier === 'disabled'

  // How far the trade has already travelled, in R, at the current price.
  const movedR = px != null ? (short ? trigger - px : px - trigger) / risk : null

  const pr       = sym.patternRead
  const prFresh  = pr && Date.now() - pr.at < 20 * 60_000
  const disagree = prFresh && pr.confirmed && pr.isBullish === short
  const agree    = prFresh && pr.confirmed && pr.isBullish === !short
  const prName   = pr ? String(pr.type).replace(/_/g, ' ') : ''

  const chart = px != null
    ? `Price is $${px.toFixed(2)}, ${movedR >= 0 ? '+' : ''}${movedR.toFixed(2)}R from the $${trigger.toFixed(2)} trigger`
    : 'No live price'

  let verdict, headline, detail, brief
  if (!live) {
    verdict  = 'expired'
    headline = 'No action — this signal has expired.'
    brief    = 'Expired — no action.'
    detail   = `${chart}. The setup is kept for study only; the engine re-evaluates ${sym.ticker} on every new bar and will raise a fresh signal if the structure sets up again.`
  } else if (movedR != null && movedR <= -1) {
    verdict  = 'invalid'
    headline = 'Stand down — the stop level has already been breached.'
    brief    = `Stop breached at $${px.toFixed(2)} — thesis invalidated.`
    detail   = `${chart}, beyond the $${sym.stop.toFixed(2)} stop. The thesis behind this ${sym.direction} is invalidated; entering now would be trading a setup the market has already rejected.`
  } else if (movedR != null && sym.rr != null && movedR >= sym.rr) {
    verdict  = 'done'
    headline = 'Do not chase — the move is already complete.'
    brief    = 'Target already reached — do not chase.'
    detail   = `${chart}, at or beyond the $${sym.target.toFixed(2)} target. The edge has been paid out; entering here takes the full original risk for whatever is left.`
  } else if (movedR != null && movedR >= 0.5) {
    const left = Math.abs(sym.target - px)
    verdict  = 'late'
    headline = 'Late — most of the edge is already gone.'
    brief    = `Late: ${movedR.toFixed(1)}R already run, ~${(left / risk).toFixed(1)}:1 left.`
    detail   = `${chart}. Entering now still risks $${risk.toFixed(2)}/share to the same $${sym.stop.toFixed(2)} stop, but only $${left.toFixed(2)} remains to target — about ${(left / risk).toFixed(1)}:1 rather than the ${sym.rr}:1 the setup was rated at.`
  } else if (px != null && px >= zoneLo && px <= zoneHi) {
    verdict  = 'act'
    headline = `Actionable now — price is inside the ${zoneTxt} entry zone.`
    brief    = `In the zone — ${short ? 'sell short' : 'buy'} at $${px.toFixed(2)}, risk $${risk.toFixed(2)}/share.`
    detail   = `${chart}. ${short ? 'Sell short' : 'Buy'} here with the stop at $${sym.stop.toFixed(2)} (risking $${risk.toFixed(2)}/share) and the target at $${sym.target.toFixed(2)}${sym.rr != null ? ` for ${sym.rr}:1` : ''}.` +
               (agree ? ` The live chart read agrees: a confirmed ${prName}${pr.streak >= 2 ? ` (${pr.streak} in a row)` : ''}.` : '')
  } else if (movedR != null && movedR < 0) {
    const toStop = Math.abs(sym.stop - px)
    verdict  = 'wait'
    headline = `Hold off — price has moved against this ${sym.direction}.`
    brief    = `Moved against it — ${Math.abs(movedR).toFixed(2)}R offside, $${toStop.toFixed(2)} from the stop.`
    detail   = `${chart}, ${short ? 'above' : 'below'} the ${zoneTxt} zone and $${toStop.toFixed(2)} from the $${sym.stop.toFixed(2)} stop. The stop is unchanged, but the move has gone the wrong way since the trigger and ${Math.abs(movedR).toFixed(2)}R of cushion is already spent. Wait for price to come back into the zone, or let this one go.`
  } else {
    const away = px != null ? Math.abs(px - (short ? zoneLo : zoneHi)) : null
    verdict  = 'wait'
    headline = `Wait — price has drifted past the ${zoneTxt} entry zone.`
    brief    = `Past the zone${away != null ? ` by $${away.toFixed(2)}` : ''} — wait for it to come back.`
    detail   = `${chart}${away != null ? `, $${away.toFixed(2)} beyond it` : ''}. The zone is the price the risk math was built on; chasing past it quietly changes the reward-to-risk you actually get.`
  }

  if (disagree) {
    const warn = `the latest chart read is a confirmed ${prName}, which argues the other way`
    detail += ` Caution: ${warn}.`
    brief  += ` ⚠ ${prName} argues the other way.`
  }
  if (gated) {
    detail += sym.lane
      ? ` Note: the engine will shadow this rather than fund it — this ${sym.protocolLabel ?? 'setup'} lane is ${sym.lane.expectancy_r >= 0 ? '+' : ''}${sym.lane.expectancy_r.toFixed(2)}R per trade over ${sym.lane.samples}.`
      : ' Note: the engine will shadow this rather than fund it — this setup is disabled after a losing record.'
  }

  return { verdict, headline, detail, brief }
}
