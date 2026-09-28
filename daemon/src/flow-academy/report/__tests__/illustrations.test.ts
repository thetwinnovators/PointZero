// daemon/src/flow-academy/report/__tests__/illustrations.test.ts
//
// Section artwork a person supplied.
//
// Two things matter here. Matching has to be conservative — an unrelated
// picture beside a lesson is worse than none, because a reader will try to read
// meaning into it. And a file from outside this repository is untrusted input
// that ends up inside a document a browser renders, so what it may contain is
// checked rather than assumed.

import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import {
  ILLUSTRATION_DIR, availableIllustrations, illustrationFor, illustrationSvg,
  resetIllustrationCache, useIllustrationDir,
} from '../illustrations.js'
import { BOLT_VIOLET } from '../../../flow-reports/brand.js'
import { renderLessonHtml } from '../lessonPdf.js'

const PLAIN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60" width="100" '
  + 'height="60"><rect width="100" height="60" fill="#6c63ff"/></svg>'

// A folder of this suite's own. The shipped folder carries FlowAgent's
// `section-*` defaults, so writing fixtures into it would mean every assertion
// about placement was really an assertion about the defaults too.
const DIR = mkdtempSync(join(tmpdir(), 'flowagent-illos-'))

const written: string[] = []
function put(name: string, body = PLAIN): void {
  mkdirSync(DIR, { recursive: true })
  const path = join(DIR, name)
  writeFileSync(path, body)
  written.push(path)
  resetIllustrationCache()
}

beforeEach(() => {
  for (const p of written.splice(0)) { try { rmSync(p) } catch { /* gone already */ } }
  useIllustrationDir(DIR)
})

afterAll(() => {
  for (const p of written.splice(0)) { try { rmSync(p) } catch { /* gone already */ } }
  useIllustrationDir()
})

describe('an empty folder', () => {
  // The ordinary state of a fresh checkout. Nothing may fail, warn or leave a
  // gap where a picture would have been.
  it('offers nothing and draws nothing', () => {
    resetIllustrationCache()
    const pool = availableIllustrations().filter((i) => written.some((w) => w.endsWith(i.file)))
    expect(pool).toEqual([])
    expect(illustrationSvg(null)).toBe('')
  })
})

describe('matching a file to a section', () => {
  it('finds one whose whole name appears in the text', () => {
    put('data-validation.svg')
    const found = illustrationFor('Data Validation and Audit Cycles', 'How audits work')
    expect(found?.file).toBe('data-validation.svg')
  })

  // Every word has to appear, so a two-word filename is a promise about both.
  it('does not match when only part of the name appears', () => {
    put('data-validation.svg')
    expect(illustrationFor('Understanding data at rest')).toBeNull()
  })

  it('prefers the more specific filename when two match', () => {
    put('audit.svg')
    put('audit-cycle.svg')
    expect(illustrationFor('Audit cycle design')?.file).toBe('audit-cycle.svg')
  })

  it('ignores case and punctuation in the section text', () => {
    put('audit-cycle.svg')
    expect(illustrationFor('AUDIT — CYCLE, revisited')?.file).toBe('audit-cycle.svg')
  })

  // A filename straight off the download is meaningless, and matching it to
  // anything would be matching on noise.
  it('matches nothing for an undescriptive name', () => {
    put('undraw_re_5tjy.svg')
    expect(illustrationFor('Data Validation and Audit Cycles')).toBeNull()
  })

  it('returns null rather than reaching for something decorative', () => {
    put('audit-cycle.svg')
    expect(illustrationFor('Photosynthesis in coastal algae')).toBeNull()
  })

  it('returns null for empty text', () => {
    put('audit-cycle.svg')
    expect(illustrationFor('', null, undefined)).toBeNull()
  })

  it('ignores short words in a filename', () => {
    put('a-b-cd.svg')
    expect(illustrationFor('a b cd')).toBeNull()
  })
})

describe('rendering one', () => {
  it('recolours unDraw’s accent to the brand violet', () => {
    put('audit-cycle.svg')
    const html = illustrationSvg(illustrationFor('Audit cycle'), 24)
    expect(html).not.toMatch(/#6c63ff/i)
    // Asserted against the constant rather than a copy of its value, so the
    // test cannot claim the wrong colour is the brand colour.
    expect(html.toLowerCase()).toContain(BOLT_VIOLET.toLowerCase())
  })

  it('sizes by height and drops the file’s own dimensions', () => {
    put('audit-cycle.svg')
    const html = illustrationSvg(illustrationFor('Audit cycle'), 24)
    expect(html).toContain('height:24mm')
    expect(html).toContain('width:auto')
    // The viewBox is what carries the shape, so it must survive.
    expect(html).toContain('viewBox="0 0 100 60"')
    expect(html).not.toMatch(/<svg[^>]*\swidth="100"/)
  })

  it('hides it from assistive technology, because it means nothing', () => {
    put('audit-cycle.svg')
    const html = illustrationSvg(illustrationFor('Audit cycle'), 24)
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('role="presentation"')
  })

  it('leaves a file that uses no accent colour alone', () => {
    put('plain-thing.svg', '<svg viewBox="0 0 10 10"><rect fill="#123456"/></svg>')
    const html = illustrationSvg(illustrationFor('plain thing'), 24)
    expect(html).toContain('#123456')
  })

  it('draws nothing for a null match', () => {
    expect(illustrationSvg(null, 24)).toBe('')
  })
})

describe('what a supplied file may not contain', () => {
  // This markup goes into a document a browser renders. A file from outside the
  // repository is untrusted input, and these are refused outright rather than
  // stripped: a file carrying one is not the kind of file this was meant to take.
  it.each([
    ['a script', '<svg viewBox="0 0 10 10"><script>fetch("http://x")</script></svg>'],
    ['an event handler', '<svg viewBox="0 0 10 10"><rect onload="alert(1)"/></svg>'],
    ['a remote reference', '<svg viewBox="0 0 10 10"><image xlink:href="https://x/y.png"/></svg>'],
  ])('refuses %s', (_label, body) => {
    put('risky-artwork.svg', body)
    expect(illustrationSvg(illustrationFor('risky artwork'), 24)).toBe('')
  })

  it('refuses a file too large to be line art', () => {
    const huge = `<svg viewBox="0 0 10 10">${'<path d="M0 0"/>'.repeat(30000)}</svg>`
    put('huge-picture.svg', huge)
    expect(illustrationSvg(illustrationFor('huge picture'), 24)).toBe('')
  })

  it('refuses something that is not an SVG at all', () => {
    put('not-really.svg', 'just some text')
    expect(illustrationSvg(illustrationFor('not really'), 24)).toBe('')
  })

  it('survives a file that vanished between listing and reading', () => {
    put('ghost-image.svg')
    const found = illustrationFor('ghost image')
    expect(found).toBeTruthy()
    rmSync(join(DIR, 'ghost-image.svg'))
    expect(illustrationSvg(found, 24)).toBe('')
  })
})

describe('where it looks', () => {
  it('resolves to the daemon’s own assets folder', () => {
    expect(ILLUSTRATION_DIR.replace(/\\/g, '/')).toMatch(/daemon\/assets\/illustrations$/)
  })

  it('does not require the folder to exist', () => {
    useIllustrationDir(join(DIR, 'nope'))
    expect(() => availableIllustrations()).not.toThrow()
    expect(availableIllustrations()).toEqual([])
    useIllustrationDir(DIR)
  })

  // The shipped defaults are what a fresh checkout draws with.
  it('ships a default for every section', () => {
    useIllustrationDir()
    const files = availableIllustrations().map((i) => i.file)
    for (const slug of ['teaches', 'lesson', 'ideas', 'examples', 'practice', 'recap', 'answers'])
      expect(files).toContain(`section-${slug}.svg`)
    useIllustrationDir(DIR)
  })
})

describe('where an illustration lands in a document', () => {
  const lesson = {
    id: 'l1', title: 'Data Validation and Audit Cycles', order: 0,
    objectives: ['Run a recurring audit cycle'],
    explanation: 'An audit cycle is a repeating pass.\n\nEach pass compares fields.',
    examples: [{ description: 'A plan submits a roster.' }],
    recap: 'Audits repeat.',
    glossary: { 'audit cycle': 'A repeating pass over the roster.' },
    quiz: { passingScore: 70, questions: [] },
  }
  const course = {
    id: 'c1', title: 'PDA Quality Audit Platform Strategy Workshop',
    topic: 'provider-data quality', summary: 'Designing the platform.',
    keyVocabulary: ['audit cycle'],
    lessons: [lesson, { id: 'l2', title: 'Infrastructure', order: 1, summary: 'x' }],
  }
  const render = () => renderLessonHtml({ course, lesson } as never, '2026-09-27')

  /** Which section heading each illustration sits under. */
  const placements = (html: string): string[] =>
    html.split('<section>').slice(1)
      .filter((sec) => sec.includes('class="illo"'))
      .map((sec) => (/<h2[^>]*>([^<]+)<\/h2>|sec-t">([^<]+)</.exec(sec) ?? [])
        .slice(1).find(Boolean) ?? sec.slice(0, 200))

  it('puts a section-named file in that section', () => {
    put('ideas-connect.svg')
    const html = render()
    expect(html).toContain('class="illo"')
    // It must not be sitting in the first section just because that came first.
    const where = placements(html)
    expect(where).toHaveLength(1)
    expect(where[0]).toMatch(/ideas connect/i)
  })

  it('puts a subject-named file at the top', () => {
    put('data-validation.svg')
    const where = placements(render())
    expect(where).toHaveLength(1)
    expect(where[0]).not.toMatch(/ideas connect/i)
  })

  // The case that motivated the ranking: without it the subject-named file took
  // the opening section and the section-named one never appeared at all.
  it('uses both when both are aimed differently', () => {
    put('data-validation.svg')
    put('ideas-connect.svg')
    const where = placements(render())
    expect(where).toHaveLength(2)
    expect(where.some((w) => /ideas connect/i.test(w))).toBe(true)
  })

  it('never uses the same file twice in one document', () => {
    put('lesson-audit.svg')
    const html = render()
    expect((html.match(/class="illo"/g) ?? []).length).toBeLessThanOrEqual(1)
  })

  it('draws none at all when the folder has nothing that matches', () => {
    put('photosynthesis-algae.svg')
    expect(render()).not.toContain('class="illo"')
  })

  // Every section may carry artwork. Whether seven pictures read as landmarks
  // or as wallpaper is a judgement about a particular set of pictures, so it
  // belongs to whoever chose them — expressed by how many files they put in.
  it('puts one on every section when a file is aimed at each', () => {
    for (const slug of ['teaches', 'lesson', 'ideas', 'examples', 'practice', 'recap'])
      put(`section-${slug}.svg`)
    const html = render()
    expect((html.match(/class="illo"/g) ?? []).length).toBeGreaterThanOrEqual(5)
  })

  it('aims by slug, which survives the heading being reworded', () => {
    put('section-ideas.svg')
    const where = placements(render())
    expect(where).toHaveLength(1)
    expect(where[0]).toMatch(/ideas connect/i)
  })

  // The slug is exact, so it must beat a keyword file that also matches. The
  // filename never reaches the output — the markup is inlined — so the two
  // files carry different contents to tell which one was used.
  it('prefers the slug-named file over a keyword match', () => {
    const marked = (id: string) =>
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">`
      + `<rect id="${id}" width="10" height="10" fill="#6c63ff"/></svg>`
    put('section-ideas.svg', marked('by-slug'))
    put('ideas-connect.svg', marked('by-keyword'))
    const html = render()
    expect(html).toContain('by-slug')
    expect(html).not.toContain('by-keyword')
  })
})
