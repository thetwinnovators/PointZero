// Reading the instance's own error log, without asking it to search.
//
// The shapes below are copied from a live `/stats/errors?format=json` on this
// machine, on a day when the general lane returned nothing and the videos lane
// returned a hundred and eight results.

import { describe, it, expect } from 'vitest'
import { classifyEngine, classifyAll, summarise, suspendedSeconds } from '../searxngHealth.js'

const captcha = {
  exception_classname: 'searx.exceptions.SearxEngineCaptchaException',
  log_parameters: ['CAPTCHA (us-en) (suspended_time=0)'],
  percentage: 100,
}
const tooMany = {
  exception_classname: 'searx.exceptions.SearxEngineTooManyRequestsException',
  log_parameters: ['Too many request (suspended_time=180)'],
  percentage: 100,
}
const staleTimeout = {
  exception_classname: 'httpx.ReadTimeout',
  log_parameters: [null, null, 'www.google.com'],
  percentage: 0,
}

describe('an engine that is fine', () => {
  it('reads as answering when it has no errors at all', () => {
    expect(classifyEngine([]).state).toBe('ok')
  })

  // The case that would make the panel cry wolf. Google's entry is a timeout at
  // 0% — it happened once and has not since. An engine with a line in the log
  // is not an engine with a problem.
  it('reads as answering when its only error is at 0%', () => {
    expect(classifyEngine([staleTimeout]).state).toBe('ok')
  })
})

describe('an engine that is not', () => {
  it('names a CAPTCHA', () => {
    const r = classifyEngine([captcha])
    expect(r.state).toBe('captcha')
    expect(r.detail).toMatch(/Waiting is the only thing/)
  })

  it('names a rate limit and how long it is benched for', () => {
    const r = classifyEngine([tooMany])
    expect(r.state).toBe('rate_limited')
    expect(r.suspendedSeconds).toBe(180)
  })

  // Reporting the timeout would send somebody to check their network for a
  // problem that is a challenge page.
  it('reports the worst sign, not the first', () => {
    expect(classifyEngine([staleTimeout, captcha]).state).toBe('captcha')
    expect(classifyEngine([{ ...staleTimeout, percentage: 40 }, captcha]).state).toBe('captcha')
  })
})

describe('how long it is suspended for', () => {
  // `suspended_time=0` means "use the instance default", not "not suspended".
  // Reporting 0 would tell somebody it had already cleared.
  it('treats zero as unknown rather than as clear', () => {
    expect(suspendedSeconds(captcha)).toBeNull()
  })

  it('is null when the message carries no number', () => {
    expect(suspendedSeconds({ log_parameters: ['something else'] })).toBeNull()
    expect(suspendedSeconds({})).toBeNull()
    expect(suspendedSeconds(null)).toBeNull()
  })
})

describe('the whole instance', () => {
  const stats = {
    google: [staleTimeout],
    brave: [tooMany],
    duckduckgo: [captcha, staleTimeout],
    wikipedia: [],
  }

  it('puts the worst first, so the answer is not buried', () => {
    expect(classifyAll(stats).map((r) => r.engine))
      .toEqual(['duckduckgo', 'brave', 'google', 'wikipedia'])
  })

  it('survives junk instead of a report', () => {
    expect(classifyAll(null)).toEqual([])
    expect(classifyAll('nonsense')).toEqual([])
  })
})

describe('whether restarting the container would help', () => {
  // This is the point of the file. A restart clears the instance's own
  // suspensions and does nothing about a CAPTCHA except earn the suspension
  // back sooner — so offering it during a CAPTCHA would be offering somebody a
  // way to make it worse.
  it('is yes when engines are only suspended', () => {
    const s = summarise(classifyAll({ brave: [tooMany], wikipedia: [] }))
    expect(s.restartWouldHelp).toBe(true)
    expect(s.clearsInSeconds).toBe(180)
  })

  it('is no when anything is being challenged', () => {
    const s = summarise(classifyAll({ brave: [tooMany], duckduckgo: [captcha] }))
    expect(s.restartWouldHelp).toBe(false)
  })

  it('is no when nothing is wrong', () => {
    expect(summarise(classifyAll({ wikipedia: [], google: [staleTimeout] })).restartWouldHelp)
      .toBe(false)
  })

  it('counts what is answering and what is not', () => {
    const s = summarise(classifyAll({
      brave: [tooMany], duckduckgo: [captcha], google: [staleTimeout], wikipedia: [],
    }))
    expect(s).toMatchObject({ total: 4, answering: 2, down: 2, suspendedCount: 1, challengedCount: 1 })
  })
})
