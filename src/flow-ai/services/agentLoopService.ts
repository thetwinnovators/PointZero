import { chatJson } from '../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { localMCPStorage } from '../../mcp/storage/localMCPStorage.js'
import { runTool } from '../../mcp/services/mcpExecutionService.js'
import { discoverTools } from '../../mcp/services/mcpToolRegistry.js'
import { listAvailableApiKeyTools } from '../../mcp/services/apiKeyTools.js'
import { pickBetterOllamaModel } from '../../diagnostics/errorFixer.js'
import { writeAgentResult } from '../../mcp/services/mcpMemoryService.js'
import { buildAgentSystemPrompt } from './agentSystemPrompt.js'
import { captureError } from '../../diagnostics/errorStore.js'

// ─── Tool auto-refresh ────────────────────────────────────────────────────────
// Tools are only cached when the user visits Connections and reconnects the
// integration by hand. Refresh them before every agent run so the catalog is
// current without a manual step.
//
// This used to refresh docker-mcp alone. FlowAgent's OWN provider was never
// discovered, so integ_flowagent sat marked "connected" with zero tools while
// Docker MCP contributed 91 — the agent could search the open web but could not
// read the user's topics, saved articles or memory. In a research workspace that
// is exactly backwards, and it presented as the model claiming a capability was
// missing when the capability was implemented and simply never registered.
const AUTO_REFRESH_TYPES = ['flowagent', 'docker-mcp']

async function refreshAgentTools(): Promise<void> {
  const integrations = localMCPStorage
    .listIntegrations()
    .filter((i) => AUTO_REFRESH_TYPES.includes(i.type))

  // Independently, so a stalled daemon cannot cost us the local provider —
  // flowagent's listTools is a static array and always resolves immediately.
  await Promise.all(integrations.map(async (integ) => {
    try {
      await Promise.race([
        discoverTools({ ...integ, status: 'connected' }).then(() => {
          // Mark connected so the tools pass the connectedIds filter inside
          // buildAgentSystemPrompt.
          localMCPStorage.updateIntegration(integ.id, { status: 'connected' })
        }),
        new Promise<void>((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000)),
      ])
    } catch { /* unreachable or timed out — fall back to cached tools */ }
  }))
}

// ─── Public types ─────────────────────────────────────────────────────────────

export type AgentStep =
  | { type: 'thought'; text: string; step: number }
  | { type: 'tool_selected'; toolName: string; step: number }
  | { type: 'step_done'; toolName: string; resultSummary: string; step: number }
  | { type: 'denied'; toolName: string; step: number }
  | { type: 'done'; answer: string }

export interface PendingApprovalState {
  toolName: string
  integrationId: string
  inputSummary: string
}

export type AgentEvent =
  | AgentStep
  | {
      type: 'awaiting_approval'
      pendingApproval: PendingApprovalState
      approve: () => void
      deny: () => void
    }
  | { type: 'file_read'; path: string; content: string; step: number }
  | { type: 'shell_exec'; command: string; stdout: string; stderr: string; step: number }

export interface MemoryContextEntry {
  category: string
  content: string
}

export interface RunAgentLoopOptions {
  ctrl: AbortController
  memoryContext?: MemoryContextEntry[]
  pinnedToolIds?: string[]
  onEvent: (event: AgentEvent) => void
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

const MAX_STEPS = 15

interface ModelResponse {
  thought: string
  action: 'tool' | 'answer'
  toolId?: string
  toolInput?: Record<string, unknown>
  answer?: string
}

function isValidResponse(v: unknown): v is ModelResponse {
  if (!v || typeof v !== 'object') return false
  const r = v as Record<string, unknown>
  return typeof r.thought === 'string' && (r.action === 'tool' || r.action === 'answer')
}

/**
 * A one-line description of what a tool returned, for the step timeline.
 *
 * This is display only — the model receives the full JSON separately — so it
 * should read like a status line, not like a payload. Slicing raw JSON to 200
 * characters put `[{"savedAt":"2026-04-29T06:33:09.350Z","item":{"id":"searxng…`
 * in front of the user while they waited, which is noise at exactly the moment
 * they are trying to tell whether anything is happening.
 */
export function summariseResult(result: unknown): string {
  if (result === undefined || result === null) return 'No output'
  if (typeof result === 'string') {
    const s = result.trim()
    return s.length > 160 ? `${s.slice(0, 160)}…` : (s || 'Empty result')
  }
  if (Array.isArray(result)) {
    if (!result.length) return 'No matches'
    const label = (v: unknown): string | null => {
      if (!v || typeof v !== 'object') return null
      const o = v as Record<string, any>
      const t = o.title ?? o.name ?? o.label ?? o.item?.title ?? o.item?.name
      return typeof t === 'string' && t.trim() ? t.trim() : null
    }
    const first = label(result[0])
    const noun = `${result.length} item${result.length === 1 ? '' : 's'}`
    return first
      ? `${noun} — first: ${first.length > 90 ? `${first.slice(0, 90)}…` : first}`
      : noun
  }
  if (typeof result === 'object') {
    const o = result as Record<string, any>
    const t = o.title ?? o.name ?? o.message ?? o.status
    if (typeof t === 'string' && t.trim()) return t.trim().slice(0, 160)
    const keys = Object.keys(o)
    return keys.length ? `Returned ${keys.slice(0, 5).join(', ')}` : 'Empty result'
  }
  return String(result).slice(0, 160)
}

/**
 * Claims of work already done.
 *
 * Asked to "search my topics for agentic AI and then summarise what you find",
 * the loop answered "I have initiated a web search for 'agentic AI.' Here are
 * some key findings from recent articles and discussions:" — and then listed
 * nothing. No tool had run; the execution records were empty. The model
 * narrated the work instead of doing it, and the loop accepted that as an
 * answer, which is worse than failing: a failure is visible.
 *
 * Exported for testing. The phrasing set is what decides whether a fabricated
 * claim is caught, so it is checkable directly.
 */
// `I(?:'ve|\s+have)?` rather than `I (?:have |'ve )?` — the earlier version
// required a space after "I", so every contraction walked straight through:
// "I've checked the knowledge base" and "I've sent the message" both read as
// honest answers. Contractions are exactly what a model reaches for.
const CLAIM_SUBJECT = String.raw`\bI(?:'ve|\s+have)?\s+(?:already\s+)?`

export const ACTION_CLAIM_PATTERNS = [
  new RegExp(`${CLAIM_SUBJECT}(?:searched|looked up|checked|queried|fetched|retrieved|found|read|scanned)\\b`, 'i'),
  new RegExp(`${CLAIM_SUBJECT}(?:initiated|started|performed|run|ran|executed|completed|carried out)\\b`, 'i'),
  new RegExp(`${CLAIM_SUBJECT}(?:added|created|saved|sent|posted|scheduled|updated|deleted)\\b`, 'i'),
  /\bhere (?:are|is) (?:the|some|a few)\b.*\b(?:results?|findings?|matches|items|highlights)\b/i,
  /\b(?:based on|according to) (?:my|the) (?:search|results|findings|query|lookup)\b/i,
]

export function claimsCompletedAction(text: string): boolean {
  const t = String(text ?? '')
  return ACTION_CLAIM_PATTERNS.some((re) => re.test(t))
}

// ─── Main loop ────────────────────────────────────────────────────────────────

export async function runAgentLoop(
  text: string,
  options: RunAgentLoopOptions,
): Promise<{ steps: AgentStep[]; finalAnswer: string }> {
  const { ctrl, memoryContext = [], pinnedToolIds = [], onEvent } = options

  // Refresh before building the system prompt so both FlowAgent's own data
  // tools and the Docker MCP tools are in the catalog without a manual reconnect.
  await refreshAgentTools()

  // API-key tools (Buffer, Higgsfield) live outside localMCPStorage — fetch the
  // available set so Flow.AI is aware of them and can select + execute them.
  const apiKeyTools = await listAvailableApiKeyTools()
  const findTool = (id: string) =>
    localMCPStorage.listTools().find((t) => t.id === id) ??
    apiKeyTools.find((t) => t.id === id) ??
    null

  const systemPrompt = buildAgentSystemPrompt(memoryContext, pinnedToolIds, apiKeyTools, text)
  const messages: Array<{ role: string; content: string }> = [
    { role: 'user', content: text },
  ]

  const steps: AgentStep[] = []
  let finalAnswer = ''
  let step = 0
  // Real tool executions only. `steps.filter(type === 'step_done')` is not a
  // usable proxy: the re-prompt paths emit step_done too, so counting those
  // would let a fabricated claim look supported by the correction that caught it.
  let toolsExecuted = 0
  // One correction per run, so a model that keeps re-asserting the claim cannot
  // spin the loop.
  let claimCorrected = false

  function emit(event: AgentStep): void {
    steps.push(event)
    onEvent(event)
  }

  // ── Docker MCP pre-flight ──────────────────────────────────────────────────
  // If the user is asking for a Docker MCP action (video generation, code
  // execution) but no Docker MCP tools are cached yet, skip the JSON agent
  // loop entirely and explain how to connect — avoids the cryptic
  // "model returned unexpected output" failure that happens when the system
  // prompt contains "(no tools connected)" and the model can't produce JSON.
  const DOCKER_ACTION_RE = /\b(generate|create|make|produce)\s+(?:a\s+)?(?:short\s+)?video\b|\brun\s+(?:this\s+)?(?:python|script|code)\b|\bexecute\s+(?:this\s+)?(?:code|script)\b/i
  if (DOCKER_ACTION_RE.test(text)) {
    const dockerInteg = localMCPStorage.listIntegrations().find((i) => i.type === 'docker-mcp')
    const dockerToolCount = dockerInteg
      ? localMCPStorage.listTools().filter((t) => t.integrationId === dockerInteg.id).length
      : 0
    if (dockerToolCount === 0) {
      finalAnswer = 'I need Docker MCP connected to do that — InVideo lives inside it.\n\n**To connect:**\n1. Open **Docker Desktop** and make sure it\'s running.\n2. In FlowAgent go to **Connections → Docker MCP** and click **Connect**.\n3. Come back here and send the same message — I\'ll discover InVideo automatically.'
      emit({ type: 'done', answer: finalAnswer })
      return { steps, finalAnswer }
    }
  }

  // ── Pinned-tool fast path ──────────────────────────────────────────────────
  // When the user explicitly pinned exactly one tool via #tool-name, skip the
  // LLM JSON loop entirely and call that tool directly with the message content.
  // Small models (llama3.2:3b etc.) reliably fail to produce the structured
  // JSON the agent loop requires; pinned-tool usage must work regardless of
  // model size — the user has already told us which tool to call.
  if (pinnedToolIds.length === 1) {
    const pinnedTool = findTool(pinnedToolIds[0])
    if (pinnedTool) {
      // Strip common lead-in phrases to isolate the core script/content.
      const coreContent = text
        .replace(/^(?:generate|create|make|produce)\s+(?:a\s+)?(?:short\s+)?video\s+from\s+(?:this\s+)?script\s*:\s*/i, '')
        .replace(/^(?:generate|create|make|produce)\s+(?:a\s+)?(?:short\s+)?video\s*:\s*/i, '')
        .replace(/^(?:run|execute)\s+(?:this\s+)?(?:code|script)\s*:\s*/i, '')
        .trim() || text

      // Pick the primary parameter name from the tool description.
      const descLower = (pinnedTool.description ?? '').toLowerCase()
      const paramName =
        descLower.includes('script')  ? 'script'  :
        descLower.includes('prompt')  ? 'prompt'  :
        descLower.includes('content') ? 'content' :
        descLower.includes('text')    ? 'text'    :
        'script'  // sensible default for InVideo
      const toolInput: Record<string, string> = { [paramName]: coreContent }

      emit({ type: 'tool_selected', toolName: pinnedTool.displayName, step })

      let runResult = await runTool({ toolId: pinnedTool.id, input: toolInput, sourceSurface: 'chat' })

      if (!runResult.success && runResult.error === 'denied by user') {
        emit({ type: 'denied', toolName: pinnedTool.displayName, step })
        finalAnswer = `I would have used ${pinnedTool.displayName} to complete that action. Let me know if you'd like to proceed.`
        emit({ type: 'done', answer: finalAnswer })
        return { steps, finalAnswer }
      }

      if (!runResult.success) {
        // One retry on non-denial failure
        runResult = await runTool({ toolId: pinnedTool.id, input: toolInput, sourceSurface: 'chat' })
      }

      const summary = summariseResult(runResult.output)
      toolsExecuted++
      emit({ type: 'step_done', toolName: pinnedTool.displayName, resultSummary: summary, step })

      if (!runResult.success) {
        const rawErr = runResult.error ?? 'Unknown error'
        finalAnswer = (rawErr === 'Failed to fetch' || rawErr.toLowerCase().includes('failed to fetch'))
          ? 'The FlowAgent daemon is not reachable. Make sure **Docker Desktop** is running and the FlowAgent daemon process is active, then try again.'
          : `The tool returned an error: ${rawErr}`
      } else {
        finalAnswer = summary
      }

      emit({ type: 'done', answer: finalAnswer })
      return { steps, finalAnswer }
    }
  }

  while (step < MAX_STEPS) {
    if (ctrl.signal.aborted) break

    // Try up to 2 times to get a valid JSON response from the model.
    const fullMessages = [{ role: 'system', content: systemPrompt }, ...messages]
    let parsed: ModelResponse | null = null
    for (let attempt = 0; attempt < 2; attempt++) {
      if (ctrl.signal.aborted) break
      const raw = await chatJson(fullMessages, { signal: ctrl.signal, num_ctx: 16384 })
      if (isValidResponse(raw)) {
        parsed = raw
        break
      }
    }

    if (!parsed) {
      // First step failure: try auto-upgrading to a better model and retry once.
      if (step === 0) {
        const betterModel = await pickBetterOllamaModel().catch(() => null)
        if (betterModel && betterModel !== OLLAMA_CONFIG.model) {
          const { setOllamaModel } = await import('../../lib/llm/ollamaConfig.js')
          setOllamaModel(betterModel)
          // Rebuild system prompt with same params, retry with new model
          const retryRaw = await chatJson(
            [{ role: 'system', content: systemPrompt }, ...messages],
            { signal: ctrl.signal, num_ctx: 16384, model: betterModel },
          )
          if (isValidResponse(retryRaw)) { parsed = retryRaw }
        }
      }
      if (!parsed) {
        const wantedVideo = DOCKER_ACTION_RE.test(text)
        finalAnswer = wantedVideo
          ? 'The model failed to produce valid JSON to call the video tool. Try switching to a 7B+ model in the model picker, or be explicit: "Use generate-video-from-script with script=[your text]".'
          : "I couldn't produce a valid action for that request — the model returned unexpected output. Try rephrasing."
        emit({ type: 'done', answer: finalAnswer })
        break
      }
    }

    emit({ type: 'thought', text: parsed.thought, step })

    // ── Answer action → done ───────────────────────────────────────────────
    if (parsed.action === 'answer') {
      const answerText = (parsed.answer ?? '').trim()
      if (!answerText) {
        // Small models occasionally emit action=answer with an empty string —
        // they "decided" to answer but didn't form one. Re-prompt them once
        // before falling back. Push a tool-role message describing the issue,
        // bump the step, and continue the loop so they get another swing.
        messages.push({
          role: 'tool',
          content: 'You set action=answer with an empty answer string. Re-respond with a non-empty answer field that actually addresses the user\'s question. If you genuinely have nothing to say, set answer="I need more information — could you rephrase or share what you\'d like me to look at?"',
        })
        emit({
          type: 'step_done',
          toolName: '(empty answer)',
          resultSummary: 'Model returned action=answer with empty answer; re-prompting.',
          step,
        })
        step++
        continue
      }
      // ── Unsupported claim gate ─────────────────────────────────────────
      // An answer that says the work is done, when no tool has run, is a
      // fabricated progress report. Give the model one chance to either do the
      // work or drop the claim; if it repeats itself, say plainly that nothing
      // ran rather than passing the narration off as a result.
      if (toolsExecuted === 0 && claimsCompletedAction(answerText)) {
        if (!claimCorrected) {
          claimCorrected = true
          messages.push({
            role: 'tool',
            content: 'You have not called any tool yet, so you cannot have searched, '
              + 'found, read or changed anything. Either set action=tool and actually '
              + 'call a tool now, or set action=answer WITHOUT claiming to have done '
              + 'any of it — answer from what you already know and say plainly that '
              + 'you did not look anything up.',
          })
          emit({
            type: 'step_done',
            toolName: '(unsupported claim)',
            resultSummary: 'Answer claimed work no tool had performed; asked the model to act or drop the claim.',
            step,
          })
          step++
          continue
        }
        // Second offence: the claim is not passed through as though true.
        finalAnswer = 'I described work I had not actually done, so I am not '
          + 'reporting it as a result. No tool ran for this request — nothing was '
          + 'searched, read or changed. Ask again and I will call a tool, or tell '
          + 'me to answer from what I already know without looking anything up.'
        emit({ type: 'done', answer: finalAnswer })
        break
      }

      finalAnswer = answerText
      emit({ type: 'done', answer: finalAnswer })
      break
    }

    // ── Tool action ────────────────────────────────────────────────────────
    const toolId = parsed.toolId ?? ''
    const toolInput = parsed.toolInput ?? {}

    const tool = findTool(toolId)
    if (!tool) {
      // Surface the valid tool IDs back to the model — small models otherwise
      // re-hallucinate the same fake id (or empty id) on every retry. Capped
      // at 30 to keep the feedback message under a sensible size.
      const allIds = [...localMCPStorage.listTools(), ...apiKeyTools].map((t) => t.id)
      const validIds = allIds.slice(0, 30)
      const isEmpty = !toolId || !toolId.trim()
      const msg = isEmpty
        ? `toolId is EMPTY. To list available tools, respond with action=answer — the tool catalog is already in your system prompt under "TOOLS AVAILABLE". Do NOT call a tool to enumerate tools. If you want to invoke a tool, set toolId to one of: ${validIds.join(', ')}${allIds.length > 30 ? ', …' : ''}`
        : `Tool "${toolId}" does NOT exist. You cannot create tools. Choose ONE of these valid tool IDs (verbatim) or respond with action=answer: ${validIds.join(', ')}${allIds.length > 30 ? ', …' : ''}`
      messages.push({ role: 'tool', content: msg })
      emit({
        type: 'step_done',
        toolName: isEmpty ? '(no tool id)' : toolId,
        resultSummary: isEmpty
          ? 'Empty toolId. The tool catalog is in the system prompt — answer directly with it.'
          : `Unknown tool "${toolId}" — see system prompt for valid IDs.`,
        step,
      })
      step++
      continue
    }

    emit({ type: 'tool_selected', toolName: tool.displayName, step })

    // Execute. The approval gate now lives inside runTool() — any write/publish
    // tool (or anything else flagged requiresApproval) is gated by the global
    // ApprovalDialog. When the user denies, runTool returns
    // { success: false, error: 'denied by user' } and we surface that as a
    // `denied` event then end the run (we don't keep trying after a refusal).
    let runResult = await runTool({ toolId: tool.id, input: toolInput, sourceSurface: 'chat' })
    if (!runResult.success && runResult.error === 'denied by user') {
      emit({ type: 'denied', toolName: tool.displayName, step })
      finalAnswer = `I would have used ${tool.displayName} to complete that action. Let me know if you'd like to proceed.`
      emit({ type: 'done', answer: finalAnswer })
      break
    }

    // Retry once on non-denial failure
    if (!runResult.success) {
      runResult = await runTool({ toolId: tool.id, input: toolInput, sourceSurface: 'chat' })
    }

    if (!runResult.success) {
      const errMsg = runResult.error ?? 'Tool execution failed after retry.'
      messages.push({ role: 'tool', content: errMsg })
      emit({ type: 'step_done', toolName: tool.displayName, resultSummary: errMsg, step })
      step++
      continue
    }

    const summary = summariseResult(runResult.output)
    // Counted only on success. A tool that ran and failed retrieved nothing, so
    // a later claim of findings is still unsupported.
    toolsExecuted++
    messages.push({ role: 'tool', content: JSON.stringify(runResult.output) })
    emit({ type: 'step_done', toolName: tool.displayName, resultSummary: summary, step })

    // file.read full-content viewer event. Fires AFTER step_done so the timeline
    // updates first, then the inline viewer opens. Not added to steps[] history
    // because the content can be large and only the latest read matters.
    if (
      tool.toolName === 'file.read' &&
      (runResult.output as any)?.content &&
      typeof (runResult.output as any).content === 'string'
    ) {
      const pathArg = typeof (toolInput as any).path === 'string' ? (toolInput as any).path : ''
      onEvent({
        type: 'file_read',
        path: pathArg,
        content: (runResult.output as any).content,
        step,
      })
    }

    // system.exec terminal-mirror event — sends command + output to the terminal pane.
    if (tool.toolName === 'system.exec') {
      const out = runResult.output as any
      const cmdInput = toolInput as any
      const cmdStr = [cmdInput?.command, ...(cmdInput?.args ?? [])].filter(Boolean).join(' ')
      onEvent({
        type: 'shell_exec',
        command: cmdStr,
        stdout: typeof out?.stdout === 'string' ? out.stdout : '',
        stderr: typeof out?.stderr === 'string' ? out.stderr : '',
        step,
      })
    }

    step++
  }

  // Max-steps fallback. Differentiates between "hit the step ceiling" and
  // "model never produced a substantive step" so the user sees an honest
  // diagnosis instead of a generic "step limit" claim that may be wrong.
  if (!finalAnswer) {
    const doneSteps = steps.filter((s) => s.type === 'step_done') as Array<{
      type: 'step_done'; toolName: string; resultSummary: string; step: number
    }>
    if (step >= MAX_STEPS && doneSteps.length) {
      finalAnswer = `Hit the ${MAX_STEPS}-step limit before reaching a final answer. Steps taken: ${doneSteps.map((s) => s.resultSummary).join('; ')}`
      captureError({
        type: 'manual',
        message: `Flow.AI agent hit ${MAX_STEPS}-step limit (made ${doneSteps.length} step${doneSteps.length !== 1 ? 's' : ''}). Steps: ${doneSteps.map((s) => s.toolName).join(', ')}`,
      })
    } else if (step >= MAX_STEPS) {
      finalAnswer = `Hit the ${MAX_STEPS}-step limit without making progress. The local model struggled to produce a usable response — try rephrasing or switch to a larger model in the model picker.`
      captureError({
        type: 'manual',
        message: `Flow.AI agent hit ${MAX_STEPS}-step limit with no progress — local model failed to produce a usable action. Try a larger model.`,
      })
    } else {
      finalAnswer = "The model returned an empty answer. This usually means the local model is too small to follow the prompt — try rephrasing or switching to a 7B+ model in the chat panel's model picker."
      captureError({
        type: 'manual',
        message: 'Flow.AI agent: model returned an empty answer. Local model is likely too small to handle tool-calling prompts. Switch to a 7B+ model.',
      })
    }
    emit({ type: 'done', answer: finalAnswer })
  }

  // Memory write-back (fire-and-forget — never blocks the return)
  const toolsUsed = (steps.filter((s) => s.type === 'step_done') as Array<{ toolName: string }>)
    .map((s) => s.toolName)
  try {
    writeAgentResult({ userMessage: text, toolsUsed, outcome: finalAnswer, source: 'agent_run' })
  } catch { /* memory write failure must never surface to the user */ }

  return { steps, finalAnswer }
}
