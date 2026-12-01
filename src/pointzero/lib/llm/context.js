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
