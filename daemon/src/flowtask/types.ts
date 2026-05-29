// daemon/src/flowtask/types.ts

export type TaskStatus =
  | 'draft' | 'scheduled' | 'queued' | 'awaiting_approval'
  | 'running' | 'completed' | 'failed' | 'cancelled' | 'skipped' | 'paused'

export type RunStatus =
  | 'queued' | 'awaiting_approval' | 'running'
  | 'completed' | 'failed' | 'cancelled' | 'skipped'

export type ScheduleType = 'cron' | 'once' | 'manual'
export type ChecklistStatus = 'pending' | 'active' | 'completed' | 'failed' | 'skipped'

export interface FlowTask {
  id: string
  title: string
  description: string | null
  goal: string | null
  scheduleType: ScheduleType
  cronExpr: string | null
  scheduledAt: number | null
  timezone: string
  enabled: boolean
  requiresApproval: boolean
  expectedDurationSec: number | null
  /** Deserialized from `tool_plan_json` TEXT column by the service layer. */
  toolPlan: string[] | null
  nextRunAt: number | null
  createdAt: number
  updatedAt: number
}

export interface FlowTaskRun {
  id: string
  taskId: string
  status: RunStatus
  startedAt: number | null
  completedAt: number | null
  durationMs: number | null
  resultSummary: string | null
  errorMessage: string | null
  triggerType: 'scheduler' | 'manual' | 'retry'
  createdAt: number
  updatedAt: number
}

export interface ChecklistItem {
  id: string
  taskId: string
  runId: string | null
  label: string
  orderIndex: number
  status: ChecklistStatus
  toolRef: string | null
  completedAt: number | null
  createdAt: number
}

export interface TaskEvent {
  id: number
  runId: string
  eventType: string
  message: string
  metadata: Record<string, unknown> | null
  createdAt: number
}

export interface TaskCreateInput {
  title: string
  description?: string | null
  goal?: string | null
  scheduleType: ScheduleType
  cronExpr?: string | null
  scheduledAt?: number | null
  timezone?: string
  enabled?: boolean
  requiresApproval?: boolean
  expectedDurationSec?: number | null
  toolPlan?: string[] | null
  checklist?: Array<{ label: string; toolRef?: string }>
}

export interface TaskUpdateInput {
  title?: string
  description?: string | null
  goal?: string | null
  scheduleType?: ScheduleType
  cronExpr?: string | null
  scheduledAt?: number | null
  timezone?: string
  enabled?: boolean
  requiresApproval?: boolean
  expectedDurationSec?: number | null
  toolPlan?: string[] | null
  checklist?: Array<{ label: string; toolRef?: string }>
}

/** Lightweight last-run summary built from denormalized task-row columns; id may be null. */
export type LatestRunSummary = Omit<FlowTaskRun, 'id'> & { id: string | null }

export interface TaskWithLatestRun extends FlowTask {
  latestRun: LatestRunSummary | null
  runCount: number
}

export interface RunDetail extends FlowTaskRun {
  task: FlowTask
  checklist: ChecklistItem[]
  events: TaskEvent[]
}
