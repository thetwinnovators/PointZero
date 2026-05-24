// src/views/workflows/workflowSeed.js
// Syncs system workflow steps to the daemon on first app load.
// The daemon seeds minimal metadata at boot; this adds full step definitions.
// Fire-and-forget — safe to call multiple times (idempotent via upsertSystemWorkflow).

import { WORKFLOWS } from './workflowData.js'
import { createWorkflow, listWorkflows, updateWorkflow } from './workflowApi.js'

let _seeded = false

export async function seedSystemWorkflowsToDaemon() {
  if (_seeded) return
  _seeded = true
  try {
    const { workflows: existing } = await listWorkflows({ isSystem: 'true' })
    const existingIds = new Set(existing.map((w) => w.id))
    for (const wf of WORKFLOWS) {
      if (!existingIds.has(wf.id)) {
        await createWorkflow({
          id: wf.id,
          name: wf.name,
          slug: wf.slug,
          description: wf.description,
          category: wf.category,
          triggerType: wf.triggerType === 'Scheduled' ? 'cron' : wf.triggerType === 'Event-based' ? 'event' : 'manual',
          scheduleType: wf.triggerType === 'Scheduled' ? 'cron' : 'manual',
          enabled: Boolean(wf.isEnabled),
          requiresApproval: wf.approvalMode === 'Approval required',
          isTemplate: Boolean(wf.isTemplate),
          isPinned: Boolean(wf.isPinned),
          isSystem: true,
          steps: wf.steps ?? [],
          requiredTools: wf.requiredTools ?? [],
          requiredIntegrations: wf.requiredIntegrations ?? [],
          createdBy: 'system',
        })
      } else {
        // Sync steps in case workflowData.js has been updated
        updateWorkflow(wf.id, { steps: wf.steps ?? [] }).catch(() => {})
      }
    }
  } catch {
    // Daemon offline — silent fail, localStorage keeps working
  }
}
