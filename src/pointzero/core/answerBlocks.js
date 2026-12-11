// src/pointzero/core/answerBlocks.js — splits interview answers into one
// block per question, for the two-column Answers in Problem definition (user, 2026-12-03).

/** One block per question ("Q1: …", "**Q2.** …", "Question 3:" at a line start); one block if there are no such lines. */
export function questionBlocks(text) {
  const lines = String(text ?? '').split('\n')
  const start = /^\s*(?:\*\*|#+\s*)?(?:Q\s*\d+\s*[:.)]|Question\s+\d+\s*[:.)])/i
  const blocks = []
  for (const line of lines) {
    if (start.test(line) || !blocks.length) blocks.push([line])
    else blocks.at(-1).push(line)
  }
  return blocks.map((b) => b.join('\n').trim()).filter(Boolean)
}
