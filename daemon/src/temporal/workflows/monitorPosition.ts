/**
 * MonitorPosition — durable Temporal workflow.
 *
 * This file is WORKFLOW code: it must be deterministic and may only import from
 * @temporalio/workflow. All I/O goes through proxyActivities.
 */
import { proxyActivities, sleep, log } from '@temporalio/workflow'
import type { PositionActivities } from '../activities/positionActivities.js'

const acts = proxyActivities<PositionActivities>({
  startToCloseTimeout: '45 seconds',
  retry: {
    maximumAttempts: 4,
    initialInterval: '2 seconds',
    backoffCoefficient: 2,
  },
})

export interface MonitorPositionParams {
  positionId:  string
  symbol:      string
  direction:   'long' | 'short'
  entryPrice:  number
  stopLevel:   number
  targetLevel: number
  quantity:    number
}

/** Poll Alpaca every 30 s. Closes position (locally + on Alpaca) when stop or
 *  target is hit, or when Alpaca confirms the bracket already executed. */
export async function monitorPosition(params: MonitorPositionParams): Promise<void> {
  const { positionId, symbol, direction, entryPrice, stopLevel, targetLevel, quantity } = params
  const isLong = direction === 'long'

  log.info('MonitorPosition started', { positionId, symbol, stopLevel, targetLevel })

  while (true) {
    await sleep('30 seconds')

    const check = await acts.checkAlpacaPosition(symbol)

    if (check.status === 'closed') {
      // Bracket or manual close on Alpaca — sync local state
      log.info('Position closed by broker', { positionId, symbol, closePrice: check.closePrice })
      await acts.syncPositionClosed({
        positionId,
        symbol,
        reason:     'force_closed',
        closePrice: check.closePrice,
        pnl:        check.pnl ?? 0,
      })
      return
    }

    if (check.status === 'open') {
      const { price } = check
      const stopHit   = isLong ? price <= stopLevel   : price >= stopLevel
      const targetHit = isLong ? price >= targetLevel : price <= targetLevel

      if (stopHit || targetHit) {
        const reason = stopHit ? 'stop_hit' : 'target_hit'
        const pnl    = isLong
          ? (price - entryPrice) * quantity
          : (entryPrice - price) * quantity

        log.info('Stop/target hit — closing', { positionId, symbol, reason, price })
        await acts.closeAlpacaPosition(symbol)
        await acts.syncPositionClosed({
          positionId,
          symbol,
          reason,
          closePrice: price,
          pnl:        Math.round(pnl * 100) / 100,
        })
        return
      }
    }
    // status === 'unknown' (transient Alpaca error) → just try again next cycle
  }
}
