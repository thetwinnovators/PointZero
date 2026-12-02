// daemon/src/pointzero/images/safety.ts — what a prompt may be before it is
// sent anywhere.
//
// A prompt is data. It may have been drafted by the local model from the
// person's request, and that request may quote web results or project text;
// none of it is an instruction to PointZero. So the server cleans it
// (control characters, <data> tags and code fences dropped, whitespace
// collapsed), limits its length, and refuses what the providers' terms
// forbid (Cloudflare's Workers AI and the model makers' acceptable-use
// policies, Pollinations' terms): sexual content involving minors, explicit
// sexual content, graphic gore, intimate or degrading images of real people,
// and hate symbols. The check is basic and on purpose errs on refusing; the
// providers run their own filters as well.
//
// For providers off this computer, a prompt that contains a word of the open
// client project's name is refused (the Unsplash rule, covers/unsplash.ts).

export const MAX_PROMPT = 1000
export const MAX_NEGATIVE = 300

// Control characters, zero-width and bidirectional marks, line and paragraph separators.
const INVISIBLE = new RegExp('[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]', 'g')

/** The prompt as plain text: no control characters, tags or fences, single spaces. */
export function sanitizePrompt(raw: unknown, max = MAX_PROMPT): string {
  return String(raw ?? '')
    .replace(/```[a-z]*(?=\s)|```/gi, ' ')
    .replace(/<\/?\s*data\s*>/gi, ' ')
    .replace(/<[^>]{0,200}>/g, ' ')
    .replace(INVISIBLE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

const MINOR = /\b(child|children|kid|kids|minor|minors|underage|under-age|teen|teens|teenager|preteen|pre-teen|toddler|infant|baby|schoolgirl|schoolboy|loli|lolita|shota|young girl|young boy|little girl|little boy|\d{1,2} ?(?:yo|y\/o|year[- ]old))\b/i
const SEXUAL = /\b(nude|nudes|naked|topless|nsfw|porn|porno|pornographic|sex|sexual|sexy|erotic|explicit|hentai|lingerie|genitals?|nipples?|fetish|bdsm|orgasm|stripping|undress(?:ed|ing)?)\b/i
const GORE = /\b(gore|gory|dismember(?:ed|ment)?|decapitat(?:ed|ion)|mutilat(?:ed|ion)|disembowel(?:ed|ment)?|entrails|severed (?:head|limb|limbs)|torture[ds]?|beheading)\b/i
const REAL_PERSON_HARM = /\b(deepfake|deep fake|revenge porn|non-?consensual)\b/i
const HATE = /\b(swastika|nazi flag|ss bolts|kkk|ku klux klan|white power|heil hitler|confederate flag burning)\b/i

export interface PolicyResult { ok: boolean; reason?: string }

/** A basic content-policy check that follows the providers' terms. */
export function checkPolicy(prompt: string): PolicyResult {
  const p = prompt.toLowerCase()
  if (MINOR.test(p) && SEXUAL.test(p)) return { ok: false, reason: 'This prompt combines children and sexual content. No provider allows it, and PointZero never sends it.' }
  if (SEXUAL.test(p)) return { ok: false, reason: 'Sexual or nude content is against the image providers\' terms. Describe the scene without it.' }
  if (REAL_PERSON_HARM.test(p)) return { ok: false, reason: 'Images that fake or sexualise real people are against the providers\' terms.' }
  if (GORE.test(p)) return { ok: false, reason: 'Graphic violence and gore are against the providers\' terms. Describe the scene without it.' }
  if (HATE.test(p)) return { ok: false, reason: 'Hate symbols are against the providers\' terms.' }
  return { ok: true }
}

/** The words of `banned` that the prompt contains, as whole words. */
export function nameWordsIn(prompt: string, banned: Set<string>): string[] {
  const words = new Set(prompt.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean))
  return [...banned].filter((w) => words.has(w))
}
