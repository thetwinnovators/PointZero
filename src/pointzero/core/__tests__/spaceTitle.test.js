// Concept names the model ran together get their spaces back (user, 2026-12-09).
import { describe, it, expect } from 'vitest'
import { spaceTitle, extractStage3 } from '../stages/stage3Solutions.js'

describe('spaceTitle', () => {
  it('splits a run-together name into words', () => {
    expect(spaceTitle('IntegratedHealthDashboard')).toBe('Integrated Health Dashboard')
    expect(spaceTitle('AIRepairPlanner')).toBe('AI Repair Planner')
    expect(spaceTitle('BookingHub2')).toBe('Booking Hub 2')
    expect(spaceTitle('AutomatedSyncAndNotifications')).toBe('Automated Sync and Notifications')
    expect(spaceTitle('PathToRepairOfBikes')).toBe('Path to Repair of Bikes')
  })

  it('leaves names that are already spaced, lower-case led or short parts alone', () => {
    expect(spaceTitle('Automated Document Management System')).toBe('Automated Document Management System')
    expect(spaceTitle('iPhone')).toBe('iPhone')
    expect(spaceTitle('eTMF')).toBe('eTMF')
    expect(spaceTitle('McDonald')).toBe('McDonald')
    expect(spaceTitle('Dashboard')).toBe('Dashboard')
    expect(spaceTitle(undefined)).toBe(undefined)
  })

  it('spaces titles when stage 3 is parsed', () => {
    const raw = JSON.stringify([{ id: 'sc_1', title: 'QuickFixBooking', pitch: 'Book a repair slot.', addressesPainIds: ['pp_1'] }])
    const out = extractStage3(raw)
    expect(out.status).toBe('success')
    expect(out.data[0].title).toBe('Quick Fix Booking')
  })
})
