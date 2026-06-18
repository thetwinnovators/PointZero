/**
 * Stub for direct Tickblaze SDK/API integration.
 *
 * Tickblaze supports automation via Python and C# scripting surfaces.
 * This file is where that native integration would live once an official
 * API is available. For now, the bridge simulates fills locally.
 *
 * To connect Tickblaze natively:
 *   1. Set TICKBLAZE_SIM_ACCOUNT env var to the simulation account ID.
 *   2. Implement submitToTickblaze() by invoking the Tickblaze strategy
 *      runner or API when one is available.
 *   3. Replace the local simulation path in submitOrder route with a
 *      call to submitToTickblaze().
 */

export interface TickblazeSimAccount {
  accountId: string
  environment: 'sim' | 'live'
}

export function getSimAccount(): TickblazeSimAccount | null {
  const accountId = process.env['TICKBLAZE_SIM_ACCOUNT']
  if (!accountId) return null
  return { accountId, environment: 'sim' }
}

export function getLiveAccount(): null {
  // Live account intentionally disabled — requires LIVE_ENABLED=true env flag
  // plus separate TICKBLAZE_LIVE_ACCOUNT credential.
  return null
}
