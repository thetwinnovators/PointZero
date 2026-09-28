// daemon/src/flow-academy/report/oneLine.ts
//
// A field that has room for one line, given text that may be a whole document.
//
// ── The case this exists for ─────────────────────────────────────────────────
//
// "Topic" on a cover page is a label — a few words naming what the course is
// about. But a topic is whatever somebody typed into "What would you like to
// learn?", and people paste. One real course carried an entire workshop plan:
// markdown tables, `**bold**`, `<br>` tags, several thousand characters. Printed
// into a metadata cell with no bound it ran the length of the page, straight
// through the title, the running header and the footer.
//
// The cover was not wrong to show the topic. It was wrong to assume the topic
// was short, and to print whatever arrived as though it were plain prose.
//
// ── Shortened visibly, never silently ────────────────────────────────────────
//
// The ellipsis is the point: a truncated topic has to look truncated, or a
// reader takes the first clause as the whole thing. Cutting on a word boundary
// is so the break reads as a decision rather than a glitch.

/** Markup that turns up in pasted text and means nothing in a one-line field. */
const MARKDOWN_NOISE: Array<[RegExp, string]> = [
  // Tags first: a pasted document is full of <br>, and the line breaks it
  // stands for are exactly what has to become spaces here.
  [/<[^>]{0,200}>/g, ' '],
  // Fenced and inline code markers, keeping what is inside them.
  [/```+/g, ' '],
  [/`([^`]*)`/g, '$1'],
  // Emphasis, keeping the words.
  [/\*\*([^*]*)\*\*/g, '$1'],
  [/\*([^*]*)\*/g, '$1'],
  [/__([^_]*)__/g, '$1'],
  // Table rules — `| :--- | :--- |` — and then the pipes themselves, which
  // separate cells rather than words and read as noise run together.
  [/\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?/g, ' '],
  [/\s*\|\s*/g, ' · '],
  // Heading hashes and list bullets at the start of a line.
  [/^\s*#{1,6}\s*/gm, ''],
  [/^\s*[-*+]\s+/gm, ''],
  // Link syntax, keeping the text and dropping the target.
  [/\[([^\]]*)\]\([^)]*\)/g, '$1'],
]

/**
 * Text reduced to a single readable line, at most `max` characters.
 *
 * Returns '' for nothing, so a caller can fall back to an em dash rather than
 * printing an empty cell that looks like a rendering fault.
 */
export function oneLine(value: unknown, max = 160): string {
  let text = typeof value === 'string' ? value : ''
  if (!text.trim()) return ''

  for (const [pattern, replacement] of MARKDOWN_NOISE) {
    text = text.replace(pattern, replacement)
  }

  // Every kind of break becomes a space, then runs of space become one. A
  // separator left stranded at either end is dropped: `· something ·` is what
  // the table-pipe rule leaves behind on a row that started with a cell wall.
  text = text
    .replace(/\s+/g, ' ')
    .replace(/(?:\s*·\s*){2,}/g, ' · ')
    .replace(/^[\s·]+|[\s·]+$/g, '')
    .trim()

  if (text.length <= max) return text

  // Cut on a word boundary so the break reads as a decision. If the last space
  // is very early — one enormous unbroken token — cut mid-word rather than
  // returning almost nothing.
  const clipped = text.slice(0, max)
  const lastSpace = clipped.lastIndexOf(' ')
  const cut = lastSpace > max * 0.6 ? clipped.slice(0, lastSpace) : clipped
  return `${cut.replace(/[\s·,;:.—-]+$/, '')}…`
}
