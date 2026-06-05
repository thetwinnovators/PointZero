// src/lib/flowAI/detectAmusement.js
const LAUGH_PATTERNS = [
  /\b(ha+(ha)+)\b/i,         // ha, haha, hahaha, hahahaha
  /\b(he+(he)+)\b/i,         // hehe, hehehe
  /\blo+l+\b/i,              // lol, lool, looool
  /\brofl\b/i,
  /\blmao+\b/i,
  /\blmf+ao+\b/i,
  /\bxd+\b/i,
  /\byou'?re funny\b/i,
  /\bthat'?s funny\b/i,
  /\bthat'?s hilarious\b/i,
  /\bnice one\b/i,
  /\bgood one\b/i,
  /\bok that'?s good\b/i,
  /\bdying\b/i,
  /😂|🤣|😆|😅/u,            // user-typed emoji we accept inbound only
]

export function detectAmusement(text) {
  if (!text) return null
  const t = text.toLowerCase().trim()
  if (LAUGH_PATTERNS.some(re => re.test(t))) {
    // crude intensity score
    const intensity =
      /(ha){4,}|lo{2,}l|lmf+ao+|dying|hilarious|🤣/i.test(t) ? 'high'
      : /(ha){2,3}|lol|lmao|nice one|good one/i.test(t) ? 'medium'
      : 'low'
    return { laughed: true, intensity }
  }
  return null
}
