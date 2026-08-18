// Asked to list documents in the notes folder and say which look stale, the
// model emitted:
//
//   <tool_call>{"name": "get_saved_items", "args": {"folder": "notes"}}
//
// with no closing tag. The parser required </tool_call>, so it matched nothing,
// the call never ran, and the raw tag was rendered into the reply as prose —
// a message that reads like an answer while nothing was done.

import { describe, it, expect } from 'vitest'
import { parseToolCalls, stripUnrunnableToolCalls } from '../mcpTools.js'

describe('parseToolCalls', () => {
  it('parses a properly closed call', () => {
    const calls = parseToolCalls('<tool_call>{"name": "get_topics", "args": {"limit": 5}}</tool_call>')
    expect(calls).toHaveLength(1)
    expect(calls[0].name).toBe('get_topics')
    expect(calls[0].args).toEqual({ limit: 5 })
  })

  it('parses the unclosed emission that motivated this', () => {
    const text = '<tool_call>{"name": "get_saved_items", "args": {"folder": "notes"}}'
    const calls = parseToolCalls(text)
    expect(calls).toHaveLength(1)
    expect(calls[0].name).toBe('get_saved_items')
    expect(calls[0].args).toEqual({ folder: 'notes' })
  })

  it('keeps prose that follows an unclosed payload out of the call', () => {
    const text = 'Let me check.\n<tool_call>{"name": "get_topics", "args": {}}\nI will then summarise.'
    const [call] = parseToolCalls(text)
    expect(call.name).toBe('get_topics')
    expect(call.raw).not.toContain('summarise')
  })

  it('handles braces inside string values', () => {
    const [call] = parseToolCalls('<tool_call>{"name": "search", "args": {"query": "a } brace"}}')
    expect(call.args.query).toBe('a } brace')
  })

  it('replaces exactly what it matched', () => {
    const text = 'Before. <tool_call>{"name": "get_topics", "args": {}} After.'
    const [call] = parseToolCalls(text)
    const replaced = text.replace(call.raw, '[RAN]')
    expect(replaced).toBe('Before. [RAN] After.')
  })

  // A well-formed response must not be re-read by the lenient path.
  it('prefers closed calls and does not double-count', () => {
    const text = '<tool_call>{"name": "a", "args": {}}</tool_call><tool_call>{"name": "b", "args": {}}</tool_call>'
    expect(parseToolCalls(text).map((c) => c.name)).toEqual(['a', 'b'])
  })

  it('returns nothing for text that merely mentions the tag', () => {
    expect(parseToolCalls('The model emits <tool_call> when it wants a tool.')).toHaveLength(0)
  })

  it('returns nothing for a truncated, unparseable payload', () => {
    expect(parseToolCalls('<tool_call>{"name": "get_topics", "arg')).toHaveLength(0)
  })
})

describe('stripUnrunnableToolCalls', () => {
  it('removes an unclosed tag that could not be run', () => {
    expect(stripUnrunnableToolCalls('Here you go.\n<tool_call>{"name": "x"'))
      .toBe('Here you go.')
  })

  it('removes a closed tag too', () => {
    expect(stripUnrunnableToolCalls('A <tool_call>{"name":"x"}</tool_call> B')).toBe('A  B')
  })

  it('leaves ordinary prose untouched', () => {
    expect(stripUnrunnableToolCalls('Just a normal answer.')).toBe('Just a normal answer.')
  })
})
