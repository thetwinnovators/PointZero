// src/views/workflows/executionStorage.js
// localStorage store for workflow execution history.

const EXEC_KEY = 'flowagent.workflow.executions'
const MAX_STORED = 50

export function getExecutions() {
  try {
    return JSON.parse(localStorage.getItem(EXEC_KEY) ?? '[]')
  } catch {
    return []
  }
}

export function addExecution(exec) {
  const execs = getExecutions()
  const next = [exec, ...execs].slice(0, MAX_STORED)
  localStorage.setItem(EXEC_KEY, JSON.stringify(next))
  return next
}

/** Produce a fresh execution record (status: 'running' → caller updates to 'success'/'failed'). */
export function createExecution(workflow, trigger = 'Manual') {
  return {
    id: `exec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    workflowId:   workflow.id,
    workflowName: workflow.name,
    category:     workflow.category,
    trigger,
    status:       'running',
    startedAt:    Date.now(),
    finishedAt:   null,
    durationMs:   null,
    stepCount:    (workflow.steps ?? []).length,
  }
}

export function finaliseExecution(exec, status) {
  const finishedAt = Date.now()
  return { ...exec, status, finishedAt, durationMs: finishedAt - exec.startedAt }
}
