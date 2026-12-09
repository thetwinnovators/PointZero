// src/pointzero/core/copilot/replyFormat.js — how Agent .0 lays out a reply
// (chat formatting, phase 3; approved by the user 2026-12-09). It goes at the
// very end of the system message, after the facts and files: tested on
// qwen2.5:7b over 112 replies, the same rules in the middle of the prompt did
// much worse. The citation line is only there when files are, because an
// example tag with no files made the model invent [F1].

const LINES = [
  'How to write your reply:',
  '- Your first sentence is the answer. Never begin with "It seems", "It sounds like", "I understand", "Sure" or "To ..."; never repeat the question.',
  '- Then short paragraphs of one to three sentences.',
  '- "- " bullets for items that sit side by side; "1." numbers only for steps that must be done in order. To label a bullet, start it with a few plain words and a colon, with no bold.',
  '- No title at the top and no "Summary" section. Only a long reply with three or more sections gets headings: one "### " heading per section, in sentence case (capitalise only the first word and names), instead of a bold line.',
  '- Bold at most three key terms in the whole reply, never a whole line.',
  '- When the person asks for a table, give a Markdown table: a header row, then a row of | --- |. Otherwise use a table only to compare two or more things on the same attributes.',
  { files: true, text: '- Put a file\'s tag right after the sentence or item it supports, like this: "...the sentence it supports [F1]." Not in parentheses, and only tags listed in FILES.' },
  '- Copy any score, verdict or figure exactly as PROJECT FACTS or FILES give it; never round, estimate or change one.',
  '- No emojis and no em dashes.',
  '- Stop after your last point. Do not add a summary, an offer, or a question such as "Would you like…" or "Do you want…". The one exception: if you must ask what the person means, the whole reply is that one question.',
]

/** The formatting rules for a free answer; `files`: whether FILES passages are in the prompt. */
export function replyFormat({ files = false } = {}) {
  return LINES.filter((l) => typeof l === 'string' || (l.files && files)).map((l) => (typeof l === 'string' ? l : l.text)).join('\n')
}
