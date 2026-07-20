// daemon/src/workflows/types.ts

// Step types: the daemon originally used read/search/ai/approval/action/notify;
// the frontend editor stores read/ai/compute/send/approval/exec. Both unions are
// accepted (one schema, validated on write — workflows redesign spec §3.1).
export const WORKFLOW_STEP_TYPES = [
  'read', 'search', 'ai', 'approval', 'action', 'notify',
  'compute', 'send', 'exec',
] as const

export type WorkflowStepType = typeof WORKFLOW_STEP_TYPES[number]

export interface WorkflowStep {
  id: string
  type: WorkflowStepType
  label: string
  detail?: string
  toolRef?: string
  /** Frontend name for toolRef (e.g. 'telegram_send_message', 'http.get'). */
  toolId?: string
  /** Optional params for daemon-native tool execution. */
  params?: Record<string, unknown>
}

export interface Workflow {
  id: string
  name: string
  slug: string
  description: string | null
  category: string | null
  triggerType: 'manual' | 'cron' | 'once' | 'event'
  scheduleType: 'manual' | 'cron' | 'once'
  cronExpr: string | null
  scheduledAt: number | null
  timezone: string
  enabled: boolean
  requiresApproval: boolean
  isTemplate: boolean
  isPinned: boolean
  isSystem: boolean
  steps: WorkflowStep[]
  requiredTools: string[]
  requiredIntegrations: string[]
  nextRunAt: number | null
  lastRunAt: number | null
  lastOutcome: 'success' | 'partial' | 'failure' | 'pending' | null
  createdBy: string
  createdAt: number
  updatedAt: number
}

export type WorkflowRunStatus =
  | 'pending'
  | 'running'
  | 'awaiting_approval'
  | 'success'
  | 'partial'
  | 'failure'
  | 'cancelled'

export interface WorkflowRun {
  id: string
  workflowId: string
  status: WorkflowRunStatus
  triggerType: 'scheduler' | 'manual' | 'retry'
  startedAt: number | null
  completedAt: number | null
  durationMs: number | null
  resultSummary: string | null
  errorMessage: string | null
  createdAt: number
  updatedAt: number
}

export type WorkflowStepRunStatus =
  | 'running'
  | 'success'
  | 'failed'
  | 'skipped_no_integration'
  | 'awaiting_approval'

export interface WorkflowStepRun {
  id: string
  runId: string
  stepId: string
  stepType: string
  status: WorkflowStepRunStatus
  startedAt: number | null
  endedAt: number | null
  error: string | null
  outputDigest: string | null
}

export interface WorkflowCreateInput {
  id?: string
  name: string
  slug?: string
  description?: string
  category?: string
  triggerType?: Workflow['triggerType']
  scheduleType?: Workflow['scheduleType']
  cronExpr?: string
  scheduledAt?: number
  timezone?: string
  enabled?: boolean
  requiresApproval?: boolean
  isTemplate?: boolean
  isPinned?: boolean
  isSystem?: boolean
  steps?: WorkflowStep[]
  requiredTools?: string[]
  requiredIntegrations?: string[]
  createdBy?: string
}

export interface WorkflowUpdateInput {
  name?: string
  slug?: string
  description?: string
  category?: string
  triggerType?: Workflow['triggerType']
  scheduleType?: Workflow['scheduleType']
  cronExpr?: string | null
  scheduledAt?: number | null
  timezone?: string
  enabled?: boolean
  requiresApproval?: boolean
  isTemplate?: boolean
  isPinned?: boolean
  steps?: WorkflowStep[]
  requiredTools?: string[]
  requiredIntegrations?: string[]
}
