// "What do you want to walk away with?" (question 3, user 2026-12-09): only the
// presets that fit the situation, the recommended one first and pre-selected
// as Agent .0's choice, each saying what it makes.

import { describe, it, expect } from 'vitest'
import { outputChoices, recommendedPreset, withOutputsDefault, recommend, presetMakes } from '../questionnaire.js'
import { presetOf } from '../outputs.js'

const you = (value) => ({ value, by: 'you' })
const values = (answers) => outputChoices(answers).map((o) => o.value)

describe('question 3 options', () => {
  it('lists the presets that fit the situation, the recommended one first, and Not sure last', () => {
    expect(values({ situation: you('client') })).toEqual(['clientNeeds', 'clientMeeting', 'understandUsers', 'recommend'])
    expect(values({ situation: you('idea') })).toEqual(['shouldIBuild', 'solveProblem', 'understandUsers', 'recommend'])
    expect(values({ situation: you('product') })).toEqual(['understandUsers', 'solveProblem', 'shouldIBuild', 'recommend'])
    expect(values({ situation: you('exploring') })).toEqual(['shouldIBuild', 'solveProblem', 'understandUsers', 'recommend'])
  })

  it('lists every preset while the situation is unknown', () => {
    expect(values({})).toHaveLength(6)
    expect(values({ situation: { value: null, by: 'skipped' } })).toHaveLength(6)
    // No Recommended on a guess.
    expect(outputChoices({}).some((o) => o.recommended)).toBe(false)
    expect(outputChoices({}).at(-1).text).toBe('PointZero proposes outputs from your answers.')
  })

  it('follows a type you chose under Change intent', () => {
    expect(values({ situation: you('idea'), projectType: you('client') })[0]).toBe('clientNeeds')
  })

  it('marks only the recommended option, and says what each makes', () => {
    const opts = outputChoices({ situation: you('client') })
    expect(opts.filter((o) => o.recommended).map((o) => o.value)).toEqual(['clientNeeds'])
    expect(opts[0].makes).toBe(presetMakes('clientNeeds'))
    expect(opts[0].makes).toContain('Stakeholder map')
    expect(opts.at(-1).text).toContain(presetOf('clientNeeds').name)
  })

  it('keeps a preset you picked that no longer fits the situation', () => {
    expect(values({ situation: you('client'), outputs: you('solveProblem') })).toContain('solveProblem')
  })
})

describe('question 3 pre-selection', () => {
  it('pre-selects the recommended preset as Agent .0, never as yours', () => {
    expect(withOutputsDefault({ situation: you('client') }).outputs).toEqual({ value: 'clientNeeds', by: 'copilot' })
    expect(recommendedPreset({ situation: you('idea') })).toBe('shouldIBuild')
  })

  it('keeps your answer or your skip, and waits for the situation', () => {
    expect(withOutputsDefault({ situation: you('client'), outputs: you('clientMeeting') }).outputs).toEqual(you('clientMeeting'))
    expect(withOutputsDefault({ situation: you('client'), outputs: { value: null, by: 'skipped' } }).outputs.by).toBe('skipped')
    expect(withOutputsDefault({}).outputs).toBeUndefined()
  })

  it('a pre-selected preset is the recommendation, with the audience additions; one you picked is used as it is', () => {
    const pre = withOutputsDefault({ situation: you('client'), audience: you('investors') })
    expect(recommend(pre).outputs).toEqual(recommend({ situation: you('client'), audience: you('investors'), outputs: you('recommend') }).outputs)
    expect(recommend(pre).outputs).toContain('summary')
    expect(recommend({ situation: you('client'), outputs: you('clientMeeting') }).outputs).toEqual(presetOf('clientMeeting').outputs)
  })
})
