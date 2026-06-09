import { Connection, Client } from '@temporalio/client'
import type { MonitorPositionParams } from './workflows/monitorPosition.js'

const TASK_QUEUE  = 'flowagent-position-monitor'
const WORKFLOW_ID = (positionId: string) => `position-monitor-${positionId}`

/** Thin wrapper around the Temporal client.  Optional — the daemon works
 *  without Temporal; this class is a no-op when the server is unreachable. */
export class PositionMonitor {
  private connection: Connection | null = null
  private client:     Client     | null = null
  private ready = false

  async connect(address = 'localhost:7233'): Promise<void> {
    try {
      this.connection = await Connection.connect({ address })
      this.client     = new Client({ connection: this.connection })
      this.ready      = true
      console.log(`[temporal] Connected to Temporal server at ${address}`)
    } catch (err: any) {
      console.warn(`[temporal] Could not connect to Temporal (${address}): ${err?.message ?? err}`)
      console.warn('[temporal] Position monitors will not be durable across daemon restarts.')
      this.ready = false
    }
  }

  async startMonitor(params: MonitorPositionParams): Promise<void> {
    if (!this.client) return
    try {
      await this.client.workflow.start('monitorPosition', {
        taskQueue:  TASK_QUEUE,
        workflowId: WORKFLOW_ID(params.positionId),
        args:       [params],
      })
      console.log(`[temporal] Monitor started for ${params.symbol} (${params.positionId})`)
    } catch (err: any) {
      console.warn(`[temporal] startMonitor(${params.symbol}) failed:`, err?.message ?? err)
    }
  }

  async cancelMonitor(positionId: string): Promise<void> {
    if (!this.client) return
    try {
      const handle = this.client.workflow.getHandle(WORKFLOW_ID(positionId))
      await handle.cancel()
      console.log(`[temporal] Monitor cancelled for position ${positionId}`)
    } catch {
      // Workflow may have already completed — safe to ignore
    }
  }

  async close(): Promise<void> {
    if (this.connection) {
      await this.connection.close()
      this.connection = null
      this.client = null
      this.ready = false
    }
  }

  get isReady(): boolean { return this.ready }
}
