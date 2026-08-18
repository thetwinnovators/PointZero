// "Organize my C:\\Users\\JenoU\\Downloads folder" never reached the agent loop.
// It went to document retrieval, found nothing, and the model answered:
//
//   "FlowAgent is designed for managing financial and personal data within its
//    own ecosystem. Organizing your local file system isn't a feature we
//    support directly."
//
// That policy does not exist. Desktop Commander exposes read_file, write_file
// and start_search, and the daemon's file adapter is rooted on the user's
// profile. The loop was gated on multi-step work when the criterion should have
// been "does this need a tool" — a one-step tool request had no way in.

import { describe, it, expect } from 'vitest'
import { needsTools } from '../retrieve.js'

// Built with String.raw so the backslashes survive. Written as ordinary escaped
// literals, JS reads \n inside a Windows path as a newline and the assertion
// silently tests a string containing no path at all.
const WIN_FOLDER = String.raw`organize my C:\Users\JenoU\Downloads folder`
const WIN_FILE   = String.raw`read C:\Users\JenoU\Downloads\notes.txt`

describe('needsTools — reaches the agent loop', () => {
  it('catches the request that was refused', () => {
    expect(needsTools(WIN_FOLDER)).toBe(true)
    expect(needsTools('organize my downloads folder')).toBe(true)
  })

  it('catches an explicit Windows path', () => {
    expect(WIN_FILE).toContain('\\')          // the fixture really has backslashes
    expect(needsTools(WIN_FILE)).toBe(true)
  })

  it('catches POSIX and home paths', () => {
    expect(needsTools('what is in ~/Documents')).toBe(true)
    expect(needsTools('open /var/log/system.log')).toBe(true)
  })

  it('catches file and folder operations by name', () => {
    for (const q of [
      'rename the files in that folder',
      'move these files to another directory',
      'clean up my desktop folder',
      'list the files in the project directory',
      'back up my downloads folder',
    ]) {
      expect(needsTools(q), q).toBe(true)
    }
  })
})

describe('needsTools — leaves the library alone', () => {
  // "My documents" is FlowAgent's own library, not the filesystem. Sending
  // these to the loop would spend a tool call on a retrieval question.
  it('does not fire on questions about the document library', () => {
    for (const q of [
      'what do my documents say about loop engineering',
      'summarise my saved articles',
      'search the web for product design ideas',
      'which topics am I following',
      'hey',
    ]) {
      expect(needsTools(q), q).toBe(false)
    }
  })

  it('handles empty input', () => {
    expect(needsTools('')).toBe(false)
    expect(needsTools(null)).toBe(false)
  })
})
