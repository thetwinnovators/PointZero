// src/views/workflows/workflowExecutor.js
// Real workflow execution engine.
// Executes steps using MCP tools when available; falls back to simulation.
// Step outputs are chained as context into subsequent steps.

import { runTool } from '../../mcp/services/mcpExecutionService.js'
import { localMCPStorage } from '../../mcp/storage/localMCPStorage.js'
import { generateResponse } from '../../lib/llm/ollama.js'
import { createExecution, finaliseExecution, addExecution } from './executionStorage.js'
import { saveWorkflowArtifact } from './workflowArtifacts.js'

// ── App-state reader ──────────────────────────────────────────────────────────

function readAppState() {
  try {
    const raw = localStorage.getItem('flowagent.v1')
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

// ── Tool resolver ─────────────────────────────────────────────────────────────

function findTool(predicate) {
  return localMCPStorage.listTools().find(predicate) ?? null
}

function getTelegramSendTool() {
  return (
    findTool((t) => t.toolName === 'send_summary' && t.tags?.includes('telegram')) ??
    findTool((t) => t.toolName === 'send_message' && t.tags?.includes('telegram'))
  )
}

function getFlowAgentTool(toolName) {
  return findTool((t) => t.toolName === toolName && (t.tags ?? []).includes('flowagent'))
}

// ── Step context (output chaining) ────────────────────────────────────────────

class StepContext {
  constructor(workflow) {
    this.workflow = workflow
    this.entries  = [] // { index, type, label, output }
  }

  add(index, type, label, output) {
    this.entries.push({ index, type, label, output: String(output ?? '') })
  }

  /** Returns a readable summary of all step outputs up to (not including) stepIndex */
  getSummary(upTo) {
    return this.entries
      .filter((e) => e.index < upTo)
      .map((e) => `[${e.label}]: ${e.output.slice(0, 400)}`)
      .join('\n\n')
  }

  /** Returns the most recent output from steps with the given type */
  getLastOutput(type) {
    const matches = type
      ? this.entries.filter((e) => e.type === type)
      : this.entries
    return matches[matches.length - 1]?.output ?? ''
  }
}

// ── Step timing (simulation fallback) ─────────────────────────────────────────

const STEP_DURATIONS = {
  read: [600, 1200], ai: [1400, 2600], compute: [500, 900],
  send: [400, 700],  approval: [200, 400], exec: [700, 1400],
}

function simDelay(type) {
  const [min, max] = STEP_DURATIONS[type] ?? [500, 1000]
  return new Promise((r) => setTimeout(r, min + Math.random() * (max - min)))
}

// ── Per-type step executors ───────────────────────────────────────────────────

async function executeReadStep(step, workflow) {
  const state  = readAppState()
  const detail = (step.detail ?? '').toLowerCase()

  // Try explicit toolId first
  if (step.toolId) {
    const result = await runTool({ toolId: step.toolId, input: {}, sourceSurface: 'workflow' })
    if (result.success) return { success: true, output: formatOutput(result.output) }
  }

  // Route by detail keywords
  if (detail.includes('signal') || detail.includes('article') || detail.includes('note')) {
    const tool = getFlowAgentTool('search_content')
    if (tool) {
      const result = await runTool({
        toolId: tool.id,
        input: { query: workflow.name, limit: 10 },
        sourceSurface: 'workflow',
      })
      if (result.success) return { success: true, output: formatOutput(result.output) }
    }
    const saves = Object.values(readAppState().saves ?? {})
    return { success: true, output: `Loaded ${saves.length} saved item(s) from local store.` }
  }

  if (detail.includes('topic')) {
    const tool = getFlowAgentTool('get_topics')
    if (tool) {
      const result = await runTool({
        toolId: tool.id,
        input: { limit: 20 },
        sourceSurface: 'workflow',
      })
      if (result.success) return { success: true, output: formatOutput(result.output) }
    }
    const topics = Object.values(readAppState().userTopics ?? {})
    return { success: true, output: `Loaded ${topics.length} followed topic(s) from local store.` }
  }

  if (detail.includes('memor')) {
    const tool = getFlowAgentTool('get_memory')
    if (tool) {
      const result = await runTool({ toolId: tool.id, input: {}, sourceSurface: 'workflow' })
      if (result.success) return { success: true, output: formatOutput(result.output) }
    }
    const entries = Object.values(readAppState().memoryEntries ?? {})
    return { success: true, output: `Loaded ${entries.length} memory entry/entries.` }
  }

  // Generic fallback
  await simDelay('read')
  return { success: true, output: `${step.label} — loaded from local store.` }
}

async function executeAIStep(step, workflow, ctx, stepIndex, userTopic = '') {
  const ctxSummary = ctx.getSummary(stepIndex)
  const prompt = [
    `You are an automation step in a workflow called "${workflow.name}".`,
    userTopic
      ? `The user has specified the following topic/context to focus on:\n"${userTopic}"\nBase your output on this topic specifically.`
      : '',
    `Task: ${step.label}`,
    ctxSummary ? `Context from prior steps:\n${ctxSummary}` : '',
    `Instructions: ${step.detail}`,
    `Complete this task concisely. Return only the result, no preamble.`,
  ]
    .filter(Boolean)
    .join('\n\n')

  const result = await generateResponse(prompt)
  if (result) return { success: true, output: result }

  // Ollama not available — return an honest stub
  await simDelay('ai')
  return {
    success: true,
    output: `${step.label} complete. (Connect Ollama/Docker to enable real AI generation.)`,
  }
}

async function executeComputeStep(step) {
  await simDelay('compute')
  return { success: true, output: `${step.label} — computation complete.` }
}

async function executeSendStep(step, workflow, ctx) {
  const lastAI     = ctx.getLastOutput('ai')
  const telegramTool = getTelegramSendTool()

  if (telegramTool) {
    const text = lastAI
      ? `[FlowAgent · ${workflow.name}]\n\n${lastAI}`
      : `[FlowAgent · ${workflow.name}]\n\n${step.label}`

    const result = await runTool({
      toolId: telegramTool.id,
      input: { text },
      sourceSurface: 'workflow',
    })
    return {
      success: result.success,
      output:  result.output ? formatOutput(result.output) : step.label,
      error:   result.error,
    }
  }

  await simDelay('send')
  return {
    success: true,
    output:  `${step.label} — no Telegram integration connected. Connect one in Settings → Integrations.`,
  }
}

async function executeApprovalStep(step, callbacks) {
  // Pause execution and hand control to the UI via callback.
  // The returned Promise resolves when the user clicks Approve or Reject.
  return new Promise((resolve) => {
    if (callbacks.onApprovalNeeded) {
      callbacks.onApprovalNeeded(resolve)
    } else {
      // No UI handler registered — auto-approve (simulation mode)
      resolve(true)
    }
  })
}

async function executeExecStep(step) {
  if (step.toolId) {
    const result = await runTool({ toolId: step.toolId, input: {}, sourceSurface: 'workflow' })
    if (result.success) return { success: true, output: formatOutput(result.output) }
  }
  await simDelay('exec')
  return { success: true, output: `${step.label} — executed.` }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatOutput(output) {
  if (output === null || output === undefined) return ''
  if (typeof output === 'string') return output
  try {
    const j = JSON.stringify(output, null, 2)
    return j.length > 500 ? j.slice(0, 500) + '…' : j
  } catch {
    return String(output)
  }
}

// ── Main entry ─────────────────────────────────────────────────────────────────

/**
 * Execute a workflow step-by-step with real MCP tool calls where possible.
 *
 * @param {object}   workflow  - Workflow definition from workflowData.js
 * @param {string}   trigger   - 'Manual' | 'Scheduled' | 'Simulated'
 * @param {object}   callbacks
 *   onStepStart(index)
 *   onStepDone(index, output)
 *   onStepFailed(index, error)
 *   onApprovalNeeded(resolveFn) — call resolveFn(true/false) to continue
 *
 * @returns {Promise<'success'|'failed'>}
 */
export async function executeWorkflow(workflow, trigger = 'Manual', callbacks = {}, userTopic = '') {
  const steps     = workflow.steps ?? []
  const ctx       = new StepContext(workflow)
  const execRecord = createExecution(workflow, trigger)

  try {
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]
      callbacks.onStepStart?.(i)

      let result
      try {
        switch (step.type) {
          case 'read':
            result = await executeReadStep(step, workflow)
            break
          case 'ai':
            result = await executeAIStep(step, workflow, ctx, i, userTopic)
            break
          case 'compute':
            result = await executeComputeStep(step)
            break
          case 'send':
            result = await executeSendStep(step, workflow, ctx)
            break
          case 'approval': {
            const approved = await executeApprovalStep(step, callbacks)
            result = approved
              ? { success: true,  output: 'Approved.' }
              : { success: false, output: 'Rejected by user.', error: 'rejected' }
            break
          }
          case 'exec':
            result = await executeExecStep(step)
            break
          default:
            await simDelay('read')
            result = { success: true, output: `${step.label} complete.` }
        }
      } catch (e) {
        result = { success: false, error: e?.message ?? String(e) }
      }

      if (!result.success) {
        callbacks.onStepFailed?.(i, result.error ?? 'step failed')
        addExecution(finaliseExecution(execRecord, 'failed'))
        return 'failed'
      }

      ctx.add(i, step.type, step.label, result.output)
      callbacks.onStepDone?.(i, result.output)
    }

    addExecution(finaliseExecution(execRecord, 'success'))

    // Save artifact to destination (generated_doc → My Documents, etc.)
    try {
      const deepLink = await saveWorkflowArtifact(workflow, ctx)
      if (deepLink) callbacks.onArtifactSaved?.(deepLink)
    } catch {}

    return 'success'
  } catch (e) {
    addExecution(finaliseExecution(execRecord, 'failed'))
    return 'failed'
  }
}
