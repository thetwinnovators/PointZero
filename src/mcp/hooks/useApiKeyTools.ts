// Reactive tool list for API-key-based integrations (Higgsfield, Fal.ai, etc.).
// Returns tools for any provider whose key is currently set, updating in real time.
import { useState, useEffect } from 'react'
import { isConnected as higgsfieldConnected, onHiggsfieldKeyChange } from '../../lib/higgsfieldConfig.js'
import { FAL_CONFIG, onFalKeyChange } from '../../lib/falConfig.js'
import type { MCPToolDefinition } from '../types.js'

// ── Higgsfield tool catalogue ─────────────────────────────────────────────────

const HIGGSFIELD_TOOLS: MCPToolDefinition[] = [
  {
    id: 'hf_generate_image',
    integrationId: 'api:higgsfield',
    toolName: 'generate_image',
    displayName: 'Generate Image',
    description: 'Create an image from a text prompt using Higgsfield AI',
    riskLevel: 'write',
    permissionMode: 'approval_required',
    capabilityGroup: 'general',
    tags: ['image', 'generation', 'ai'],
  },
  {
    id: 'hf_text_to_video',
    integrationId: 'api:higgsfield',
    toolName: 'text_to_video',
    displayName: 'Text to Video',
    description: 'Generate a video clip from a text prompt',
    riskLevel: 'write',
    permissionMode: 'approval_required',
    capabilityGroup: 'general',
    tags: ['video', 'generation', 'ai'],
  },
  {
    id: 'hf_image_to_video',
    integrationId: 'api:higgsfield',
    toolName: 'image_to_video',
    displayName: 'Image to Video',
    description: 'Animate a still image into a short video clip',
    riskLevel: 'write',
    permissionMode: 'approval_required',
    capabilityGroup: 'general',
    tags: ['video', 'animation', 'ai'],
  },
  {
    id: 'hf_check_job',
    integrationId: 'api:higgsfield',
    toolName: 'check_job_status',
    displayName: 'Check Generation Job',
    description: 'Poll the status of a pending Higgsfield generation job',
    riskLevel: 'read',
    permissionMode: 'auto',
    capabilityGroup: 'general',
    tags: ['status', 'job'],
  },
]

// ── Fal.ai tool catalogue ─────────────────────────────────────────────────────

const FALAI_TOOLS: MCPToolDefinition[] = [
  {
    id: 'fal_text_to_video',
    integrationId: 'api:falai',
    toolName: 'text_to_video',
    displayName: 'Text to Video (Wan 2.1)',
    description: 'Generate a video from a text prompt using Wan 2.1 via Fal.ai',
    riskLevel: 'write',
    permissionMode: 'approval_required',
    capabilityGroup: 'general',
    tags: ['video', 'generation', 'wan2'],
  },
  {
    id: 'fal_image_to_video',
    integrationId: 'api:falai',
    toolName: 'image_to_video',
    displayName: 'Image to Video (Wan 2.1)',
    description: 'Animate a source image into a video clip using Wan 2.1',
    riskLevel: 'write',
    permissionMode: 'approval_required',
    capabilityGroup: 'general',
    tags: ['video', 'animation', 'wan2'],
  },
  {
    id: 'fal_check_job',
    integrationId: 'api:falai',
    toolName: 'check_video_job',
    displayName: 'Check Video Job',
    description: 'Poll the status of a Fal.ai video generation job',
    riskLevel: 'read',
    permissionMode: 'auto',
    capabilityGroup: 'general',
    tags: ['status', 'job'],
  },
]

// ── Public name map (used by the catalog page) ────────────────────────────────

export const API_KEY_INTEGRATION_NAMES: Record<string, string> = {
  'api:higgsfield': 'Higgsfield AI',
  'api:falai': 'Fal.ai',
}

// ── Hook ──────────────────────────────────────────────────────────────────────

function compute(): MCPToolDefinition[] {
  const out: MCPToolDefinition[] = []
  if (higgsfieldConnected()) out.push(...HIGGSFIELD_TOOLS)
  if (FAL_CONFIG.key) out.push(...FALAI_TOOLS)
  return out
}

export function useApiKeyTools() {
  const [tools, setTools] = useState<MCPToolDefinition[]>(compute)

  useEffect(() => {
    const unsubHf  = onHiggsfieldKeyChange(() => setTools(compute()))
    const unsubFal = onFalKeyChange(()          => setTools(compute()))
    return () => { unsubHf(); unsubFal() }
  }, [])

  return { tools }
}
