/**
 * The tool-calling loop.
 *
 * Spec §10.1's PLAN → CODE → RUN → OBSERVE → DEBUG → TEST cycle, driven by the
 * model and executed through the M1 toolkit. Shared between Implementation and
 * the HTML refactor, because they are the same loop pointed at different work.
 *
 * ── What this refuses to do ──────────────────────────────────────────────
 *
 * It never treats prose as progress. A model that says "I have created the
 * component" without calling `write_file` has created nothing, and a loop that
 * accepted that would report a finished build over an empty directory. So a
 * turn with no tool calls is either the end (when the model says it is done and
 * something was actually written) or a prompt to act, never a success.
 *
 * It never hides a tool failure. A rejected path, a denied approval, a failing
 * test — all go back to the model as the tool result, verbatim. That is the
 * OBSERVE step, and softening it produces a model that keeps trying the thing
 * that does not work.
 */

import type { ModelProvider, ConversationMessage, ToolSpec } from '../models/provider.js'
import type { Toolkit, ExecContext } from '../execution/tools.js'
import type { Limiter } from '../execution/limits.js'
import { classOf } from '../models/providerError.js'

export interface AgentLoopParams {
  provider: ModelProvider
  model: string
  toolkit: Toolkit
  execCtx: ExecContext
  limiter: Limiter
  system: string
  task: string
  /** Turns before the loop gives up on this unit. */
  maxTurns?: number
  /**
   * What the tool budget is charged to. Defaults to the phase.
   *
   * Implementation runs eight layers inside one phase, and charging them all to
   * `implementation` meant the first layer could spend the whole 120 and leave
   * the other seven nothing — which is exactly what happened: scaffold used the
   * lot and every layer after it was blocked before it began. A layer gets its
   * own purse.
   */
  budgetKey?: string
  log: (line: string) => void
  /** Conversation carried in from a previous unit, when continuity helps. */
  history?: ConversationMessage[]
  /** Recorded against the run, so the audit trail covers what the agent did. */
  onToolCall?: (call: { tool: string; args: unknown; error?: string; durationMs: number }) => void
  /**
   * Aborted when the run is cancelled.
   *
   * Checked between turns as well as passed to the model, because most of a
   * long unit is spent running tools, not waiting on a reply — a loop that
   * only noticed on the next model call would keep writing files for the rest
   * of the turn.
   */
  signal?: AbortSignal
}

export type LoopStop = 'complete' | 'max_turns' | 'blocked' | 'no_progress' | 'cancelled'

export interface AgentLoopResult {
  stop: LoopStop
  turns: number
  toolCalls: number
  filesTouched: string[]
  finalText: string
  reason?: string
  conversation: ConversationMessage[]
}

const DEFAULT_MAX_TURNS = 14
/**
 * Writes to one path, in one turn, before the turn is cut short.
 *
 * Three is deliberate rather than round: writing a file and then correcting it
 * inside one turn is something a model does legitimately. Writing it a third
 * time without having read it back is not a decision, it is a loop.
 */
const MAX_WRITES_PER_PATH_PER_TURN = 3
/** Result text handed back to a model; longer than this is noise in context. */
const MAX_RESULT_CHARS = 4_000
/**
 * Exchanges kept behind the system prompt and the task.
 *
 * The conversation grows by two or three messages per turn, each carrying a
 * tool result. Left alone it passes the model's context window somewhere around
 * turn twelve, and what happens then is not an error — the model quietly starts
 * ignoring the oldest part, which is the task. So the window is trimmed here,
 * keeping the instructions and the most recent work, and a note is left in
 * place of what was dropped so the model knows it is not seeing everything.
 */
const KEPT_EXCHANGES = 16

function toolSpecs(toolkit: Toolkit): ToolSpec[] {
  return toolkit.definitions().map((d) => ({
    name: d.name,
    description: d.description,
    parameters: d.parameters,
  }))
}

const WRITE_TOOLS = new Set(['write_file', 'edit_file', 'create_directory'])

export async function runAgentLoop(params: AgentLoopParams): Promise<AgentLoopResult> {
  const { provider, model, toolkit, execCtx, limiter, log } = params
  const budgetKey = params.budgetKey ?? execCtx.phase
  const maxTurns = params.maxTurns ?? DEFAULT_MAX_TURNS
  const specs = toolSpecs(toolkit)

  const conversation: ConversationMessage[] = [
    ...(params.history ?? []),
    { role: 'system', content: params.system },
    { role: 'user', content: params.task },
  ]

  const filesTouched = new Set<string>()
  let toolCalls = 0
  let turns = 0
  let lastText = ''
  let idleTurns = 0
  let timeouts = 0

  /** System prompt and task always survive; the middle is what gets dropped. */
  const windowed = (): ConversationMessage[] => {
    const head = conversation.slice(0, 2)
    const tail = conversation.slice(2)
    if (tail.length <= KEPT_EXCHANGES) return conversation
    const dropped = tail.length - KEPT_EXCHANGES
    return [
      ...head,
      {
        role: 'user' as const,
        content: `[${dropped} earlier message(s) from this session are no longer shown. `
          + `Files written so far: ${[...filesTouched].join(', ') || 'none'}. `
          + 'Read a file rather than assuming what is in it.]',
      },
      ...tail.slice(-KEPT_EXCHANGES),
    ]
  }

  while (turns < maxTurns) {
    turns++

    if (params.signal?.aborted) {
      return {
        stop: 'cancelled', turns, toolCalls, filesTouched: [...filesTouched],
        finalText: lastText, reason: 'cancelled', conversation,
      }
    }

    let turn
    try {
      turn = await provider.chatWithTools(windowed(), specs, {
        model, numCtx: 16384, signal: params.signal,
      })
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err)

      /*
       * ── Why this reads a classification and not the message ─────────────
       *
       * This was `/abort|timeout|timed out/i.test(reason)`, and a cancelled
       * request says "aborted". So pressing cancel matched the retry branch:
       * the loop trimmed the conversation and asked the model again, which is
       * the one retry that is always wrong. The person had already said stop.
       *
       * A timeout is still worth one more go with less context behind it — a
       * slow local model on a long conversation usually manages it the second
       * time. That is a different fact, and now it is a different value.
       */
      const failure = classOf(err)
      if (failure === 'aborted') {
        return {
          stop: 'cancelled', turns, toolCalls, filesTouched: [...filesTouched],
          finalText: lastText, reason: 'cancelled', conversation,
        }
      }
      if (failure === 'timeout' && timeouts === 0) {
        timeouts++
        log('the model timed out; retrying once with a shorter window')
        conversation.splice(2, Math.max(0, conversation.length - 2 - 6))
        continue
      }
      return {
        stop: 'blocked', turns, toolCalls, filesTouched: [...filesTouched],
        finalText: lastText, reason, conversation,
      }
    }

    lastText = turn.text || lastText

    if (turn.toolCalls.length === 0) {
      // Prose. If the model has actually written something and says it is
      // finished, take it; otherwise say plainly that nothing happened.
      if (filesTouched.size > 0) {
        return { stop: 'complete', turns, toolCalls, filesTouched: [...filesTouched], finalText: lastText, conversation }
      }
      idleTurns++
      if (idleTurns >= 2) {
        return {
          stop: 'no_progress', turns, toolCalls, filesTouched: [],
          finalText: lastText, conversation,
          reason: 'the model described the work instead of doing it, twice running, and wrote no files',
        }
      }
      conversation.push({ role: 'assistant', content: turn.text })
      conversation.push({
        role: 'user',
        content: 'Nothing was written. Describing the change does not make it. '
          + 'Call write_file or edit_file with the actual contents now.',
      })
      continue
    }

    idleTurns = 0
    conversation.push({ role: 'assistant', content: turn.text || '' })

    /*
     * ── The same file, over and over, in one breath ──────────────────────
     *
     * Watched on 2026-09-30: a single turn came back holding 129 tool calls,
     * of which 57 wrote src/tokens/tokens.css and 53 wrote src/App.tsx. Four
     * minutes, the layer's entire budget of 120, and two files written a
     * hundred and ten times between them.
     *
     * The budget caught it, which is what a budget is for, but it caught it at
     * the end — after every call had been paid for. Nothing needs a model's
     * opinion to see this one: the third write to a path inside a single turn,
     * with no read in between, is a loop rather than a decision, and the
     * runtime can say so for free.
     */
    const writesThisTurn = new Map<string, number>()

    for (const call of turn.toolCalls) {
      // A turn can arrive holding a hundred tool calls. Checking only between
      // turns would let every one of them run after the stop.
      if (params.signal?.aborted) {
        return {
          stop: 'cancelled', turns, toolCalls, filesTouched: [...filesTouched],
          finalText: lastText, reason: 'cancelled', conversation,
        }
      }

      const budget = limiter.tool(budgetKey)
      if (!budget.ok) {
        return {
          stop: 'blocked', turns, toolCalls, filesTouched: [...filesTouched],
          finalText: lastText, reason: budget.reason, conversation,
        }
      }

      const writePath = WRITE_TOOLS.has(call.name) && typeof call.arguments.path === 'string'
        ? call.arguments.path
        : null
      if (writePath) {
        const seen = (writesThisTurn.get(writePath) ?? 0) + 1
        writesThisTurn.set(writePath, seen)
        if (seen > MAX_WRITES_PER_PATH_PER_TURN) {
          log(`⟲ stopped this turn: ${writePath} written ${seen} times without reading it`)
          conversation.push({
            role: 'tool',
            name: call.name,
            content: `ERROR: write_loop: you wrote ${writePath} ${seen} times in this one turn without reading `
              + 'it back, so the rest of the turn was dropped. Read the file, work out what is actually '
              + 'different about the version you want, and make one change.',
          })
          break
        }
      }

      toolCalls++
      const started = Date.now()
      let content: string
      let ok = true
      try {
        const result = await toolkit.run(call.name, call.arguments, execCtx)
        const text = typeof result === 'string' ? result : JSON.stringify(result)
        content = text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}… [truncated]` : text
        if (WRITE_TOOLS.has(call.name) && typeof call.arguments.path === 'string') {
          filesTouched.add(call.arguments.path)
        }
      } catch (err) {
        ok = false
        // Verbatim. This is the OBSERVE step; a friendlier message would hide
        // the sandbox violation or the failing assertion the model must react to.
        content = `ERROR: ${err instanceof Error ? err.message : String(err)}`
      }

      log(`${ok ? '·' : '✗'} ${call.name}${call.arguments.path ? ` ${String(call.arguments.path)}` : ''} (${Date.now() - started}ms)`)
      params.onToolCall?.({
        tool: call.name, args: call.arguments,
        error: ok ? undefined : content, durationMs: Date.now() - started,
      })

      conversation.push({ role: 'tool', name: call.name, content })
    }
  }

  return {
    stop: 'max_turns', turns, toolCalls, filesTouched: [...filesTouched],
    finalText: lastText, conversation,
    reason: `the unit was not finished within ${maxTurns} turns`,
  }
}
