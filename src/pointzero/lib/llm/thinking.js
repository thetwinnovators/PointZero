// src/pointzero/lib/llm/thinking.js — which models think before answering,
// and which of them PointZero can tell to skip it.
//
// A thinking model spends its output on a hidden "thinking" phase first;
// within PointZero's 4096-token window that can leave no answer at all.
// Ollama can switch the phase off per request (`think: false`) for some
// families (user, 2026-12-04: use qwen3:8b with thinking off). Those are
// usable; the others still are not, and the picker warns about them.

/** Every family that thinks before answering. qwen3-coder answers without a thinking phase. */
export const THINKING_FAMILIES = /^(qwen3(?!-coder)|deepseek-r1|gpt-oss|magistral|phi4-reasoning|qwq)/i

/** Families whose thinking Ollama turns off with `think: false`. */
export const SWITCHABLE_FAMILIES = /^(qwen3(?!-coder)|deepseek-r1)/i

const name = (m) => String(m ?? '').replace(/^.*\//, '')

/** Thinks before answering and cannot be told not to: flagged in the picker. */
export const isThinkingModel = (m) => THINKING_FAMILIES.test(name(m)) && !SWITCHABLE_FAMILIES.test(name(m))

/** Thinks by default, but PointZero turns it off on every request. */
export const thinksUnlessTold = (m) => SWITCHABLE_FAMILIES.test(name(m))

/** The request field that turns thinking off, or nothing for other models. */
export const thinkOption = (m) => (thinksUnlessTold(m) ? { think: false } : {})
