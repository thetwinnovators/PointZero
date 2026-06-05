// src/lib/chat/flowAITools.js
//
// §4 grounding bridge: exposes the §3 Flow.AI read-only tool registry
// (src/lib/flowAI/tools) to the chat's <tool_call> mechanism so Flow.AI can
// answer money questions from real state — "what's my safe-to-spend", "why is
// my food spend up", "how much will I owe in tax" — instead of hallucinating.
//
// Two adapters:
//   getFlowAIToolDescriptors() → [{toolName, description}] for buildToolSystemBlock
//   getFlowAIToolHandlers()    → Map<name, fn> for processToolCalls customHandlers
//
// Importing this module evaluates the §3 registry (index.js builds TOOLS at load),
// so the money tools are available on any page, not just /money-flow.

import { listTools, runTool } from '../flowAI/tools/index.js'
import { chatJson } from '../llm/ollama.js'

/** MCP-shaped descriptors so buildToolSystemBlock lists the §3 tools. */
export function getFlowAIToolDescriptors() {
  return listTools().map((m) => {
    const params = m.params && Object.keys(m.params).length
      ? ` Args: ${Object.entries(m.params).map(([k, v]) => `${k}${v?.required ? '' : '?'}`).join(', ')}`
      : ''
    return { toolName: m.name, description: `${m.description}${params}` }
  })
}

/** Map<name, handler> in the {success, output|error} shape processToolCalls expects. */
export function getFlowAIToolHandlers() {
  const map = new Map()
  for (const m of listTools()) {
    map.set(m.name, (args) => {
      const r = runTool(m.name, args || {})
      return r.ok ? { success: true, output: r.data } : { success: false, error: r.error }
    })
  }
  return map
}

// ─── §4 forced planner pass ─────────────────────────────────────────────────
// Small models (and even capable ones) often answer "what's my safe-to-spend"
// generically instead of emitting a <tool_call>. This forced PLAN pass makes
// grounding reliable: the model returns JSON tool picks, we run them, and the
// real numbers get injected into the compose turn.

const DATA_SHAPED = [
  /how much/i, /what'?s? my/i, /can i afford/i, /why is my/i, /show me/i,
  /\btotal\b/i, /how many/i, /balance/i, /\bowe\b/i, /\bspent?\b/i, /\bsaved?\b/i,
  /net worth/i, /safe to spend/i, /surplus/i, /\bbills?\b/i, /\btax(es)?\b/i,
  /\bgoals?\b/i, /spend(ing)?/i, /afford/i, /cash ?flow/i, /forecast/i, /recurring/i,
]

/** True when the message asks about the user's actual numbers (worth grounding). */
export function isDataShapedQuestion(msg) {
  return DATA_SHAPED.some((p) => p.test(String(msg || '')))
}

/**
 * §4 PLAN → EXECUTE. Force the model to pick which §3 tools answer the question,
 * run them, and return their real results. Returns { results, ran } or null.
 */
export async function planAndRunFlowAITools(userMessage, signal) {
  const tools = listTools()
  const catalog = tools.map((t) => `- ${t.name}: ${t.description}`).join('\n')
  const planPrompt =
    'You select read-only data tools for Flow.AI, a personal finance assistant. ' +
    'Given the user message, return ONLY JSON of the form {"tools":[{"name":"<toolName>","args":{}}]} ' +
    'listing the tools whose data is needed to answer it. Pick the smallest sufficient set. ' +
    'If no tool applies, return {"tools":[]}. Use only names from this list:\n' + catalog

  let plan
  try {
    plan = await chatJson(
      [
        { role: 'system', content: planPrompt },
        { role: 'user', content: userMessage },
      ],
      { signal, temperature: 0.1, num_ctx: 8192 },
    )
  } catch {
    return null
  }

  const calls = Array.isArray(plan?.tools) ? plan.tools : []
  if (!calls.length) return null

  const results = {}
  for (const c of calls) {
    if (!c || typeof c.name !== 'string') continue
    const r = runTool(c.name, c.args || {})
    results[c.name] = r.ok ? r.data : { error: r.error }
  }
  return Object.keys(results).length ? { results, ran: Object.keys(results) } : null
}
