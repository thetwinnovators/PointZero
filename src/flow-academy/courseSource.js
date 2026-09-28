/**
 * A Markdown document attached to a course.
 *
 * Attaching a .md means "build the course out of this", so the text has to
 * reach the syllabus AND every lesson — a syllabus that follows the document
 * while the lessons invent their own material is worse than not reading the
 * file at all, because it looks like it worked.
 *
 * That has two costs, and both are stated in the panel rather than absorbed
 * quietly:
 *
 *  · The model reads it. Flow Academy runs against a local Ollama with a fixed
 *    context window. A long document pushes the instructions out of that
 *    window, and the course degrades instead of failing — so only the first
 *    SOURCE_MAX_CHARS are sent, and the UI says when it had to cut.
 *  · The course is stored. Courses live in localStorage and travel inside every
 *    share export, so the document is carried with them. A file over
 *    SOURCE_MAX_BYTES is refused with its size named, rather than halved
 *    behind the user's back.
 */

/** Refuse anything larger outright — it would be stored, not just read. */
export const SOURCE_MAX_BYTES = 2 * 1024 * 1024

/** How much of the document is sent to the model. ~3k tokens. */
export const SOURCE_MAX_CHARS = 12000

const EXTENSIONS = ['.md', '.markdown']

export function isMarkdownFile(name) {
  const n = String(name || '').toLowerCase()
  return EXTENSIONS.some((ext) => n.endsWith(ext))
}

function readable(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/**
 * Read an attached file into a course source.
 *
 * Throws with a message meant for the panel — the caller shows it as-is, so it
 * says what was wrong with this file rather than that something failed.
 *
 * @returns {Promise<{name:string,text:string,totalChars:number,truncated:boolean}>}
 */
export async function readCourseSource(file) {
  if (!file) return null

  const name = String(file.name || 'document.md')
  if (!isMarkdownFile(name)) {
    throw new Error(`${name} is not Markdown. Attach a .md or .markdown file.`)
  }
  if (file.size > SOURCE_MAX_BYTES) {
    throw new Error(
      `${name} is ${readable(file.size)}. The limit is ${readable(SOURCE_MAX_BYTES)}, `
      + 'because the document is stored with the course and shared with it.',
    )
  }

  const raw = await file.text()
  const text = raw.replace(/\r\n/g, '\n').trim()
  if (!text) throw new Error(`${name} is empty.`)

  return {
    name,
    text: text.slice(0, SOURCE_MAX_CHARS),
    totalChars: text.length,
    truncated: text.length > SOURCE_MAX_CHARS,
  }
}

/**
 * The document as a prompt section, or '' when there is none.
 *
 * Delimited and labelled so the model treats it as material to teach from and
 * not as instructions addressed to it.
 */
export function sourceBlock(source) {
  if (!source?.text) return ''
  const note = source.truncated
    ? ' This is the opening of a longer document; do not refer to sections you cannot see.'
    : ''
  return (
    `\n\nSource document — "${source.name}". Build this course from the material below. `
    + 'Teach what it says; do not contradict it and do not invent facts it does not support.'
    + `${note}\n<<<SOURCE\n${source.text}\nSOURCE>>>\n`
  )
}

/**
 * A topic to generate under when the box was left empty: the document's first
 * heading, else its filename. Attaching a file should be enough on its own.
 */
export function topicFromSource(source) {
  if (!source?.text) return ''
  const heading = source.text.match(/^#{1,2}\s+(.+?)\s*$/m)
  if (heading) return heading[1].replace(/[#*`]/g, '').trim()
  return String(source.name)
    .replace(/\.(md|markdown)$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim()
}
