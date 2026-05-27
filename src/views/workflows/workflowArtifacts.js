// src/views/workflows/workflowArtifacts.js
// Saves workflow output to the correct destination after a successful run.
// Phase 1: generated_doc → My Documents / Generated Docs folder.
// Later phases will add content_draft, venture_idea, notification handlers.

import { addDocumentDirect } from '../../store/directDocumentStorage.js'
import { ensureGeneratedDocsFolder } from './generatedDocsFolder.js'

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

  // Other kinds handled in Phase 3 (venture_idea, notification)
  return null
}
