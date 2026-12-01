// src/pointzero/core/proposals.js — Scout proposal text: split into its parts and
// joined back after editing. Pure.

/** Scout joins problem, target user and wedge into one field; split them back. */
export function splitProposal(problemStatement) {
  const text = String(problemStatement ?? '')
  const target = text.match(/^Target user:\s*(.+)$/m)?.[1]?.trim() ?? ''
  const wedge = text.match(/^Wedge:\s*(.+)$/m)?.[1]?.trim() ?? ''
  const problem = text.replace(/^Target user:.*$/m, '').replace(/^Wedge:.*$/m, '').trim()
  return { problem, target, wedge }
}

export function joinProposal({ problem, target, wedge }) {
  return [
    problem.trim(),
    target.trim() ? `Target user: ${target.trim()}` : null,
    wedge.trim() ? `Wedge: ${wedge.trim()}` : null,
  ].filter(Boolean).join('\n\n')
}
