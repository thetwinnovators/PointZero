// daemon/src/flowtask/taskScheduler.ts
import type { TaskService } from './taskService.js'
import type { NotificationService } from '../notifications/notificationService.js'

export class TaskScheduler {
  private timer: ReturnType<typeof setInterval> | null = null
  private ticking = false

  constructor(
    private readonly svc: TaskService,
    private readonly notifSvc: NotificationService,
    private readonly intervalMs = 60_000,
  ) {}

  start(): void {
    if (this.timer) return
    // Tick immediately on start, then on interval
    this.tick().catch((e) => console.error('[TaskScheduler] tick error', e))
    this.timer = setInterval(() => this.tick().catch((e) => console.error('[TaskScheduler] tick error', e)), this.intervalMs)
  }

  stop(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null }
    this.ticking = false
  }

  async tick(): Promise<void> {
    // Guard against overlapping ticks if a task takes > intervalMs
    if (this.ticking) return
    this.ticking = true
    try {
      const dueTasks = this.svc.getDueTasks()
      for (const task of dueTasks) {
        try {
          const run = this.svc.executeRun(task.id, 'scheduler')
          await this.notifSvc.emit({
            eventType: 'task_completed',
            severity: 'success',
            title: `Task completed: ${task.title}`,
            taskTitle: task.title,
            sourceLabel: 'Scheduler',
            sourceType: 'scheduler',
            sourceId: task.id,
            body: run.resultSummary ?? undefined,
            resultSummary: run.resultSummary ?? undefined,
            durationMs: run.durationMs ?? undefined,
            deepLink: `/tasks/${task.id}`,
          }).catch(() => {})
        } catch (err: any) {
          console.error('[TaskScheduler] task failed:', task.id, err?.message ?? err)
          await this.notifSvc.emit({
            eventType: 'task_failed',
            severity: 'warning',
            title: `Task failed: ${task.title}`,
            taskTitle: task.title,
            sourceLabel: 'Scheduler',
            sourceType: 'scheduler',
            sourceId: task.id,
            body: err?.message ?? String(err),
            deepLink: `/tasks/${task.id}`,
          }).catch(() => {})
        }
      }
    } finally {
      this.ticking = false
    }
  }
}
