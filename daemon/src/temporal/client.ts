import { Connection, Client } from '@temporalio/client'
import type { MonitorPositionParams } from './workflows/monitorPosition.js'
import type { ResearchTopicParams } from './workflows/researchTopic.js'

const TASK_QUEUE  = 'flowagent-position-monitor'
const MONITOR_ID  = (positionId: string) => `position-monitor-${positionId}`

export interface ResearchStatus {
  status:   'running' | 'complete' | 'failed'
  summary?: string
}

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

  // ── Position monitoring ────────────────────────────────────────────────────

  async startMonitor(params: MonitorPositionParams): Promise<void> {
    if (!this.client) return
    try {
      await this.client.workflow.start('monitorPosition', {
        taskQueue:  TASK_QUEUE,
        workflowId: MONITOR_ID(params.positionId),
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
      const handle = this.client.workflow.getHandle(MONITOR_ID(positionId))
      await handle.cancel()
      console.log(`[temporal] Monitor cancelled for position ${positionId}`)
    } catch {
      // Workflow may have already completed — safe to ignore
    }
  }

  // ── Research workflows ─────────────────────────────────────────────────────

  /** Start a researchTopic workflow. The caller supplies a unique workflowId
   *  so it can poll getResearchResult() later. Non-throwing — throws only when
   *  Temporal is genuinely unreachable so the route can return 503. */
  async startResearch(workflowId: string, params: ResearchTopicParams): Promise<void> {
    if (!this.client) throw new Error('Temporal not available')
    await this.client.workflow.start('researchTopic', {
      taskQueue:  TASK_QUEUE,
      workflowId,
      args:       [params],
    })
    console.log(`[temporal] Research started: "${params.query}" (${workflowId})`)
  }

  /** Poll the workflow run status. Returns the markdown summary when complete. */
  async getResearchResult(workflowId: string): Promise<ResearchStatus> {
    if (!this.client) throw new Error('Temporal not available')
    const handle = this.client.workflow.getHandle(workflowId)
    const desc   = await handle.describe()
    const name   = desc.status.name   // 'RUNNING' | 'COMPLETED' | 'FAILED' | …

    if (name === 'COMPLETED') {
      const summary = (await handle.result()) as string
      return { status: 'complete', summary }
    }
    if (name === 'FAILED' || name === 'TERMINATED' || name === 'TIMED_OUT' || name === 'CANCELLED') {
      return { status: 'failed' }
    }
    return { status: 'running' }
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────────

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
