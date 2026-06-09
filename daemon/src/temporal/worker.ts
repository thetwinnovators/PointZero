import { Worker } from '@temporalio/worker'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import type { MonitorDeps } from './activities/positionActivities.js'
import { createPositionActivities } from './activities/positionActivities.js'
import { createResearchActivities } from './activities/researchActivities.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname  = dirname(__filename)

const TASK_QUEUE = 'flowagent-position-monitor'

export interface TemporalWorkerHandle {
  shutdown(): Promise<void>
}

/** Start the Temporal worker.  Returns a handle to shut it down gracefully.
 *  Non-throwing — if Temporal server is unreachable the worker silently skips.
 *
 *  Handles both workflow types:
 *    - monitorPosition  (position stop/target monitoring)
 *    - researchTopic    (multi-source web research → Ollama summary)
 */
export async function startTemporalWorker(deps: MonitorDeps): Promise<TemporalWorkerHandle | null> {
  try {
    // Point to the index so Temporal bundles ALL workflow files in one pass
    const workflowsPath = join(__dirname, 'workflows', 'index.ts')

    // Research activities share the emitEvent channel from MonitorDeps
    const researchDeps = { emitEvent: deps.emitEvent }

    const worker = await Worker.create({
      workflowsPath,
      activities: {
        ...createPositionActivities(deps),
        ...createResearchActivities(researchDeps),
      },
      taskQueue: TASK_QUEUE,
    })

    console.log(`[temporal] Worker created — task queue: ${TASK_QUEUE} (position + research)`)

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
