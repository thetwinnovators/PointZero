// src/pointzero/core/greeting.js — the home page's greeting (user, 2026-12-06),
// made more human (user, 2026-12-08): one line picked at random from those that
// fit the moment. A holiday wins; then coming back soon, coming back after a
// long time or the first visit; then the odd hours (the middle of the night,
// early morning, Friday night, late evening); otherwise the time of day, the
// season, Monday morning, Friday afternoon or the weekend.
//
// {n} is ", <first name>", or nothing when there is no name. Northern
// hemisphere seasons. No dates leave this computer: the last visit is kept in
// this browser only (recordVisit).

const MIN = 60 * 1000
const DAY = 24 * 60 * MIN

const season = (m) => (m >= 2 && m <= 4 ? 'spring' : m >= 5 && m <= 7 ? 'summer' : m >= 8 && m <= 10 ? 'autumn' : 'winter')

// Each line: its tier, and when it fits. `c` is the moment: hour, weekday
// (0 Sunday), month (0 January), date, season, and the visit.
export const GREETINGS = [
  // Holidays
  { tier: 'holiday', text: 'Happy New Year{n}!', when: (c) => c.month === 0 && c.date === 1 },
  { tier: 'holiday', text: 'Last day of the year{n}. One more idea for the road?', when: (c) => c.month === 11 && c.date === 31 },
  { tier: 'holiday', text: "Happy Valentine's Day{n}. Here's to problems worth falling for.", when: (c) => c.month === 1 && c.date === 14 },
  { tier: 'holiday', text: 'Happy Halloween{n}. Anything scary in the backlog?', when: (c) => c.month === 9 && c.date === 31 },
  { tier: 'holiday', text: "Christmas Eve and you're here{n}? Santa would approve.", when: (c) => c.month === 11 && c.date === 24 },
  { tier: 'holiday', text: "Merry Christmas{n}! Don't stay too long.", when: (c) => c.month === 11 && c.date === 25 },
  { tier: 'holiday', text: 'Happy Boxing Day{n}. Leftovers and big ideas.', when: (c) => c.month === 11 && c.date === 26 },
  { tier: 'holiday', text: 'That quiet week between the holidays{n}. Good time to think.', when: (c) => c.month === 11 && c.date >= 27 && c.date <= 30 },
  // The visit
  { tier: 'visit', text: "You're back so soon? You can do this all day!", when: (c) => c.back },
  { tier: 'visit', text: "Back already? Let's GO!", when: (c) => c.back },
  { tier: 'visit', text: "Couldn't stay away{n}?", when: (c) => c.back },
  { tier: 'visit', text: "Welcome back{n}. It's been a while.", when: (c) => c.away },
  { tier: 'visit', text: "Look who's back{n}. Good to see you.", when: (c) => c.away },
  { tier: 'visit', text: 'Nice to meet you{n}.', when: (c) => c.first },
  // The odd hours
  { tier: 'hours', text: "You're up late{n}.", when: (c) => c.hour < 4 },
  { tier: 'hours', text: "Can't sleep either{n}?", when: (c) => c.hour < 4 },
  { tier: 'hours', text: 'The quiet hours are the best for thinking{n}.', when: (c) => c.hour < 4 },
  { tier: 'hours', text: 'A true innovator never sleeps.', when: (c) => c.hour < 4 || c.hour >= 22 },
  { tier: 'hours', text: "I see someone's an early bird.", when: (c) => c.hour >= 4 && c.hour < 7 },
  { tier: 'hours', text: 'Up before the sun{n}?', when: (c) => c.hour >= 4 && c.hour < 7 },
  { tier: 'hours', text: "Early start{n}. The world's still quiet.", when: (c) => c.hour >= 4 && c.hour < 7 },
  { tier: 'hours', text: 'Working on a Friday night{n}?', when: (c) => c.weekday === 5 && c.hour >= 19 },
  { tier: 'hours', text: "Friday night and you're here{n}. That's dedication.", when: (c) => c.weekday === 5 && c.hour >= 19 },
  { tier: 'hours', text: 'Burning the midnight oil{n}?', when: (c) => c.weekday !== 5 && c.hour >= 22 },
  // Every day: the time of day, the day of the week and the season
  { tier: 'day', text: 'Good morning{n}.', when: (c) => c.hour >= 7 && c.hour < 12 },
  { tier: 'day', text: 'Morning{n}. Coffee first, then problems.', when: (c) => c.hour >= 7 && c.hour < 12 },
  { tier: 'day', text: 'Morning{n}. Fresh day, fresh problem.', when: (c) => c.hour >= 7 && c.hour < 12 },
  { tier: 'day', text: "Monday again{n}. Let's make it count.", when: (c) => c.weekday === 1 && c.hour >= 7 && c.hour < 12 },
  { tier: 'day', text: 'Good afternoon{n}.', when: (c) => c.hour >= 12 && c.hour < 17 },
  { tier: 'day', text: 'Hope lunch was good{n}.', when: (c) => c.hour >= 12 && c.hour < 14 },
  { tier: 'day', text: "Afternoon{n}. How's the day treating you?", when: (c) => c.hour >= 12 && c.hour < 17 },
  { tier: 'day', text: 'Nearly the weekend{n}. One more push?', when: (c) => c.weekday === 5 && c.hour >= 14 && c.hour < 19 },
  { tier: 'day', text: 'Good evening{n}.', when: (c) => c.hour >= 17 && c.hour < 22 },
  { tier: 'day', text: 'Evening{n}. Winding down or just getting started?', when: (c) => c.hour >= 17 && c.hour < 22 },
  { tier: 'day', text: 'A Saturday project{n}? Love that.', when: (c) => c.weekday === 6 && c.hour >= 7 && c.hour < 22 },
  { tier: 'day', text: 'Sunday thinking{n}? The best kind.', when: (c) => c.weekday === 0 && c.hour >= 7 && c.hour < 22 },
  { tier: 'day', text: 'When life sends you lemons... innovate.', when: (c) => c.hour >= 7 && c.hour < 22 },
  { tier: 'day', text: "Spring's here{n}. A good season for new ideas.", when: (c) => c.season === 'spring' && c.hour >= 7 && c.hour < 22 },
  { tier: 'day', text: "Hope you're getting some sun{n}.", when: (c) => c.season === 'summer' && c.hour >= 7 && c.hour < 22 },
  { tier: 'day', text: 'Autumn already{n}. Where did the year go?', when: (c) => c.season === 'autumn' && c.hour >= 7 && c.hour < 22 },
  { tier: 'day', text: "Grab something warm{n}. Let's think.", when: (c) => c.season === 'winter' && c.hour >= 7 && c.hour < 22 },
]

const TIERS = ['holiday', 'visit', 'hours', 'day']

/**
 * The greeting for now. `visit` is what recordVisit returned: when the last
 * visit was (ms, or null on the first) and how many visits came before today.
 * `random` picks among the lines that fit (Math.random; tests pass their own).
 * `avoid` is the line shown last time (as written here, with {n}): it is not
 * shown twice in a row, and after a "you're back" line the next visit gets an
 * ordinary one, so coming and going does not wear thin (user, 2026-12-08).
 * Returns { text, line }.
 */
export function pickGreeting(name, now = new Date(), { visit = null, random = Math.random, avoid = null } = {}) {
  const first = String(name ?? '').trim().split(/\s+/)[0]
  const since = visit?.last != null ? now.getTime() - visit.last : null
  const c = {
    hour: now.getHours(), weekday: now.getDay(), month: now.getMonth(), date: now.getDate(), season: season(now.getMonth()),
    first: !!visit && visit.last == null,
    back: since != null && since >= 0 && since < 60 * MIN,
    away: since != null && since > 21 * DAY,
  }
  const lastTier = GREETINGS.find((g) => g.text === avoid)?.tier
  for (const tier of TIERS) {
    if (tier === 'visit' && lastTier === 'visit') continue
    const fits = GREETINGS.filter((g) => g.tier === tier && g.text !== avoid && g.when(c))
    if (!fits.length) continue
    const g = fits[Math.min(fits.length - 1, Math.floor(random() * fits.length))]
    return { text: g.text.replace('{n}', first ? `, ${first}` : ''), line: g.text }
  }
  return { text: first ? `Hello, ${first}.` : 'Hello.', line: null }
}

/** The greeting for now, as text. */
export const greetingFor = (name, now = new Date(), opts = {}) => pickGreeting(name, now, opts).text

const SHOWN = 'pz.home.greeting.last'
/** The line shown last time, kept in this browser so the next visit can avoid it. */
export function lastShown(store = globalThis.localStorage) {
  try { return store?.getItem(SHOWN) ?? null } catch { return null }
}
export function rememberShown(line, store = globalThis.localStorage) {
  try { if (line) store?.setItem(SHOWN, line) } catch { /* private mode: no memory */ }
}

const KEY = 'pz.home.visit'

/**
 * Notes this visit to Home in this browser and returns the one before it:
 * { last, today }. A second call within ten seconds (a re-render, or React
 * mounting twice in development) is the same visit.
 */
export function recordVisit(store = globalThis.localStorage, now = new Date()) {
  let saved
  try { saved = JSON.parse(store?.getItem(KEY) || '{}') || {} } catch { saved = {} }
  const t = now.getTime()
  if (saved.at && saved.seen && t - saved.at >= 0 && t - saved.at < 10 * 1000) return saved.seen
  const day = now.toDateString()
  const seen = { last: saved.at ?? null, today: saved.day === day ? saved.today ?? 0 : 0 }
  try { store?.setItem(KEY, JSON.stringify({ at: t, day, today: seen.today + 1, seen })) } catch { /* private mode: no memory, still a greeting */ }
  return seen
}
