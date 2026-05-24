// daemon/src/workflows/types.ts

export interface WorkflowStep {
  id: string
  type: 'read' | 'search' | 'ai' | 'approval' | 'action' | 'notify'
  label: string
  detail?: string
  toolRef?: string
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
  lastOutcome: 'success' | 'failure' | 'pending' | null
  createdBy: string
  createdAt: number
  updatedAt: number
}

export interface WorkflowRun {
  id: string
  workflowId: string
  status: 'pending' | 'running' | 'success' | 'failure' | 'cancelled'
  triggerType: 'scheduler' | 'manual' | 'retry'
  startedAt: number | null
  completedAt: number | null
  durationMs: number | null
  resultSummary: string | null
  errorMessage: string | null
  createdAt: number
  updatedAt: number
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
