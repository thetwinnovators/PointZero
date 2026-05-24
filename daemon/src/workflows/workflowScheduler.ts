// daemon/src/workflows/workflowScheduler.ts
import type { WorkflowService } from './workflowService.js'
import type { NotificationService } from '../notifications/notificationService.js'

const TICK_INTERVAL_MS = 60_000

export class WorkflowScheduler {
  private timer: ReturnType<typeof setInterval> | null = null
  private ticking = false

  constructor(
    private readonly svc: WorkflowService,
    private readonly notif: NotificationService,
    private readonly intervalMs = TICK_INTERVAL_MS,
  ) {}

  start(): void {
    if (this.timer) return
    // Tick immediately on start, then on interval
    this.tick().catch((e) => console.error('[WorkflowScheduler] tick error', e))
    this.timer = setInterval(() => this.tick().catch((e) => console.error('[WorkflowScheduler] tick error', e)), this.intervalMs)
  }

  stop(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null }
    this.ticking = false
  }

  private async tick(): Promise<void> {
    // Guard against overlapping ticks if processing takes > intervalMs
    if (this.ticking) return
    this.ticking = true
    try {
      const due = this.svc.getDueWorkflows()
      for (const wf of due) {
        try {
          // Create a run record so the browser can track execution state
          const run = this.svc.createRun(wf.id, 'scheduler')

          // Emit a notification so the browser knows this workflow is due
          await this.notif.emit({
            eventType: 'workflow_due',
            severity: 'info',
            title: wf.name,
            body: 'Scheduled workflow is ready to run.',
            sourceLabel: 'Workflow Scheduler',
            sourceType: 'scheduler',
            sourceId: wf.id,
            deepLink: `/workflows?run=${run.id}`,
          }).catch(() => {})

          // Advance the cron cursor so next tick doesn't re-fire the same workflow
          this.svc.advanceNextRunAt(wf.id)
        } catch (err: any) {
          console.error('[WorkflowScheduler] workflow failed:', wf.id, err?.message ?? err)
        }
      }
    } finally {
      this.ticking = false
    }
  }
}
