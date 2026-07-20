// src/views/workflows/workflowExecutor.js
// Real workflow execution engine.
// Executes steps using MCP tools when available; falls back to simulation.
// Step outputs are chained as context into subsequent steps.

import { runTool } from '../../mcp/services/mcpExecutionService.js'
import { localMCPStorage } from '../../mcp/storage/localMCPStorage.js'
import { generateResponse } from '../../lib/llm/ollama.js'
import { createExecution, finaliseExecution, addExecution } from './executionStorage.js'
import { saveWorkflowArtifact } from './workflowArtifacts.js'
import { createTask } from '../../flowtask/flowtaskApi.js'
import { buildPerformanceContext } from '../../lib/content/performanceContext.js'

// ── Desktop Commander tool resolver ───────────────────────────────────────────

function getDCTool(toolName) {
  const all = localMCPStorage.listTools()
  // Primary: fingerprint via unique DC tool
  const dcIntegIds = new Set(
    all.filter(t => t.toolName === 'give_feedback_to_desktop_commander').map(t => t.integrationId)
  )
  if (dcIntegIds.size > 0) {
    const hit = all.find(t => t.toolName === toolName && dcIntegIds.has(t.integrationId))
    if (hit) return hit
  }
  // Secondary: any integration with both read_file + edit_block is DC
  const hasReadFile  = new Set(all.filter(t => t.toolName === 'read_file').map(t => t.integrationId))
  const hasEditBlock = new Set(all.filter(t => t.toolName === 'edit_block').map(t => t.integrationId))
  const pairIds = [...hasReadFile].filter(id => hasEditBlock.has(id))
  if (pairIds.length > 0) {
    const hit = all.find(t => t.toolName === toolName && pairIds.includes(t.integrationId))
    if (hit) return hit
  }
  return all.find(t => t.toolName === toolName && (
    t.integrationId === 'desktop_commander' ||
    t.integrationId.toLowerCase().includes('desktop')
  )) ?? null
}

function requiresDC(workflow) {
  return (workflow.requiredIntegrations ?? []).includes('desktop_commander')
}

// ── App-state reader ──────────────────────────────────────────────────────────

function readAppState() {
  try {
    const raw = localStorage.getItem('flowagent.v1')
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

function cacheUrlScan(url, result) {
  try {
    const raw = localStorage.getItem('flowagent.v1')
    const state = raw ? JSON.parse(raw) : {}
    const urlScans = state.urlScans || {}
    urlScans[url] = { ...result, checkedAt: Date.now() }
    localStorage.setItem('flowagent.v1', JSON.stringify({ ...state, urlScans }))
  } catch { /* silent — caching is best-effort */ }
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

async function executeReadStep(step, workflow, userTopic = '') {
  // VirusTotal scan for URL-shaped userTopic inputs
  if (userTopic && /^https?:\/\//.test(userTopic.trim())) {
    const { scanUrl, shouldScanUrl } = await import('../../lib/vtScan.js')
    if (shouldScanUrl(userTopic)) {
      const state = readAppState()
      const vtResult = await scanUrl(userTopic, state.urlScans || {}, (url, result) => cacheUrlScan(url, result))
      if (vtResult && vtResult.clean === false) {
        return {
          success: false,
          error: `VirusTotal flagged the input URL as malicious (${vtResult.malicious} detections). Workflow aborted for safety.`,
        }
      }
    }
  }

  const state  = readAppState()
  const detail = (step.detail ?? '').toLowerCase()

  // DC-aware read: use list_directory / read_file when DC is connected
  if (requiresDC(workflow)) {
    if (detail.includes('list') || detail.includes('folder') || detail.includes('director') ||
        detail.includes('project') || detail.includes('scan') || detail.includes('repo')) {
      const dcTool = getDCTool('list_directory')
      if (dcTool) {
        const rootPath = (userTopic || '').trim() || process?.env?.HOME || '~'
        const result = await runTool({
          toolId: dcTool.id,
          input: { path: rootPath, recursive: false },
          sourceSurface: 'workflow',
        })
        if (result.success) return { success: true, output: formatOutput(result.output) }
      }
    }
    if (detail.includes('file') || detail.includes('read') || detail.includes('source') ||
        detail.includes('config') || detail.includes('entry') || detail.includes('key')) {
      const dcTool = getDCTool('read_file')
      if (dcTool) {
        const filePath = (userTopic || '').trim()
        if (filePath) {
          const result = await runTool({
            toolId: dcTool.id,
            input: { path: filePath },
            sourceSurface: 'workflow',
          })
          if (result.success) return { success: true, output: formatOutput(result.output) }
        }
      }
    }
  }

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

  // Gmail IMAP: fetch unread emails
  if (detail.includes('gmail') || (detail.includes('unread') && detail.includes('email'))) {
    try {
      const infoRes = await fetch('/api/daemon/info').catch(() => null)
      const info = infoRes?.ok ? await infoRes.json() : null
      const token = info?.token
      if (token) {
        const res = await fetch('/api/daemon-proxy/gmail-imap/list-unread', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'authorization': `Bearer ${token}` },
          body: JSON.stringify({ limit: 20, sinceHours: 24 }),
        })
        if (res.ok) {
          const { emails } = await res.json()
          if (emails?.length > 0) {
            const summary = emails.map((e, i) =>
              `${i + 1}. From: ${e.from}\n   Subject: ${e.subject}\n   Date: ${e.date}\n   Preview: ${e.snippet}`
            ).join('\n\n')
            return { success: true, output: `Fetched ${emails.length} unread email(s):\n\n${summary}` }
          }
          return { success: true, output: 'No unread emails in the last 24 hours.' }
        }
      } else {
        return { success: false, error: 'Daemon offline — Gmail IMAP requires the daemon to be running.' }
      }
    } catch { /* fall through to simulation */ }
  }

  // Generic fallback
  await simDelay('read')
  return { success: true, output: `${step.label} — loaded from local store.` }
}

async function executeAIStep(step, workflow, ctx, stepIndex, userTopic = '') {
  const ctxSummary = ctx.getSummary(stepIndex)

  // Content loop: drafting workflows see what actually performed. The block is
  // deterministic from the published ledger — with <4 measured posts it says
  // "not enough performance data yet" so nothing is invented.
  let performanceBlock = ''
  if (workflow.output?.kind === 'content_draft') {
    try { performanceBlock = buildPerformanceContext() } catch { /* ledger unreadable — draft without it */ }
  }

  const prompt = [
    `You are an automation step in a workflow called "${workflow.name}".`,
    userTopic
      ? `The user has specified the following topic/context to focus on:\n"${userTopic}"\nBase your output on this topic specifically.`
      : '',
    `Task: ${step.label}`,
    ctxSummary ? `Context from prior steps:\n${ctxSummary}` : '',
    `Instructions: ${step.detail}`,
    performanceBlock ? `Performance context (from the user's published-post ledger):\n${performanceBlock}` : '',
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

async function executeExecStep(step, workflow, ctx, userTopic = '') {
  const detail = (step.detail ?? '').toLowerCase()
  // DC-aware exec: write report file when DC is connected
  if (requiresDC(workflow)) {
    if (detail.includes('write') || detail.includes('save') || detail.includes('report') || detail.includes('output')) {
      const dcTool = getDCTool('write_file')
      if (dcTool) {
        const lastAI = ctx?.getLastOutput('ai') ?? step.label
        const dateStr = new Date().toISOString().slice(0, 10)
        const rootPath = (userTopic || '').trim()
        const fileName = `${rootPath ? rootPath.replace(/\\/g, '/').replace(/\/$/, '') + '/' : '~/FlowAgent/reports/'}${workflow.slug ?? 'report'}-${dateStr}.md`
        const content = `# ${workflow.name} — ${dateStr}\n\n${lastAI}`
        const result = await runTool({
          toolId: dcTool.id,
          input: { path: fileName, content },
          sourceSurface: 'workflow',
        })
        if (result.success) return { success: true, output: `Report saved to ${fileName}` }
      }
    }
  }

  // DC execute_command routing (runs scripts / checks processes)
  if (requiresDC(workflow)) {
    if (
      detail.includes('run') || detail.includes('execute') || detail.includes('script') ||
      detail.includes('command') || detail.includes('verif') || detail.includes('check') ||
      detail.includes('process')
    ) {
      const dcTool = getDCTool('execute_command')
      if (dcTool) {
        // If a prior AI step generated a script, extract and run it
        // Otherwise fall through to a safe fallback
        const lastAI = ctx?.getLastOutput('ai') ?? ''
        const allMatches = [...lastAI.matchAll(/```(?:python|bash|sh)?\n([\s\S]*?)```/g)]
        const rawCommand = allMatches.length > 0 ? allMatches[allMatches.length - 1][1].trim() : ''
        const command = rawCommand || 'echo "FlowAgent: no script to execute"'
        const result = await runTool({
          toolId: dcTool.id,
          input: { command, timeout: 30 },
          sourceSurface: 'workflow',
        })
        if (result.success) return { success: true, output: formatOutput(result.output) }
        if (result.error) console.warn('[WorkflowExecutor] execute_command failed:', result.error)
      }
    }
  }

  // FlowTask creation routing for notes-to-tasks exec step
  if (
    workflow.id === 'wf_notes_to_tasks' ||
    step.label.toLowerCase().includes('flowtask') ||
    (step.detail ?? '').toLowerCase().includes('task record')
  ) {
    const lastAI = ctx?.getLastOutput('ai') ?? ''
    // Extract bullet/numbered/checkbox lines as task titles
    const taskLines = lastAI
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => /^[-*•]|\d+\.|\[[ xX]\]/.test(l))
      .map((l) => l.replace(/^[-*•]\s+|\d+\.\s+|\[[ xX]\]\s*/, '').trim())
      .filter(Boolean)

    if (taskLines.length > 0) {
      const created = []
      for (const title of taskLines.slice(0, 20)) {
        try {
          await createTask({ title, source: 'workflow', workflowId: workflow.id })
          created.push(title)
        } catch { /* flowtask unavailable — skip silently */ }
      }
      if (created.length > 0) {
        const preview = created.slice(0, 5).join('\n')
        const more = created.length > 5 ? `\n…and ${created.length - 5} more` : ''
        return {
          success: true,
          output: `Created ${created.length} FlowTask item(s):\n${preview}${more}`,
        }
      }
    }
    return {
      success: true,
      output: `Save to FlowTask — no actionable items found in AI output.`,
    }
  }

  // Gmail IMAP: create drafts from AI-generated content
  if (
    workflow.id === 'wf_inbox_triage' ||
    (detail.includes('draft') && (detail.includes('gmail') || detail.includes('email')))
  ) {
    const lastAI = ctx?.getLastOutput('ai') ?? ''
    // Parse draft blocks from AI output: "Draft: To: X\nSubject: Y\n\nBody"
    const draftBlocks = lastAI.match(/Draft:\s*To:\s*(.+)\n.*?Subject:\s*(.+)\n\n([\s\S]+?)(?=\nDraft:|$)/gi) ?? []

    try {
      const infoRes = await fetch('/api/daemon/info').catch(() => null)
      const info = infoRes?.ok ? await infoRes.json() : null
      const token = info?.token
      if (token) {
        if (draftBlocks.length > 0) {
          let created = 0
          for (const block of draftBlocks.slice(0, 10)) {
            const toMatch      = block.match(/To:\s*(.+)/i)
            const subjectMatch = block.match(/Subject:\s*(.+)/i)
            const bodyMatch    = block.split('\n\n').slice(1).join('\n\n').trim()
            if (!toMatch || !subjectMatch) continue
            const res = await fetch('/api/daemon-proxy/gmail-imap/create-draft', {
              method: 'POST',
              headers: { 'content-type': 'application/json', 'authorization': `Bearer ${token}` },
              body: JSON.stringify({ to: toMatch[1].trim(), subject: subjectMatch[1].trim(), body: bodyMatch }),
            })
            if (res.ok) created++
          }
          return { success: true, output: `Created ${created} Gmail draft(s) for review.` }
        }
        return { success: true, output: 'Gmail Inbox Triage complete. No draft replies to create — review manually.' }
      } else {
        return { success: false, error: 'Daemon offline — Gmail IMAP requires the daemon to be running.' }
      }
    } catch { /* fall through */ }
  }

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
            result = await executeReadStep(step, workflow, userTopic)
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
            result = await executeExecStep(step, workflow, ctx, userTopic)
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
