// @vitest-environment node
// Agent .0 reply Markdown (ui/chat/replyMarkdown.js): the normalizer repairs
// small-model habits without changing a word, the parser gives real blocks,
// links keep only safe targets, hostile input stays fast, and a reply cut at
// any point never shows half-written markup. Fixtures are 84 real replies
// from qwen2.5:7b on a fake project (chat formatting, phases 1 and 3).
import { describe, it, expect } from 'vitest'
import { normalizeReply, parseReply, parseInline, headingTags, safeReplyHref, replyPlainText, inlinePlain } from '../chat/replyMarkdown.js'
import replies from './fixtures/agentReplies.json'

const blocks = (t, o) => parseReply(normalizeReply(t, o))
// Words, without the action block and code fence labels (a label shows above the code, not in it).
const words = (t) => String(t).replace(/```action[\s\S]*?```/gi, '').replace(/^ {0,3}(```|~~~)[^\n]*/gm, '').match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? []

describe('normalizeReply', () => {
  it('repairs bullets, numbering, heading spacing and bold labels', () => {
    expect(normalizeReply('• one\n* two\n+ three')).toBe('- one\n- two\n- three')
    expect(normalizeReply('1) first\n2) second')).toBe('1. first\n2. second')
    expect(normalizeReply('##Next steps')).toBe('## Next steps')
    expect(normalizeReply('### **Research plan**')).toBe('### Research plan')
    expect(normalizeReply('- **Cost**: low')).toBe('- **Cost:** low')
    expect(normalizeReply('**Cost** : low')).toBe('**Cost:** low')
  })

  it('takes tags out of brackets and apart', () => {
    expect(normalizeReply('Members leave ([F1]).')).toBe('Members leave [F1].')
    expect(normalizeReply('Two say so ([F1], [F2]).')).toBe('Two say so [F1] [F2].')
    expect(normalizeReply('Seen in [F1, F2].')).toBe('Seen in [F1] [F2].')
    expect(normalizeReply('Seen in [F1][F2].')).toBe('Seen in [F1] [F2].')
  })

  it('adds a missing table separator row', () => {
    expect(normalizeReply('| A | B |\n| 1 | 2 |')).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |')
  })

  it('leaves code fences alone', () => {
    const code = '```js\n* not a bullet\n1) not a list\n```'
    expect(normalizeReply(code)).toBe(code)
  })

  it('removes the action block, whole or still arriving', () => {
    expect(normalizeReply('Answer.\n```action\n{"action":"x"}\n```')).toBe('Answer.\n')
    expect(normalizeReply('Answer.\n```action\n{"act', { streaming: true })).toBe('Answer.\n')
  })

  it('holds back a last line that is still only markup while streaming', () => {
    expect(normalizeReply('Text\n```', { streaming: true })).toBe('Text')
    expect(normalizeReply('Text\n- ', { streaming: true })).toBe('Text')
    expect(normalizeReply('| A | B |\n| --', { streaming: true })).toBe('| A | B |')
    expect(normalizeReply('Text\n- ', { streaming: false })).toBe('Text\n- ')
  })

  it.each(replies.map((r) => [r.id, r]))('%s: keeps every word', (_, r) => {
    expect(words(normalizeReply(r.raw ?? r.text))).toEqual(words(r.raw ?? r.text))
    expect(words(normalizeReply(r.text))).toEqual(words(r.text))
  })
})

describe('parseReply', () => {
  it('gives headings relative levels, h3 to h5, never h1 or h2', () => {
    const b = blocks('# Big\n\ntext\n\n## Mid\n\n#### Deep\n\n###### Deepest')
    expect(headingTags(b)).toEqual({ 1: 3, 2: 4, 4: 5, 6: 5 })
    expect(headingTags(blocks('#### Alone'))).toEqual({ 4: 3 })
  })

  it('reads a two-level list; deeper items show at level 2; loose lists stay one list', () => {
    const [l] = blocks('1. One\n   - a\n      - deep\n\n2. Two\n3. Three')
    expect(l).toMatchObject({ type: 'list', ordered: true, start: 1 })
    expect(l.items.map((i) => i.text)).toEqual(['One', 'Two', 'Three'])
    expect(l.items[0].sub[0].items.map((i) => i.text)).toEqual(['a', 'deep'])
  })

  it('keeps a list start and splits a list that changes kind', () => {
    const b = blocks('3. Three\n4. Four\n- dash')
    expect(b.map((x) => [x.type, x.ordered, x.start])).toEqual([['list', true, 3], ['list', false, 1]])
  })

  it('keeps a lead-in label apart', () => {
    const [l] = blocks('- Cost: low\n- **Speed:** fast\n- plain item, no label')
    expect(l.items.map((i) => i.lead)).toEqual(['Cost', 'Speed', null])
  })

  it('reads tables with alignment, number columns and short rows padded', () => {
    const [t] = blocks('| Name | Price |\n| :--- | ---: |\n| Alpha | 29 |\n| Beta |')
    expect(t).toMatchObject({ type: 'table', headers: ['Name', 'Price'], align: [null, 'right'], rows: [['Alpha', '29'], ['Beta', '']] })
    expect(blocks('| A | B |\n|---|---|\n| x | 1 |\n| y | 2.5 |')[0].numeric).toEqual([false, true])
  })

  it('reads code, quotes, key: value lines and rules', () => {
    expect(blocks('```py\nx = 1\n```')[0]).toMatchObject({ type: 'code', lang: 'py', code: 'x = 1', closed: true })
    expect(blocks('```\nopen')[0]).toMatchObject({ type: 'code', closed: false })
    expect(blocks('> > > quoted\n> more')[0]).toMatchObject({ type: 'quote', paras: ['quoted\nmore'] })
    expect(blocks('Price: 29 a month\nSites: one')[0]).toMatchObject({ type: 'pairs', items: [{ term: 'Price', value: '29 a month' }, { term: 'Sites', value: 'one' }] })
    expect(blocks('Note: just one line')[0].type).toBe('paragraph')
    expect(blocks('---')[0].type).toBe('rule')
  })

  it.each(replies.map((r) => [r.id, r]))('%s: parses, and Copy keeps every word', (_, r) => {
    const b = blocks(r.text)
    expect(b.length).toBeGreaterThan(0)
    expect(words(replyPlainText(r.text))).toEqual(words(r.text))
  })
})

describe('parseInline', () => {
  const t = (s) => parseInline(s).map((k) => k.t)
  it('reads code, bold, emphasis, links, tags and line breaks', () => {
    expect(t('a `x` **b** *c* _d_ [e](https://example.com) [F1]\nz')).toEqual(['text', 'code', 'text', 'strong', 'text', 'em', 'text', 'em', 'text', 'link', 'text', 'cite', 'br', 'text'])
  })
  it('leaves unclosed markup and snake_case as typed', () => {
    expect(parseInline('**Cost')).toEqual([{ t: 'text', v: '**Cost' }])
    expect(parseInline('a snake_case_name here')).toEqual([{ t: 'text', v: 'a snake_case_name here' }])
    expect(parseInline('[label](https://exa').some((k) => k.t === 'link' && inlinePlain(k.c) === 'label')).toBe(false)
    expect(inlinePlain(parseInline('[label](https://exa'))).toBe('[label](https://exa')
  })
  it('shows images as their alt text', () => {
    expect(parseInline('![chart](https://example.com/a.png)')).toEqual([{ t: 'image', alt: 'chart' }])
  })
  it('links bare web addresses without trailing punctuation', () => {
    const [, link, rest] = parseInline('See https://example.com/a. Next')
    expect(link).toMatchObject({ t: 'link', kind: 'external', href: 'https://example.com/a' })
    expect(rest.v).toBe('. Next')
  })
})

describe('safeReplyHref', () => {
  it('allows http, https, mailto and in-app paths only', () => {
    expect(safeReplyHref('https://example.com')).toMatchObject({ kind: 'external' })
    expect(safeReplyHref('http://example.com')).toMatchObject({ kind: 'external' })
    expect(safeReplyHref('mailto:owner@example.com')).toMatchObject({ kind: 'mailto' })
    expect(safeReplyHref('/sprints/abc')).toMatchObject({ kind: 'app' })
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', 'vbscript:x', '//evil.example', '/\\evil.example',
      'file:///etc/passwd', 'mailto:a@b.com?subject=x', 'java\nscript:alert(1)', 'https://exa mple.com', '']) {
      expect(safeReplyHref(bad)).toBeNull()
    }
  })
})

describe('hostile input stays fast', () => {
  const payloads = {
    'long line': 'a'.repeat(200_000),
    'long url': `https://example.com/${'a'.repeat(100_000)}${'.'.repeat(50_000)}`,
    stars: '*'.repeat(50_000),
    'bold openers': '**a '.repeat(20_000),
    underscores: '_a'.repeat(30_000),
    brackets: '['.repeat(50_000),
    'link openers': '[a]('.repeat(20_000),
    backticks: '`'.repeat(50_000),
    'backtick runs': '`a``'.repeat(20_000),
    'deep quotes': `${'> '.repeat(20_000)}x`,
    'deep lists': Array.from({ length: 2_000 }, (_, i) => `${' '.repeat(i * 2)}- item ${i}`).join('\n'),
    'many tables': '| a | b |\n|---|---|\n'.repeat(5_000),
    'heading spaces': `# ${' '.repeat(100_000)}x`,
    'pipes': '|'.repeat(100_000),
  }
  it.each(Object.entries(payloads))('%s', (_, p) => {
    const t0 = performance.now()
    const b = blocks(p)
    for (const x of b) if (x.text) parseInline(x.text)
    replyPlainText(p)
    blocks(p, { streaming: true })
    expect(performance.now() - t0).toBeLessThan(1500)
  })
  it('shows deep nesting at two levels at most', () => {
    const [l] = blocks(payloads['deep lists'])
    expect(l.items.length).toBe(1)
    expect(l.items[0].sub.every((s) => s.items.every((i) => !('sub' in i)))).toBe(true)
  })
})

/** What a block shows as text, as the renderer would (inline markup resolved). */
function shown(b) {
  const p = (s) => inlinePlain(parseInline(s))
  if (b.type === 'code') return ''
  if (b.type === 'heading' || b.type === 'paragraph') return p(b.text)
  if (b.type === 'list') return b.items.flatMap((i) => [p(i.text), ...i.sub.flatMap((s) => s.items.map((x) => p(x.text)))]).join('\n')
  if (b.type === 'table') return [b.headers, ...b.rows].flat().map(p).join('\n')
  if (b.type === 'quote') return b.paras.map(p).join('\n')
  if (b.type === 'pairs') return b.items.map((x) => `${p(x.term)} ${p(x.value)}`).join('\n')
  return ''
}

describe('streaming: a reply cut at every point', () => {
  it.each(replies.map((r) => [r.id, r]))('%s: never shows a fence, a separator row, a heading mark or a bare list marker', (_, r) => {
    const raw = r.raw ?? r.text
    const final = blocks(raw)
    for (let k = 1; k <= raw.length; k++) {
      const part = blocks(raw.slice(0, k), { streaming: true })
      for (const b of part) {
        const s = shown(b)
        expect(s, `cut at ${k}`).not.toMatch(/```|~~~/)
        expect(s, `cut at ${k}`).not.toMatch(/^\s*\|?\s*:?-{3,}:?\s*\|/m)
        if (b.type === 'heading') expect(b.text, `cut at ${k}`).not.toMatch(/^#/)
        if (b.type === 'list') for (const i of b.items) expect(i.text, `cut at ${k}`).not.toMatch(/^([-*+]|\d+\.)(\s|$)/)
        expect(s).not.toMatch(/"action"\s*:/)
      }
      // Blocks already finished match the finished reply (they keep their rendering).
      if (raw[k - 1] === '\n' && raw[k - 2] === '\n') {
        const done = part.slice(0, -1).filter((b) => b.type !== 'code' || b.closed)
        done.forEach((b, i) => expect(b.src, `cut at ${k}`).toBe(final[i].src))
      }
    }
  })
})
