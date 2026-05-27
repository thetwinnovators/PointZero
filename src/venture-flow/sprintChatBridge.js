// src/venture-flow/sprintChatBridge.js
/**
 * Open the corner chat panel pre-loaded with the sprint context.
 * QuickChatLauncher (src/components/flow/QuickChatLauncher.jsx) listens for
 * `fm-chat-inject` events on window and opens itself with the provided message.
 *
 * @param {object} vfItem  A VentureFlowItem (v2 schema)
 */
export function openEnhanceChat(vfItem) {
  // Build a rich initial message from the sprint data
  const conceptName = vfItem.conceptTitle || vfItem.title
  const score = vfItem.compositeScore != null ? ` (Composite Score: ${vfItem.compositeScore}/100)` : ''

  const message = [
    `I just completed a VentureFlow Innovation Sprint on "${conceptName}"${score}.`,
    '',
    `**Problem:** ${vfItem.problemStatement}`,
    '',
    'Give me your critical perspective in exactly these three sections:',
    '',
    '## What this analysis got right',
    '2–3 sentences on the strongest points.',
    '',
    '## What it missed or underestimated',
    'At least 3 bullet points covering blind spots, unexamined risks, or assumptions that need more scrutiny.',
    '',
    '## The one thing to validate first',
    'One specific, actionable validation step — not generic advice.',
  ].join('\n')

  const systemOverride = [
    'You are continuing a VentureFlow Innovation Sprint.',
    'The user wants to deepen this concept.',
    'Focus on unproven assumptions, weakest pillar scores, and the 30-day action plan.',
    'Do not re-summarize what is already known about the concept.',
    'Be direct, specific, and honest. Avoid vague encouragement.',
  ].join(' ')

  window.dispatchEvent(new CustomEvent('fm-chat-inject', {
    detail: {
      message,
      systemOverride,
    },
  }))
}
