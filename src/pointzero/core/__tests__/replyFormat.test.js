// How Agent .0 is told to lay out a reply (core/copilot/replyFormat.js,
// approved 2026-12-09): the rules close the system message, count toward the
// token budget, and mention file tags only when FILES passages are there
// (with no files, an example tag made the model invent [F1]).
import { describe, it, expect } from 'vitest'
import { buildCopilotMessages } from '../copilot/context.js'
import { replyFormat } from '../copilot/replyFormat.js'

const item = { id: 's1', title: 'Gym churn', problemStatement: 'Gym owners lose members.', status: 'complete', stage5: { pillars: {} } }
const manifest = { pages: [], components: [], concepts: [], rules: [] }
const system = (o) => buildCopilotMessages({ question: 'Why do members leave?', item, manifest, ...o }).messages[0].content

describe('reply format in the system prompt', () => {
  it('closes the system message', () => {
    expect(system({}).endsWith(replyFormat({ files: false }))).toBe(true)
    expect(replyFormat()).toMatch(/^How to write your reply:/)
  })

  it('mentions file tags only with files', () => {
    // The user's sources rule (2026-12-06) still names "the file tag ([F1])"; only the FILES lines depend on files.
    expect(system({})).not.toMatch(/cite it as \[F1\]|FILES are passages|a file's tag/)
    expect(replyFormat({ files: false })).not.toMatch(/\[F1\]/)
    const withFiles = system({ files: [{ name: 'notes.md', n: 0, text: 'Owner A finds out late.' }] })
    expect(withFiles).toMatch(/cite it as \[F1\], \[F2\]/)
    expect(withFiles.endsWith(replyFormat({ files: true }))).toBe(true)
    expect(replyFormat({ files: true })).toMatch(/right after the sentence or item it supports/)
  })

  it('counts toward the budget', () => {
    const big = { ...item, problemStatement: 'x '.repeat(5000) }
    const out = buildCopilotMessages({ question: 'Why?', item: big, manifest, numCtx: 2048 })
    expect(out.messages[0].content.endsWith(replyFormat())).toBe(true)
    expect(out.estimatedTokens).toBeLessThanOrEqual(2048)
  })

  it('keeps the rules on scores and verdicts', () => {
    expect(system({})).toMatch(/Never state a score, verdict or reason other than the ones in the facts/)
    expect(replyFormat()).toMatch(/Copy any score, verdict or figure exactly/)
  })
})
