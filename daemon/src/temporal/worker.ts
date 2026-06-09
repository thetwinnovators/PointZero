import { Worker } from '@temporalio/worker'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import type { MonitorDeps } from './activities/positionActivities.js'
import { createPositionActivities } from './activities/positionActivities.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname  = dirname(__filename)

const TASK_QUEUE = 'flowagent-position-monitor'

export interface TemporalWorkerHandle {
  shutdown(): Promise<void>
}

/** Start the Temporal worker.  Returns a handle to shut it down gracefully.
 *  Non-throwing — if Temporal server is unreachable the worker silently skips. */
export async function startTemporalWorker(deps: MonitorDeps): Promise<TemporalWorkerHandle | null> {
  try {
    // workflowsPath points to the TS source — Temporal's internal webpack uses
    // ts-loader so it handles TypeScript directly.
    const workflowsPath = join(__dirname, 'workflows', 'monitorPosition.ts')

    const worker = await Worker.create({
      workflowsPath,
      activities: createPositionActivities(deps),
      taskQueue:  TASK_QUEUE,
    })

    console.log(`[temporal] Worker created — task queue: ${TASK_QUEUE}`)

    const runPromise = worker.run().catch((err) => {
      console.error('[temporal] Worker exited with error:', err?.message ?? err)
    })

    return {
      shutdown: async () => {
        worker.shutdown()
        await runPromise
        console.log('[temporal] Worker shut down')
      },
    }
  } catch (err: any) {
    console.warn('[temporal] Could not start worker:', err?.message ?? err)
    return null
  }
}
