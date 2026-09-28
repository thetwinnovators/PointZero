/**
 * Attaching a .md to a course.
 *
 * The file picker cannot be driven from a test, so what is checked here is
 * everything that happens to the file once it is in hand: which files are
 * refused and why, what is actually sent to the model, and whether the panel
 * is told when the document had to be cut.
 */
import { describe, it, expect } from 'vitest'
import {
  readCourseSource,
  sourceBlock,
  topicFromSource,
  isMarkdownFile,
  SOURCE_MAX_CHARS,
  SOURCE_MAX_BYTES,
} from '../courseSource.js'

/** A stand-in for the browser's File. */
function file(name, text, size = null) {
  return { name, size: size ?? text.length, text: async () => text }
}

describe('which files are accepted', () => {
  it('takes .md and .markdown, in any case', () => {
    expect(isMarkdownFile('notes.md')).toBe(true)
    expect(isMarkdownFile('NOTES.MD')).toBe(true)
    expect(isMarkdownFile('spec.markdown')).toBe(true)
  })

  it('refuses anything else by name, saying what it wanted', async () => {
    await expect(readCourseSource(file('report.pdf', 'x'))).rejects.toThrow(/\.md or \.markdown/)
    expect(isMarkdownFile('notes.md.exe')).toBe(false)
  })

  it('refuses a file too large to carry, and names its size', async () => {
    const big = file('huge.md', 'x', SOURCE_MAX_BYTES + 1)
    await expect(readCourseSource(big)).rejects.toThrow(/MB/)
  })

  it('refuses an empty file rather than building a course from nothing', async () => {
    await expect(readCourseSource(file('empty.md', '   \n\n  '))).rejects.toThrow(/is empty/)
  })

  it('returns null for no file at all', async () => {
    await expect(readCourseSource(null)).resolves.toBeNull()
  })
})

describe('what reaches the model', () => {
  it('passes a short document through whole, and says it was not cut', async () => {
    const s = await readCourseSource(file('notes.md', '# Title\n\nBody text.'))
    expect(s.text).toBe('# Title\n\nBody text.')
    expect(s.truncated).toBe(false)
    expect(s.totalChars).toBe('# Title\n\nBody text.'.length)
  })

  it('cuts a long document, and reports both numbers so the panel can say so', async () => {
    const long = 'a'.repeat(SOURCE_MAX_CHARS + 500)
    const s = await readCourseSource(file('long.md', long))
    expect(s.text).toHaveLength(SOURCE_MAX_CHARS)
    expect(s.truncated).toBe(true)
    expect(s.totalChars).toBe(SOURCE_MAX_CHARS + 500)
  })

  it('normalises CRLF, so a Windows file is not counted as longer than it reads', async () => {
    const s = await readCourseSource(file('crlf.md', '# A\r\n\r\nB\r\n'))
    expect(s.text).toBe('# A\n\nB')
  })
})

describe('the prompt section', () => {
  it('is empty when nothing is attached, so the prompt is unchanged', () => {
    expect(sourceBlock(null)).toBe('')
    expect(sourceBlock({ name: 'x.md', text: '' })).toBe('')
  })

  it('carries the text inside a delimiter and names the file', () => {
    const b = sourceBlock({ name: 'spec.md', text: 'Hello', truncated: false })
    expect(b).toContain('spec.md')
    expect(b).toContain('<<<SOURCE')
    expect(b).toContain('Hello')
    expect(b).toContain('SOURCE>>>')
  })

  it('warns the model when it is only seeing the opening of a longer file', () => {
    const b = sourceBlock({ name: 'spec.md', text: 'Hello', truncated: true })
    expect(b).toMatch(/opening of a longer document/i)
  })
})

describe('naming the course when the topic box is empty', () => {
  it('uses the first heading', () => {
    expect(topicFromSource({ name: 'a.md', text: '# Retrieval Augmented Generation\n\nBody' }))
      .toBe('Retrieval Augmented Generation')
  })

  it('falls back to the filename, made readable', () => {
    expect(topicFromSource({ name: 'vector-search_notes.md', text: 'No heading here' }))
      .toBe('vector search notes')
  })

  it('is empty when there is no document, so Generate stays disabled', () => {
    expect(topicFromSource(null)).toBe('')
  })
})
