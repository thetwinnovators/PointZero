// src/mcp/services/apiKeyTools.ts
//
// Bridges the API-key catalog tools (Buffer, Higgsfield) into Flow.AI's execution
// path. These tools live outside localMCPStorage (they're keyed on an API token,
// not a provider connection), so the agent loop + runTool resolve them here:
//   - findApiKeyTool(id)        → sync lookup by tool id (used by runTool fallback)
//   - listAvailableApiKeyTools()→ gated list for the agent's TOOLS AVAILABLE block
//   - executeApiKeyTool(t, in)  → the real call (Buffer REST / daemon media client)

import type { MCPToolDefinition } from '../types.js'
import { BUFFER_TOOLS, HIGGSFIELD_TOOLS, API_KEY_INTEGRATION_NAMES } from '../hooks/useApiKeyTools.js'
import { BUFFER_CONFIG } from '../../lib/bufferConfig.js'
import { bufferApi } from '../../lib/bufferApi.js'
import { recordPublish } from '../../lib/content/publishLedger.js'
import { generateImage, generateVideo, getJobStatus, getProviderStatus } from '../../lib/mediaGeneration.js'

export { API_KEY_INTEGRATION_NAMES }

/** Every API-key tool, regardless of whether its credential is currently set. */
export const ALL_API_KEY_TOOLS: MCPToolDefinition[] = [...BUFFER_TOOLS, ...HIGGSFIELD_TOOLS]

/** Sync lookup by tool id — used as the runTool / agent-loop fallback. */
export function findApiKeyTool(id: string): MCPToolDefinition | null {
  return ALL_API_KEY_TOOLS.find((t) => t.id === id) ?? null
}

/**
 * The API-key tools whose credential is actually present — Buffer when a token is
 * set, Higgsfield when the daemon reports it available. Fed into the agent system
 * prompt so Flow.AI only advertises capabilities it can really use.
 */
export async function listAvailableApiKeyTools(): Promise<MCPToolDefinition[]> {
  const out: MCPToolDefinition[] = []
  if (BUFFER_CONFIG.key) out.push(...BUFFER_TOOLS)
  try {
    if ((await getProviderStatus())?.higgsfield) out.push(...HIGGSFIELD_TOOLS)
  } catch { /* daemon offline — omit Higgsfield from the advertised set */ }
  return out
}

type ExecResult = { success: boolean; output?: unknown; error?: string }

function pick(input: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    const v = input[k]
    if (v !== undefined && v !== null && v !== '') return v
  }
  return undefined
}

/**
 * Record Buffer-sent posts in the published ledger (content loop). Best-effort:
 * a ledger hiccup must never fail the actual Buffer call.
 */
function recordBufferPublishes(
  output: { updates?: Array<{ id?: string; due_at?: number; scheduled_at?: number }> },
  text: string,
  draftId?: string,
): void {
  try {
    const updates = Array.isArray(output?.updates) && output.updates.length > 0
      ? output.updates
      : [{}] // Buffer confirmed success without echoing updates — still record once
    for (const u of updates) {
      const dueSec = u.due_at ?? u.scheduled_at
      recordPublish({
        draftId,
        text,
        channel: 'buffer',
        bufferUpdateId: u.id,
        publishedAt: typeof dueSec === 'number' && dueSec > 0
          ? new Date(dueSec * 1000).toISOString()
          : undefined,
      })
    }
  } catch { /* ledger is advisory — never break the publish */ }
}

/** Execute one API-key tool against its real backend. */
export async function executeApiKeyTool(
  tool: MCPToolDefinition,
  input: Record<string, unknown> = {},
): Promise<ExecResult> {
  const name = tool.toolName ?? ''
  try {
    switch (name) {
      // ── Buffer ──────────────────────────────────────────────────────────────
      case 'get_profiles':
        return { success: true, output: await bufferApi.getProfiles() }
      case 'get_pending_queue':
        return { success: true, output: await bufferApi.getPendingQueue(pick(input, ['profileId', 'profile_id', 'profile']) as string) }
      case 'schedule_post': {
        const text = pick(input, ['text', 'content', 'caption', 'message']) as string
        const output = await bufferApi.schedulePost({
          profileId:   pick(input, ['profileId', 'profile_id', 'profile']) as string,
          text,
          scheduledAt: pick(input, ['scheduledAt', 'scheduled_at', 'time', 'when']) as string,
        })
        recordBufferPublishes(output, text, pick(input, ['draftId', 'draft_id']) as string | undefined)
        return { success: true, output }
      }
      case 'publish_now': {
        const text = pick(input, ['text', 'content', 'caption', 'message']) as string
        const output = await bufferApi.publishNow({
          profileId: pick(input, ['profileId', 'profile_id', 'profile']) as string,
          text,
        })
        recordBufferPublishes(output, text, pick(input, ['draftId', 'draft_id']) as string | undefined)
        return { success: true, output }
      }
      case 'delete_post':
        return { success: true, output: await bufferApi.deletePost({
          updateId: pick(input, ['updateId', 'update_id', 'id', 'postId', 'post_id']) as string,
        }) }

      // ── Higgsfield (daemon-backed media client) ───────────────────────────────
      case 'generate_image':
        return { success: true, output: await generateImage({
          prompt: pick(input, ['prompt', 'text', 'description']) as string,
          model:  pick(input, ['model']) as string,
          width:  pick(input, ['width']) as number,
          height: pick(input, ['height']) as number,
        }) }
      case 'text_to_video':
        return { success: true, output: await generateVideo({
          prompt: pick(input, ['prompt', 'text', 'description']) as string,
          model:  pick(input, ['model']) as string,
          mode:   pick(input, ['mode']) as string,
        }) }
      case 'image_to_video':
        return { success: true, output: await generateVideo({
          prompt:        pick(input, ['prompt', 'text', 'description']) as string,
          sourceImageUrl: pick(input, ['sourceImageUrl', 'image_url', 'imageUrl', 'image']) as string,
          model:         pick(input, ['model']) as string,
          mode:          pick(input, ['mode']) as string,
        }) }
      case 'check_job_status': {
        const jobId = pick(input, ['jobId', 'job_id', 'id']) as string
        if (!jobId) return { success: false, error: 'A job id is required to check status.' }
        return { success: true, output: await getJobStatus(jobId) }
      }

      default:
        return { success: false, error: `No executor wired for API-key tool "${name}".` }
    }
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : String(e) }
  }
}
