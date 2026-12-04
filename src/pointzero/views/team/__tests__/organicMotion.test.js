// Organic cursor motion (user, 2026-12-04): human-like paths, timing and corrections.
import { describe, it, expect } from 'vitest'
import { minJerk, organicDuration, organicPath, strokes, driftTarget } from '../organicMotion.js'

const seeded = (seed = 7) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

describe('organic motion', () => {
  it('eases like a reaching arm: still at both ends, fastest in the middle', () => {
    expect(minJerk(0)).toBe(0)
    expect(minJerk(1)).toBe(1)
    expect(minJerk(0.5)).toBeCloseTo(0.5)
    expect(minJerk(0.55) - minJerk(0.45)).toBeGreaterThan(minJerk(0.1) - minJerk(0))
  })

  it('starts and lands exactly, and bows off the straight line on the way', () => {
    const from = { x: 0, y: 0 }
    const to = { x: 600, y: 0 }
    const path = organicPath(from, to, seeded())
    expect(path(0)).toEqual(from)
    expect(path(1)).toEqual(to)
    const mid = path(0.5)
    expect(Math.abs(mid.y)).toBeGreaterThan(1)
    expect(mid.x).toBeGreaterThan(100)
    expect(mid.x).toBeLessThan(500)
  })

  it('takes longer for longer moves, and varies', () => {
    const r = seeded(3)
    expect(organicDuration(800, () => 0.5)).toBeGreaterThan(organicDuration(40, () => 0.5))
    expect(new Set([organicDuration(300, r), organicDuration(300, r), organicDuration(300, r)]).size).toBeGreaterThan(1)
  })

  it('always ends on the target; long moves can overshoot and correct slowly', () => {
    const to = { x: 500, y: 300 }
    for (let i = 1; i < 40; i++) {
      const list = strokes({ x: 0, y: 0 }, to, seeded(i))
      expect(list.at(-1).to).toEqual(to)
    }
    const over = strokes({ x: 0, y: 0 }, to, () => 0.1)
    expect(over.length).toBeGreaterThanOrEqual(2)
    expect(over.at(-1).scale).toBeGreaterThan(1)
    expect(strokes({ x: 0, y: 0 }, { x: 20, y: 0 }, () => 0.1)).toHaveLength(1)
  })

  it('drifts a little when idle, and slides right when reading', () => {
    const d = driftTarget({ x: 100, y: 100 }, () => 1)
    expect(Math.abs(d.x - 100)).toBeLessThanOrEqual(9)
    expect(driftTarget({ x: 100, y: 100 }, () => 0.5, true).x).toBeGreaterThan(130)
  })
})
