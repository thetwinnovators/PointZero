const NY_TZ = 'America/New_York'

function nyParts(date: Date) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: NY_TZ,
    weekday: 'short',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hour12: false,
  }).formatToParts(date)
}

function get(parts: Intl.DateTimeFormatPart[], type: string) {
  return Number(parts.find((p) => p.type === type)?.value ?? 0)
}

// ── NYSE holiday computation ──────────────────────────────────────────────────
// All 10 NYSE market holidays, derived algorithmically — no hardcoded date lists.

function easterUTC(year: number): Date {
  // Anonymous Gregorian algorithm
  const a = year % 19, b = Math.floor(year / 100), c = year % 100
  const d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const mo = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * mo + 114) / 31) - 1
  const day   = ((h + l - 7 * mo + 114) % 31) + 1
  return new Date(Date.UTC(year, month, day))
}

// n > 0 = nth from start (1-based); n = -1 = last occurrence
function nthWeekday(year: number, month: number, dow: number, n: number): Date {
  if (n > 0) {
    const first = new Date(Date.UTC(year, month, 1))
    const diff  = (dow - first.getUTCDay() + 7) % 7
    return new Date(Date.UTC(year, month, 1 + diff + (n - 1) * 7))
  }
  const last = new Date(Date.UTC(year, month + 1, 0))
  const diff  = (last.getUTCDay() - dow + 7) % 7
  return new Date(Date.UTC(year, month, last.getUTCDate() - diff))
}

// Saturday → prior Friday; Sunday → next Monday
function observed(d: Date): Date {
  const dow = d.getUTCDay()
  const [y, mo, day] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]
  if (dow === 6) return new Date(Date.UTC(y, mo, day - 1))
  if (dow === 0) return new Date(Date.UTC(y, mo, day + 1))
  return d
}

function toYMD(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

function holidaySet(year: number): Set<string> {
  const easter  = easterUTC(year)
  const goodFri = new Date(Date.UTC(year, easter.getUTCMonth(), easter.getUTCDate() - 2))
  return new Set([
    toYMD(observed(new Date(Date.UTC(year,  0,  1)))),    // New Year's Day
    toYMD(nthWeekday(year, 0, 1, 3)),                      // MLK Day      (3rd Mon Jan)
    toYMD(nthWeekday(year, 1, 1, 3)),                      // Presidents'  (3rd Mon Feb)
    toYMD(goodFri),                                          // Good Friday
    toYMD(nthWeekday(year, 4, 1, -1)),                     // Memorial Day (last Mon May)
    toYMD(observed(new Date(Date.UTC(year,  5, 19)))),     // Juneteenth   Jun 19
    toYMD(observed(new Date(Date.UTC(year,  6,  4)))),     // Independence Day Jul 4
    toYMD(nthWeekday(year, 8, 1, 1)),                      // Labor Day    (1st Mon Sep)
    toYMD(nthWeekday(year, 10, 4, 4)),                     // Thanksgiving (4th Thu Nov)
    toYMD(observed(new Date(Date.UTC(year, 11, 25)))),     // Christmas    Dec 25
  ])
}

// Union current + next year so a Dec 31 observed New Year's is always caught
function getHolidays(year: number): Set<string> {
  return new Set([...holidaySet(year), ...holidaySet(year + 1)])
}

export function isMarketOpen(now = new Date()): boolean {
  const parts = nyParts(now)
  const day = parts.find((p) => p.type === 'weekday')?.value ?? ''
  if (day === 'Sat' || day === 'Sun') return false
  const totalMin = get(parts, 'hour') * 60 + get(parts, 'minute')
  if (totalMin < 9 * 60 + 30 || totalMin >= 16 * 60) return false
  const nyDate = new Intl.DateTimeFormat('en-CA', { timeZone: NY_TZ }).format(now)
  return !getHolidays(parseInt(nyDate.slice(0, 4), 10)).has(nyDate)
}

/** Opening range window: 9:30–10:00 ET (30 minutes per v3 spec). */
export function isOrbWindow(now = new Date()): boolean {
  const parts = nyParts(now)
  const totalMin = get(parts, 'hour') * 60 + get(parts, 'minute')
  return totalMin >= 9 * 60 + 30 && totalMin < 10 * 60
}

/** Returns true once the first 15 minutes after open have passed (≥ 9:45 ET). */
export function isPostOpen(now = new Date()): boolean {
  const parts = nyParts(now)
  const totalMin = get(parts, 'hour') * 60 + get(parts, 'minute')
  return totalMin >= 9 * 60 + 45
}

/** Returns true when we are within 15 minutes of the 4:00 pm close (≥ 15:45 ET). */
export function isEodFlattenWindow(now = new Date()): boolean {
  const parts = nyParts(now)
  const totalMin = get(parts, 'hour') * 60 + get(parts, 'minute')
  return totalMin >= 15 * 60 + 45
}

export function getTradeDateNY(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: NY_TZ }).format(now)
}

export function getNextResetMs(now = new Date()): number {
  const parts    = nyParts(now)
  const day      = parts.find((p) => p.type === 'weekday')?.value ?? ''
  const h = get(parts, 'hour'), m = get(parts, 'minute'), s = get(parts, 'second')
  const totalMin = h * 60 + m
  const openMin  = 9 * 60 + 30

  const nyDate  = new Intl.DateTimeFormat('en-CA', { timeZone: NY_TZ }).format(now)
  const [nyYear, nyMonth, nyDay] = nyDate.split('-').map(Number) as [number, number, number]
  const todayHolidays = getHolidays(nyYear)
  const isWeekday = day !== 'Sat' && day !== 'Sun'

  // If today is a trading day and open time hasn't arrived yet, reset fires today
  if (isWeekday && !todayHolidays.has(nyDate) && totalMin < openMin) {
    return (openMin - totalMin) * 60 * 1000 - s * 1000
  }

  // Otherwise find the next trading day (skip weekends + holidays)
  for (let ahead = 1; ahead <= 14; ahead++) {
    // Use noon UTC as the reference point to avoid DST-boundary date shifts
    const candidate = new Date(Date.UTC(nyYear, nyMonth - 1, nyDay + ahead, 12))
    const candStr   = new Intl.DateTimeFormat('en-CA', { timeZone: NY_TZ }).format(candidate)
    const candParts = nyParts(candidate)
    const candDay   = candParts.find((p) => p.type === 'weekday')?.value ?? ''
    const candYear  = parseInt(candStr.slice(0, 4), 10)
    if (candDay !== 'Sat' && candDay !== 'Sun' && !getHolidays(candYear).has(candStr)) {
      return (ahead * 24 * 60 - totalMin + openMin) * 60 * 1000 - s * 1000
    }
  }
  return 24 * 60 * 60 * 1000  // fallback: retry in 24 h
}

export function getNextSweepMs(now = new Date()): number {
  const parts = nyParts(now)
  const h = get(parts, 'hour')
  const m = get(parts, 'minute')
  const s = get(parts, 'second')
  const totalMin = h * 60 + m
  const sweepMin = 15 * 60 + 55

  if (totalMin < sweepMin) {
    return (sweepMin - totalMin) * 60 * 1000 - s * 1000
  }
  return getNextResetMs(now) + (sweepMin - 9 * 60 - 30) * 60 * 1000
}

/** True when the NY calendar date is a regular trading day (weekday, not a
 *  holiday). Used to suppress jobs that would otherwise fire on weekends
 *  because the simple before-time check doesn't know the calendar. */
export function isTradingDayNY(now = new Date()): boolean {
  const parts = nyParts(now)
  const day = parts.find((p) => p.type === 'weekday')?.value ?? ''
  if (day === 'Sat' || day === 'Sun') return false
  const nyDate = new Intl.DateTimeFormat('en-CA', { timeZone: NY_TZ }).format(now)
  return !getHolidays(parseInt(nyDate.slice(0, 4), 10)).has(nyDate)
}

/** 4:05 pm ET — after the close and the 15:55 flatten, so the daily recap
 *  notification covers the entire session. */
export function getNextRecapMs(now = new Date()): number {
  const parts = nyParts(now)
  const h = get(parts, 'hour')
  const m = get(parts, 'minute')
  const s = get(parts, 'second')
  const totalMin = h * 60 + m
  const recapMin = 16 * 60 + 5

  if (totalMin < recapMin) {
    return (recapMin - totalMin) * 60 * 1000 - s * 1000
  }
  return getNextResetMs(now) + (recapMin - 9 * 60 - 30) * 60 * 1000
}
