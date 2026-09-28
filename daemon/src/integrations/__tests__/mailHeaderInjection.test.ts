// A newline in a draft's To or Subject must not become a header.
//
// Found by a Flow Reports scan of this repository: `createDraft` builds raw
// MIME by joining `Name: value` lines with CRLF, and interpolated the caller's
// `to` and `subject` straight in. A value containing a CR or an LF does not
// make a longer value — it ends that header and starts another.

import { describe, it, expect } from 'vitest'
import { __testing } from '../gmailImapService.js'

const { headerValue } = __testing

describe('a value going onto a header line', () => {
  it.each([
    ['a Bcc smuggled into a subject', 'Hello\r\nBcc: someone@example.com'],
    ['a bare newline', 'Hello\nBcc: someone@example.com'],
    ['a bare carriage return', 'Hello\rBcc: someone@example.com'],
    ['a blank line, which would end the headers', 'Hello\r\n\r\nnot the body'],
  ])('flattens %s', (_label, raw) => {
    const out = headerValue(raw)
    expect(out).not.toMatch(/[\r\n]/)
  })

  // The text survives — this strips the line break, not the content. A subject
  // pasted from somewhere with a newline in it is the ordinary case.
  it('keeps the words', () => {
    expect(headerValue('Quarterly\r\nreview')).toBe('Quarterly review')
  })

  it('handles nothing at all', () => {
    expect(headerValue(undefined)).toBe('')
    expect(headerValue(null)).toBe('')
  })

  it('leaves an ordinary value alone', () => {
    expect(headerValue('Re: your message')).toBe('Re: your message')
  })
})
