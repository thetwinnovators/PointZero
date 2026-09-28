// daemon/src/flow-academy/report/__tests__/oneLine.test.ts
//
// Fitting a topic into a field that has room for one line.
//
// The real failure this covers: a course whose topic was an entire pasted
// workshop plan — markdown tables, **bold**, <br> tags, thousands of characters
// — printed unbounded into the cover's metadata strip. That strip is positioned
// from the bottom of the page, so the overflow grew upward straight through the
// title, the running header and the footer.

import { describe, it, expect } from 'vitest'
import { oneLine } from '../oneLine.js'

// Trimmed from the topic that actually broke the cover.
const PASTED = `Help me strategize the workshop for a provider-data (PDA) quality and
audit platform that helps BCBSA and participating health plans validate provider
information, measure data accuracy, and continuously improve provider-data quality
through recurring audit cycles. Overall mapping/discovery cadence

| Phase | Session | Primary purpose | Recommended participants | Outputs |
| :--- | :--- | :--- | :--- | :--- |
| **Preparation** | **Workout 1**<br>Remote<br>1.5 hrs. | Business process and
application walkthrough | PDA product owner, business SMEs, audit SMEs | Business
workflow, user journeys, functional scope |
| **Preparation** | **Workout 2**<br>Remote<br>2 hrs. | Batch, file, data, database,
and integration deep dive | BPD SME, batch developer, DBA | End-to-end batch flow |`

describe('a topic that is a whole document', () => {
  const out = oneLine(PASTED, 150)

  it('fits the space it was given', () => {
    expect(out.length).toBeLessThanOrEqual(151)
  })

  it('still says what the course is about', () => {
    expect(out).toMatch(/provider-data/)
    expect(out).toMatch(/quality/)
  })

  // A truncated topic has to look truncated, or the first clause reads as the
  // whole thing.
  it('shows that it was shortened', () => {
    expect(out.endsWith('…')).toBe(true)
  })

  // "…validate…" and "…valid…" both end in a letter, so the shape of the string
  // cannot tell a clean break from a mid-word one. The last word has to be
  // checked against the source: a whole word from the text, not a prefix of one.
  it('breaks on a word rather than mid-word', () => {
    const lastWord = out.replace(/…$/, '').split(/[\s·]+/).pop() ?? ''
    expect(lastWord.length).toBeGreaterThan(0)
    const sourceWords = new Set(PASTED.split(/[^A-Za-z-]+/))
    expect(sourceWords.has(lastWord)).toBe(true)
  })

  it('prints no markdown or tags', () => {
    for (const noise of ['**', '<br>', '|', ':---', '##']) {
      expect(out).not.toContain(noise)
    }
  })
})

describe('the noise that pasted text carries', () => {
  it('unwraps emphasis and keeps the words', () => {
    expect(oneLine('**Preparation** and *review*')).toBe('Preparation and review')
    expect(oneLine('__Bold__ text')).toBe('Bold text')
  })

  it('unwraps code marks', () => {
    expect(oneLine('Use `npm install` first')).toBe('Use npm install first')
  })

  it('turns a tag into a space rather than deleting the break', () => {
    expect(oneLine('Remote<br>1.5 hrs.')).toBe('Remote 1.5 hrs.')
  })

  it('drops a table rule and separates the cells', () => {
    expect(oneLine('| :--- | :--- |\n| Phase | Session |')).toBe('Phase · Session')
  })

  it('keeps link text and drops the target', () => {
    expect(oneLine('See [the docs](https://example.com/x) for more'))
      .toBe('See the docs for more')
  })

  it('strips heading hashes and list bullets', () => {
    expect(oneLine('## Overview\n- first\n- second')).toBe('Overview first second')
  })

  it('collapses every kind of break into one space', () => {
    expect(oneLine('a\n\n\nb\t\tc   d')).toBe('a b c d')
  })

  it('leaves a separator stranded at neither end', () => {
    expect(oneLine('| Phase |')).toBe('Phase')
  })
})

describe('text that was already fine', () => {
  it('comes through untouched', () => {
    const plain = 'Reinsurance fundamentals for actuaries'
    expect(oneLine(plain)).toBe(plain)
  })

  it('is not shortened when it fits', () => {
    expect(oneLine('short topic', 150).endsWith('…')).toBe(false)
  })

  it('is not shortened at exactly the limit', () => {
    const exact = 'x'.repeat(40)
    expect(oneLine(exact, 40)).toBe(exact)
  })
})

describe('nothing to print', () => {
  // The caller falls back to an em dash. An empty string here has to be
  // distinguishable from a space, or the cell looks like a rendering fault.
  it('gives back an empty string, not whitespace', () => {
    expect(oneLine('')).toBe('')
    expect(oneLine('   \n  ')).toBe('')
    expect(oneLine(null)).toBe('')
    expect(oneLine(undefined)).toBe('')
    expect(oneLine(42)).toBe('')
  })

  it('gives back an empty string for markup that contained no words', () => {
    expect(oneLine('<br><br>')).toBe('')
    expect(oneLine('| :--- | :--- |')).toBe('')
  })
})

describe('one enormous unbroken token', () => {
  // Cutting on a word boundary would return almost nothing here, so it cuts
  // mid-token instead — still visibly shortened.
  it('is cut anyway rather than returned nearly empty', () => {
    const out = oneLine('a'.repeat(400), 60)
    expect(out.length).toBeLessThanOrEqual(61)
    expect(out.endsWith('…')).toBe(true)
    expect(out.length).toBeGreaterThan(50)
  })
})
