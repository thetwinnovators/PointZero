/**
 * Taking secrets out of text before it is stored or shown.
 *
 * ── Where this bites ─────────────────────────────────────────────────────
 *
 * Command output is the most likely place a credential appears without anyone
 * intending it. `npm install` prints the registry URL it authenticated to.
 * A failing script echoes the environment. A stack trace carries a connection
 * string. None of that is the model's doing and none of it is caught by
 * refusing to *read* .env — the file was never read, the value arrived in
 * stdout.
 *
 * It then lands in three places that outlive the run: the database, the
 * terminal panel, and the text handed back to the model, which carries it into
 * the next request. The database is the one that matters most, because it is
 * the one somebody exports.
 *
 * ── What this is and is not ──────────────────────────────────────────────
 *
 * It is a net, not a proof. Anything matching a known secret shape goes, and
 * anything a caller names explicitly goes. A sixteen-character string with no
 * structure is indistinguishable from a build hash and stays.
 *
 * So the ordering matters elsewhere: the jail refuses to read secret files in
 * the first place, and the environment is scrubbed before a command runs. This
 * catches what gets past both, and it is deliberately blunt — a redaction that
 * removes too much costs a person one confusing line, while one that removes
 * too little costs them a leaked key.
 */

export const REDACTED = '[redacted]'

/**
 * Shapes that are a secret whatever they are called.
 *
 * Each needs the value to be recoverable as a group, so the replacement can
 * keep the part that says *what* was removed and drop only the value.
 */
const VALUE_PATTERNS: Array<{ name: string; pattern: RegExp; keep?: 1 }> = [
  // KEY=value and "key": "value", where the key says it is a secret.
  {
    name: 'named assignment',
    pattern: /\b([A-Za-z0-9_.-]*(?:secret|token|password|passwd|api[_-]?key|access[_-]?key|private[_-]?key|credential|auth)[A-Za-z0-9_.-]*)\b(\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;)\]}"']+)/gi,
    keep: 1,
  },
  // A URL carrying credentials: scheme://user:pass@host
  { name: 'url credentials', pattern: /\b([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi, keep: 1 },
  // Authorization headers, however they are printed.
  { name: 'bearer', pattern: /\b(authorization\s*:\s*)(bearer\s+)?[A-Za-z0-9._~+/=-]{12,}/gi, keep: 1 },
  // Vendor-shaped keys, which are unmistakable.
  { name: 'openai', pattern: /\bsk-[A-Za-z0-9_-]{16,}\b/g },
  { name: 'anthropic', pattern: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g },
  { name: 'github', pattern: /\bgh[pousr]_[A-Za-z0-9]{16,}\b/g },
  { name: 'slack', pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: 'aws access key', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { name: 'google', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: 'npm', pattern: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { name: 'jwt', pattern: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  { name: 'private key block', pattern: /-----BEGIN[^-]*PRIVATE KEY-----[\s\S]*?-----END[^-]*PRIVATE KEY-----/g },
]

export interface RedactionResult {
  text: string
  /** How many values were removed, for saying so without saying what. */
  count: number
}

/**
 * Remove secrets from text.
 *
 * `alsoRedact` is for values this process knows are secret because it holds
 * them — an API key out of the daemon's own environment, say. They are matched
 * literally, so they are caught whatever shape they have.
 */
export function redact(text: string, alsoRedact: string[] = []): RedactionResult {
  if (!text) return { text: text ?? '', count: 0 }
  let out = text
  let count = 0

  // Literals first: a known value should go even if it also sits inside
  // something a pattern would have mangled.
  for (const literal of alsoRedact) {
    // Short values are not worth matching — 'a' or 'dev' would redact prose.
    if (!literal || literal.length < 8) continue
    const escaped = literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    out = out.replace(new RegExp(escaped, 'g'), () => { count++; return REDACTED })
  }

  for (const { pattern, keep } of VALUE_PATTERNS) {
    out = out.replace(pattern, (...args) => {
      count++
      if (!keep) return REDACTED
      // Keep the named groups up to `keep`, so a reader still sees which
      // setting was removed rather than an anonymous hole.
      const groups = args.slice(1, 1 + keep + 1).filter((g) => typeof g === 'string')
      return `${groups.join('')}${REDACTED}`
    })
  }

  return { text: out, count }
}

/** The daemon's own secrets, so they are never echoed back by a child. */
export function processSecrets(env: NodeJS.ProcessEnv = process.env): string[] {
  const out: string[] = []
  for (const [key, value] of Object.entries(env)) {
    if (!value || value.length < 8) continue
    if (/secret|token|password|passwd|api[_-]?key|access[_-]?key|credential|auth/i.test(key)) {
      out.push(value)
    }
  }
  return out
}
