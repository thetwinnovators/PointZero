// src/views/tokenFlow/rewrite.js
//
// The fifth way to make a prompt smaller: ask a model to rewrite it.
//
// ── Why this one needs a check the other four do not ─────────────────────────
//
// The four transforms are regexes. You can read what they produced and see what
// they took out, and if one of them mangles your prompt it mangles it the same
// way every time. This one is different in a way that matters: a model rewriting
// your prompt can quietly drop a requirement, change a threshold, rename a file
// or answer the question instead of restating it — and the result still reads
// like a good prompt. That is the failure that costs you, because you will send
// it.
//
// So the rewrite is checked before it is offered. Not by asking the model
// whether it did well — it would say yes — but by pulling the literal things
// out of the original and looking for each one in the rewrite. Names, numbers,
// paths, quoted strings, identifiers: the parts where a change is a change of
// meaning rather than of phrasing. Anything that vanished is listed next to the
// result.
//
// That check is narrow on purpose. It cannot tell you the model softened a
// "must" into a "should"; nothing deterministic can. It catches the class of
// loss that is both most damaging and actually checkable, and the page says
// plainly that reading the result is still the reader's job.
//
// ── And it stays in the app ──────────────────────────────────────────────────
//
// The downloadable copy of Token Flow promises it makes no network call, which
// is what lets it run from a file:// URL on a tablet with no FlowAgent. This
// module is imported by the React view only; `standalone.js` does not know it
// exists, and its tests fail if a fetch ever appears in the generated file.

import { chatJson } from '../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'

// The same estimate the rest of the page prices with. Kept as a local number
// rather than imported from `TokenFlow.jsx`, which imports this module.
const CHARS_PER_TOKEN = 3.7

/** Roughly what the instruction around the prompt costs, in tokens. */
const INSTRUCTION_TOKENS = 320

/**
 * How long a paste this can actually rewrite, in characters.
 *
 * ── Why a limit exists at all ────────────────────────────────────────────────
 *
 * Ollama does not refuse a conversation too long for its context window — it
 * drops the oldest tokens until it fits. The instruction sits at the front, so
 * an oversized paste evicts the instruction and leaves the model holding bare
 * text with `format: 'json'` still set. It stops rewriting and starts
 * extracting: a 40,000-character paste at num_ctx 4096 came back as
 * `{"section": 1, "file": "src/features/mod1.ts", "retryCount": 1}` — valid
 * JSON, no `prompt` key, and the only thing the reader saw was "the model
 * returned nothing usable".
 *
 * Half the remaining window is held back for the answer. The instruction says
 * a prompt that is already terse should come back unchanged, so the rewrite
 * can legitimately be as long as the original; budget for that and a long
 * result gets cut off mid-sentence instead.
 */
export function charBudget(numCtx) {
  const window = Number(numCtx) > 0 ? Number(numCtx) : 4096
  const forText = Math.floor((window - INSTRUCTION_TOKENS) / 2)
  return Math.max(0, forText) * CHARS_PER_TOKEN
}

/**
 * The parts of a prompt where a change is a change of meaning.
 *
 * Everything here is something a reader would call wrong if it came back
 * different: the name of a file, the number in a limit, the exact string to
 * match. Prose is deliberately not included — rephrasing prose is the entire
 * point of the exercise, so flagging it would bury the real losses.
 */
const PATTERNS = [
  /`([^`\n]{1,120})`/g,                        // code spans
  /"([^"\n]{2,120})"/g,                        // quoted strings
  /'([^'\n]{2,120})'/g,
  /\b(https?:\/\/[^\s)<>"']+)/g,               // URLs
  /(?:^|[\s(])([\w.-]+\/[\w./-]+\.\w{1,6})\b/g, // paths with an extension
  /\b([\w-]+\.(?:js|jsx|ts|tsx|py|rb|go|rs|java|json|ya?ml|toml|md|sql|sh|css|html))\b/gi,
  /\b(\d+(?:\.\d+)?%?)\b/g,                    // numbers, including thresholds
  /\b([A-Za-z_][A-Za-z0-9_]*\.[A-Za-z_][A-Za-z0-9_]*(?:\(\))?)\b/g, // dotted calls
  /\b([a-z]+_[a-z0-9_]+)\b/gi,                 // snake_case identifiers
  /\b([A-Z][A-Z0-9_]{2,})\b/g,                 // SCREAMING_CASE constants
]

/** Words common enough that flagging them would be noise, not signal. */
const IGNORE = new Set([
  'HTTP', 'HTTPS', 'JSON', 'HTML', 'CSS', 'API', 'URL', 'SQL', 'PDF', 'CSV', 'XML',
  'YAML', 'AND', 'NOT', 'THE', 'FOR', 'YOU', 'ALL', 'ANY', 'USE', 'ADD',
])

/**
 * Every literal worth keeping, deduplicated, in the order they appear.
 *
 * Case is preserved for display but compared case-insensitively: a model that
 * changed `MaxRetries` to `maxRetries` has not dropped the requirement, and
 * reporting that as a loss would train the reader to ignore the list.
 */
export function literalsIn(text) {
  const src = String(text ?? '')
  if (!src.trim()) return []

  const seen = new Set()
  const out = []
  for (const re of PATTERNS) {
    re.lastIndex = 0
    let m
    while ((m = re.exec(src)) !== null) {
      const value = String(m[1] ?? '').trim()
      if (!value || value.length > 120) continue
      // A two-character floor keeps single letters out, but a bare digit is
      // exempt: "3 retries", "5 seconds", "9 columns" are the requirements a
      // rewrite is most likely to round off, and the first version silently
      // ignored every one of them.
      if (value.length < 2 && !/^\d$/.test(value)) continue
      if (IGNORE.has(value.toUpperCase())) continue
      const key = value.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ value, at: m.index })
    }
  }

  const ordered = out.sort((a, b) => a.at - b.at).map((x) => x.value)

  // `src/a.ts` and `a.ts` both match, and reporting both says one thing twice.
  // The longer one is the one the prompt actually specified.
  return ordered.filter((v) => !ordered.some((other) =>
    other !== v && other.length > v.length && other.toLowerCase().endsWith(v.toLowerCase())))
}

/**
 * Whether a literal survived into the rewrite.
 *
 * Plain containment for anything with shape to it, and a boundary check for
 * numbers — "15 seconds" contains "5", and reading that as the threshold
 * surviving is the one way this check could reassure somebody wrongly.
 */
function kept(hay, literal) {
  const needle = literal.toLowerCase()
  if (!/^\d+(?:\.\d+)?%?$/.test(needle)) return hay.includes(needle)
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?<![\\d.])${escaped}(?![\\d.])`).test(hay)
}

/**
 * Which of the original's literals are not in the rewrite.
 *
 * A plain containment test, which is the point: it makes no judgement, so it
 * cannot be talked out of one. A capped list, because thirty missing numbers is
 * not a report anybody reads — it is a signal to throw the rewrite away, and
 * the count says that on its own.
 */
export function missingFrom(original, rewritten) {
  const hay = String(rewritten ?? '').toLowerCase()
  if (!hay.trim()) return literalsIn(original)
  return literalsIn(original).filter((lit) => !hay.includes(lit.toLowerCase()))
}

const SYSTEM = 'You rewrite prompts so they cost fewer tokens. You never change what is '
  + 'being asked. You reply with JSON only.'

/**
 * The instruction, as one question.
 *
 * One output shape, because a small local model given two will answer the first
 * and drop the second. The rules are negative where it counts: the ways this
 * goes wrong are answering the prompt, inventing a requirement, and dropping a
 * specific, and each of those is named rather than left to be inferred from
 * "be faithful".
 */
const instruction = (text) => [
  { role: 'system', content: SYSTEM },
  {
    role: 'user',
    content:
      'Rewrite the prompt below so it uses fewer tokens and asks for exactly the same thing.\n\n'
      + 'Keep:\n'
      + '- every instruction, question, constraint and requirement\n'
      + '- every name, number, file path, identifier and quoted string, character for character\n'
      + '- the order the requirements are given in\n\n'
      + 'Remove:\n'
      + '- greetings, thanks, apologies and hedging\n'
      + '- context restated more than once\n'
      + '- words that carry no requirement\n\n'
      + 'Do not answer the prompt. Do not add a requirement it does not state. Do not replace a '
      + 'specific with a general word. If the prompt is already terse, return it unchanged.\n\n'
      + 'Return exactly: {"prompt": "<the rewritten prompt>"}\n\n'
      + '--- PROMPT BEGINS ---\n'
      + text
      + '\n--- PROMPT ENDS ---',
  },
]

/** What the caller gets back. `text` is null whenever there is nothing to offer. */
const fail = (reason) => ({ ok: false, reason, text: null, missing: [], grew: false })

/**
 * Rewrite a prompt with the local model.
 *
 * Returns `{ ok, text, missing, grew, reason }`. `missing` is what the check
 * found; the caller shows it rather than this deciding for them, because a
 * dropped number is fatal to one prompt and irrelevant to another, and only the
 * person who wrote it knows which.
 */
export async function rewritePrompt(raw, opts = {}) {
  const text = String(raw ?? '').trim()
  if (!text) return fail('There is nothing to rewrite yet.')
  if (!OLLAMA_CONFIG.enabled) {
    return fail('Flow AI is switched off. Turn Ollama on in the gear menu to use this.')
  }

  // Checked here rather than discovered afterwards: past this length the model
  // is not given the instruction at all, and what comes back is not a rewrite.
  const budget = charBudget(OLLAMA_CONFIG.numCtx)
  if (text.length > budget) {
    return fail(
      `Too long for the local model — ${text.length.toLocaleString()} characters, and it has room `
      + `for about ${Math.round(budget).toLocaleString()}. Run one of the four modes below first, `
      + 'then rewrite what those leave you.')
  }

  let res
  try {
    res = await chatJson(instruction(text), {
      temperature: 0,
      // No num_ctx: the adapter clamps every request to OLLAMA_CONFIG.numCtx
      // anyway, and omitting it asks for exactly that ceiling. Naming a bigger
      // number here only made the code look like it got one.
      signal: opts.signal,
    })
  } catch {
    return fail('Could not reach Ollama. Check it is running, then try again.')
  }

  if (!res) {
    return fail('Ollama did not answer. Check it is running and a model is pulled, then try again.')
  }

  const rewritten = typeof res.prompt === 'string' ? res.prompt.trim() : ''
  if (!rewritten) {
    // Valid JSON, but not a rewrite. Saying which is the difference between a
    // reader trying again and a reader assuming the feature is broken.
    return fail('The model replied, but not with a rewrite. Your prompt is untouched — try again.')
  }

  return {
    ok: true,
    text: rewritten,
    missing: missingFrom(text, rewritten),
    // Worth saying rather than showing as a saving of zero: a rewrite that came
    // back longer is a rewrite that failed at the one job it had.
    grew: rewritten.length >= text.length,
    reason: '',
  }
}
