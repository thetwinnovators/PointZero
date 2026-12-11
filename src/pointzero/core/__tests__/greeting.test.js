// The home page's greeting, made more human (user, 2026-12-08).
import { describe, it, expect } from 'vitest'
import { GREETINGS, greetingFor, pickGreeting, recordVisit, lastShown, rememberShown } from '../greeting.js'

const at = (y, m, d, h, min = 0) => new Date(y, m - 1, d, h, min)
const all = (name, now, opts = {}) => {
  const seen = new Set()
  for (let i = 0; i < 40; i++) seen.add(greetingFor(name, now, { ...opts, random: () => i / 40 }))
  return [...seen]
}
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) } }
const earlier = (now, minutes) => ({ last: now.getTime() - minutes * 60 * 1000, today: 0 })

describe('the greeting', () => {
  it('has 30 to 45 lines, all different, in plain words: no em dash, no emoji', () => {
    expect(GREETINGS.length).toBeGreaterThanOrEqual(30)
    expect(GREETINGS.length).toBeLessThanOrEqual(45)          // 40, plus the user's own lines (2026-12-08)
    expect(new Set(GREETINGS.map((g) => g.text)).size).toBe(GREETINGS.length)
    for (const g of GREETINGS) {
      expect(g.text).not.toMatch(/—/)
      expect(g.text).not.toMatch(/\p{Extended_Pictographic}/u)
    }
  })

  it('fits the hour: Friday night, the middle of the night, early morning', () => {
    const friday = at(2026, 12, 11, 21)            // a Friday, 9pm
    expect(all('Chech Aqua', friday)).toEqual(['Working on a Friday night, Chech?', "Friday night and you're here, Chech. That's dedication."])
    expect(all('Chech', at(2026, 12, 9, 0, 30))).toEqual(expect.arrayContaining(["You're up late, Chech.", 'A true innovator never sleeps.']))
    expect(all('Chech', at(2026, 12, 8, 23))).toContain('A true innovator never sleeps.')
    expect(all('Chech', at(2026, 12, 9, 5, 45))).toContain("I see someone's an early bird.")
  })

  it('mixes the time of day with the season and the day of the week', () => {
    const lines = all('Chech', at(2026, 12, 7, 9))  // a Monday morning in winter
    expect(lines).toEqual(expect.arrayContaining(['Good morning, Chech.', "Monday again, Chech. Let's make it count.", "Grab something warm, Chech. Let's think."]))
    expect(lines).toContain('When life sends you lemons... innovate.')
    expect(lines.some((l) => /evening|afternoon/i.test(l))).toBe(false)
  })

  it('a holiday wins, even at an odd hour', () => {
    expect(all('Chech', at(2026, 12, 25, 1))).toEqual(["Merry Christmas, Chech! Don't stay too long."])
  })

  it('knows a quick return, a long absence and a first visit', () => {
    const now = at(2026, 12, 8, 15)
    expect(all('Chech', now, { visit: earlier(now, 10) })).toEqual(expect.arrayContaining(["You're back so soon? You can do this all day!", "Back already? Let's GO!"]))
    expect(GREETINGS.some((g) => /Visit number/.test(g.text))).toBe(false)     // no visit count: it went stale (user, 2026-12-08)
    expect(all('Chech', now, { visit: earlier(now, 60 * 24 * 30) })).toContain("Welcome back, Chech. It's been a while.")
    expect(all('Chech', now, { visit: { last: null, today: 0 } })).toEqual(['Nice to meet you, Chech.'])
  })

  it('reads well with no name', () => {
    for (const g of GREETINGS) {
      const text = g.text.replace('{n}', '').replace('{count}', '3')
      expect(text).not.toMatch(/ ,|,\s*[.?!]|\s[.?!]/)
    }
    expect(all('', at(2026, 12, 8, 19))).toContain('Good evening.')
  })
})

describe('staying fresh', () => {
  it('never shows the same line twice in a row', () => {
    const now = at(2026, 12, 8, 9)
    for (const g of GREETINGS.filter((x) => x.tier === 'day' && x.when({ hour: 9, weekday: 2, season: 'winter' }))) {
      for (let i = 0; i < 10; i++) expect(pickGreeting('Chech', now, { avoid: g.text, random: () => i / 10 }).line).not.toBe(g.text)
    }
  })

  it('after a "you\'re back" line, the next quick return gets an ordinary one', () => {
    const now = at(2026, 12, 8, 15)
    const back = pickGreeting('Chech', now, { visit: earlier(now, 5), random: () => 0 })
    expect(GREETINGS.find((g) => g.text === back.line).tier).toBe('visit')
    const next = pickGreeting('Chech', now, { visit: earlier(now, 5), avoid: back.line, random: () => 0 })
    expect(GREETINGS.find((g) => g.text === next.line).tier).toBe('day')
  })

  it('remembers the last line in this browser', () => {
    const store = memory()
    expect(lastShown(store)).toBeNull()
    rememberShown('Good morning{n}.', store)
    expect(lastShown(store)).toBe('Good morning{n}.')
  })
})

describe('the visit, kept in this browser', () => {
  it('returns the visit before this one and counts today', () => {
    const store = memory()
    const first = at(2026, 12, 8, 9)
    expect(recordVisit(store, first)).toEqual({ last: null, today: 0 })
    expect(recordVisit(store, at(2026, 12, 8, 9, 20))).toEqual({ last: first.getTime(), today: 1 })
    expect(recordVisit(store, at(2026, 12, 9, 9)).today).toBe(0)                 // a new day
  })

  it('a second call moments later is the same visit (a double mount)', () => {
    const store = memory()
    const now = at(2026, 12, 8, 9)
    const a = recordVisit(store, now)
    const b = recordVisit(store, new Date(now.getTime() + 300))
    expect(b).toEqual(a)
  })
})
