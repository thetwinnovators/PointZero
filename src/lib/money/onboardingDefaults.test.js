import { describe, it, expect } from 'vitest'
import {
  DEFAULT_APR, MEDIAN_BILLS, DEFAULT_MATCH_FORMULA,
  annualizeIncome, monthlyIncome, project401kAt65,
} from './onboardingDefaults.js'

describe('onboardingDefaults — lookup tables', () => {
  it('has APR defaults for every debt type', () => {
    expect(DEFAULT_APR['credit-card']).toBe(22)
    expect(DEFAULT_APR['student-loan']).toBe(7)
    expect(DEFAULT_APR['medical']).toBe(0)
    expect(DEFAULT_APR['other']).toBe(15)
  })

  it('has median bill amounts for the common chips', () => {
    expect(MEDIAN_BILLS['Rent']).toBe(1500)
    expect(MEDIAN_BILLS['Phone']).toBe(90)
    expect(MEDIAN_BILLS['Gym']).toBe(45)
  })

  it('exposes the most common match formula', () => {
    expect(DEFAULT_MATCH_FORMULA).toBe('100% up to 3%')
  })
})

describe('annualizeIncome', () => {
  it('multiplies by the right frequency factor', () => {
    expect(annualizeIncome(1000, 'weekly')).toBe(52000)
    expect(annualizeIncome(1000, 'biweekly')).toBe(26000)
    expect(annualizeIncome(1000, 'semimonthly')).toBe(24000)
    expect(annualizeIncome(1000, 'monthly')).toBe(12000)
    expect(annualizeIncome(60000, 'annual')).toBe(60000)
  })

  it('falls back to biweekly (26) for unknown frequencies', () => {
    expect(annualizeIncome(1000, 'wat')).toBe(26000)
    expect(annualizeIncome(1000, undefined)).toBe(26000)
  })
})

describe('monthlyIncome', () => {
  it('divides annual by 12', () => {
    expect(monthlyIncome(120000)).toBe(10000)
    expect(monthlyIncome(0)).toBe(0)
  })
})

describe('project401kAt65', () => {
  it('grows a lump sum with no contributions by compound interest', () => {
    // 10k at 7% for 25 years ≈ 54,274
    const fv = project401kAt65(10000, 0, 0, 25, 0.07)
    expect(Math.round(fv)).toBe(54274)
  })

  it('adds future value of recurring annual contributions + match', () => {
    const fv = project401kAt65(0, 6000, 3000, 25, 0.07)
    // (6000 + 3000) * (((1.07^25) - 1) / 0.07) ≈ 569,890
    expect(Math.round(fv)).toBeGreaterThan(560000)
    expect(Math.round(fv)).toBeLessThan(580000)
  })

  it('returns 0 when nothing is invested', () => {
    expect(project401kAt65(0, 0, 0)).toBe(0)
  })
})
