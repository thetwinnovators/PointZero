// src/pointzero/lib/llm/context.js — how full a prompt leaves the context window.
//
// The window is 4096 tokens at most (ollamaConfig MAX_NUM_CTX). When the
// prompt leaves less than 1500 tokens for the answer, the model may cut the
// answer short or Ollama may drop the oldest part of the prompt, which is
// where the instructions are. The estimate is rough (4 characters a token)
// and deliberately errs early. Shown to the person, not only logged (FR-18).

export const ANSWER_RESERVE = 1500

export function estimateTokens(messages) {
  const chars = (Array.isArray(messages) ? messages : []).reduce((n, m) => n + String(m?.content ?? '').length, 0)
  return Math.ceil(chars / 4)
}

/** { estimatedTokens, numCtx, tight } — tight when under ANSWER_RESERVE tokens remain. */
export function contextPressure(messages, numCtx = 4096) {
  const estimatedTokens = estimateTokens(messages)
  return { estimatedTokens, numCtx, tight: estimatedTokens > numCtx - ANSWER_RESERVE }
}

/**
 * Text cut to about `maxTokens`, at a paragraph or sentence end where one is
 * near (agent-quality F2). Returns what was kept and whether anything was cut,
 * so the caller can say so: { text, cut, keptWords, totalWords }.
 */
export function fitText(text, maxTokens) {
  const s = String(text ?? '').trim()
  const words = (t) => (t.match(/\S+/g) ?? []).length
  const totalWords = words(s)
  const maxChars = Math.max(0, Math.floor(maxTokens * 4))
  if (s.length <= maxChars) return { text: s, cut: false, keptWords: totalWords, totalWords }
  let head = s.slice(0, maxChars)
  const para = head.lastIndexOf('\n\n')
  const sentence = Math.max(head.lastIndexOf('. '), head.lastIndexOf('.\n'))
  if (para > maxChars * 0.6) head = head.slice(0, para)
  else if (sentence > maxChars * 0.6) head = head.slice(0, sentence + 1)
  head = head.trim()
  return { text: head, cut: true, keptWords: words(head), totalWords }
}

/**
 * After a call (agent-quality F1): did the model read the whole prompt, and
 * did its answer finish? Ollama cuts a prompt longer than the window without
 * an error, dropping the start, where the instructions are, and still reports
 * done_reason "stop". The only sign is prompt_eval_count. Measured on
 * qwen2.5:7b at 4096: a 12,700-token prompt was read as 2,050 tokens, and
 * whole prompts were read within 10% of the estimate. A cached prompt can
 * report fewer tokens, but never 45% of the window, so both conditions hold.
 */
export function callHealth(messages, final = {}, numCtx = 4096) {
  const sentTokens = estimateTokens(messages)
  const readTokens = Number(final.promptEval) || 0
  const promptCut = readTokens > 0 && sentTokens > readTokens * 1.5 && readTokens >= numCtx * 0.45
  const answerCut = final.doneReason === 'length'
  return { sentTokens, readTokens, promptCut, answerCut }
}

/** What a cut prompt means, for the person. Never shown as a model answer. */
export function promptCutText({ sentTokens, readTokens }) {
  return `The model read only about ${readTokens} of the ${sentTokens} tokens sent, so it lost the start of the request, where the instructions are. Its answer was not used. Shorten the source text and try again.`
}

/** Thrown by streamChat after a call whose prompt Ollama cut. */
export class PromptCutError extends Error {
  constructor(health) {
    super(promptCutText(health))
    this.name = 'PromptCutError'
    this.health = health
  }
}
