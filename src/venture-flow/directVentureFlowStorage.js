// src/venture-flow/directVentureFlowStorage.js
// Direct writer for Venture Flow items from outside React (e.g. workflow executor).
// Wraps createItem + saveItem from ventureFlowStorage.js.
// Returns the created item so the caller can derive a deepLink.

import { createItem, saveItem } from './ventureFlowStorage.js'

/**
 * Create and persist a new Venture Flow idea from workflow output.
 * @param {{ title: string, problemStatement: string, source?: string }} data
 * @returns {Promise<VentureFlowItem>} The created item
 */
export async function addVentureFlowItemDirect(data) {
  const item = createItem(
    String(data.title    || '').trim() || 'Untitled Opportunity',
    String(data.problemStatement || data.body || '').trim(),
  )
  // Attach source attribution
  if (data.source) item.source = data.source
  await saveItem(item)
  return item
}
