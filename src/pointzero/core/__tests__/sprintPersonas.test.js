import { describe, it, expect } from 'vitest'
import { personaFacts, canDraftPersonas, sprintPersonaMessages } from '../sprintPersonas.js'
import { homeOf } from '../outputState.js'

const sprint = {
  id: 'vf_1',
  title: 'Gym retention',
  problemStatement: 'Independent gym owners lose new members in the first 90 days.',
  followUpQuestions: '1. How do you notice a member has stopped coming?',
  interviewAnswers: [{ question: 'How do you notice a member has stopped coming?', answer: 'Only when they cancel.' }],
  intentDiscovery: 'Outcome: keep new members past 90 days.',
}

describe('sprint personas', () => {
  it('reads the problem, the answers and the discovery', () => {
    const f = personaFacts(sprint)
    expect(f).toContain('Problem: Independent gym owners')
    expect(f).toContain('Intent-driven discovery:')
  })

  it('needs a problem statement before drafting', () => {
    expect(canDraftPersonas(sprint)).toBe(true)
    expect(canDraftPersonas({ problemStatement: '' })).toBe(false)
  })

  it('asks for personas with empathy maps and lists the ones already recorded', () => {
    const [system, user] = sprintPersonaMessages(sprint, ['Owner of a small gym'])
    expect(system.content).toContain('"says"')
    expect(system.content).toContain('never name or describe a real individual')
    expect(user.content).toContain('ALREADY RECORDED')
    expect(user.content).toContain('Owner of a small gym')
  })

  it('shows personas and the empathy map in Research, with the interview', () => {
    expect(homeOf(sprint, 'empathyMap')).toBe('research')
    expect(homeOf(sprint, 'personas')).toBe('research')
  })
})
