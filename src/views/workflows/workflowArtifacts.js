// src/views/workflows/workflowArtifacts.js
// Saves workflow output to the correct destination after a successful run.
// Phase 1: generated_doc → My Documents / Generated Docs folder.
// Later phases will add content_draft, venture_idea, notification handlers.

import { addDocumentDirect } from '../../store/directDocumentStorage.js'
import { ensureGeneratedDocsFolder } from './generatedDocsFolder.js'
import { addDrafts } from '../../store/directContentDraftsStorage.js'
import { addVentureFlowItemDirect } from '../../venture-flow/directVentureFlowStorage.js'
import { addAlert } from '../../store/directAlertsStorage.js'

/**
 * Save a workflow artifact after a successful run.
 * @param {object} workflow - The workflow definition (with output.kind etc.)
 * @param {object} ctx      - The StepContext instance (has .getLastOutput())
 * @returns {string|null}   Deep link to the artifact, or null if nothing saved
 */
export async function saveWorkflowArtifact(workflow, ctx) {
  const kind = workflow.output?.kind
  if (!kind) return null

  if (kind === 'generated_doc') {
    // Grab the final AI output — that's the document content
    const content = ctx.getLastOutput('ai') || ctx.getLastOutput() || ''
    if (!content) return null

    const folderId = ensureGeneratedDocsFolder()
    const doc = addDocumentDirect({
      title:              `${workflow.name} — ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`,
      plainText:          content,
      normalizedMarkdown: content,
      sourceType:         'workflow',
      tags:               [workflow.id, 'generated'],
      folderId,
    })

    // Navigate to the specific document
    return `/documents/${doc.id}`
  }

  if (kind === 'content_draft') {
    const content = ctx.getLastOutput('ai') || ctx.getLastOutput() || ''
    if (!content) return null

    // Derive platform from workflow id/name
    const id = workflow.id ?? ''
    const platform =
      id.includes('linkedin')  ? 'linkedin'
      : id.includes('instagram') ? 'instagram'
      : id.includes('outreach') || id.includes('dm') || id.includes('reply') ? 'reply'
      : id.includes('x_') || id.includes('_x_') || id.includes('twitter') ? 'x'
      : 'blog'

    // Split content into hook (first non-empty line) and body (the rest)
    const lines = content.split('\n').map((l) => l.trim()).filter(Boolean)
    const hook = lines[0] ?? ''
    const body = lines.slice(1).join('\n').trim() || content

    addDrafts([{
      workflowId:   workflow.id,
      workflowName: workflow.name,
      platform,
      hook,
      body,
    }])

    return '/content-drafts'
  }

  if (kind === 'venture_idea') {
    const content = ctx.getLastOutput('ai') || ctx.getLastOutput() || ''
    if (!content) return null

    // First non-empty line becomes the title; rest is the problem statement
    const lines = content.split('\n').map((l) => l.trim()).filter(Boolean)
    const title = lines[0] ?? workflow.name
    const body  = lines.slice(1).join('\n').trim() || content

    const item = await addVentureFlowItemDirect({
      title,
      problemStatement: body,
      source: `workflow:${workflow.id}`,
    })

    return `/venture-flow/${item.id}`
  }

  if (kind === 'notification') {
    const summary = ctx.getLastOutput('ai') || ctx.getLastOutput() || `${workflow.name} complete`
    const deepLink = workflow.output?.deepLink ?? null

    await addAlert({
      title:      `${workflow.name} complete`,
      body:       summary.slice(0, 300),
      deepLink,
      severity:   'success',
      workflowId: workflow.id,
    })

    // Return the deepLink if available, otherwise navigate to alerts
    return deepLink ?? '/alerts'
  }

  return null
}
