// Questions to ask on screen (questions-to-ask/PLAN.md, tests): the summary,
// the filter pills, "No open gaps for X", names a screen reader can use, your
// own question and accepting a draft. Made-up data only (questionsSample).
import { describe, it, expect } from 'vitest'
import { useRef, useState } from 'react'
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import QuestionsToAsk from '../client/QuestionsToAsk.jsx'
import { questionsSample } from '../../core/questionsSample.js'
import { AUDIENCES, gapCounts, filterQuestions, questionsOf, isDraft, summary } from '../../core/questions.js'

/** The project hook as the views use it: item, latest and save. */
function Host({ start, onItem }) {
  const [item, setItem] = useState(start)
  // save() keeps latest current; nothing else changes the item here.
  const latest = useRef(start)
  const s = { item, latest, save: async (next) => { latest.current = next; setItem(next); onItem?.(next) } }
  return <MemoryRouter><QuestionsToAsk s={s} onShowHypothesis={() => {}} /></MemoryRouter>
}

const open = (item = questionsSample().item, onItem) => render(<Host start={item} onItem={onItem} />)

describe('Questions to ask', () => {
  it('shows the summary from code and a pill per audience with its count', () => {
    const { item } = questionsSample()
    open(item)
    const sum = summary(item)
    expect(screen.getByText(`${sum.open} open`, { exact: false }).closest('p').textContent).toContain(`${sum.answered} answered`)
    const filters = screen.getByRole('group', { name: 'Filter the questions' })
    for (const a of AUDIENCES) {
      const n = filterQuestions(item, { audience: a.value }).length
      expect(within(filters).getByRole('button', { name: `Audience: ${a.label}, ${n} ${n === 1 ? 'question' : 'questions'}` })).toBeTruthy()
    }
  })

  it('says "No open gaps" for an audience with no questions and no gaps', () => {
    const sample = questionsSample().item
    // In the sample the team's gaps are all asked; take its questions away.
    expect(gapCounts(sample).team).toBe(0)
    const item = { ...sample, questionsToAsk: questionsOf(sample).filter((q) => q.audience !== 'team') }
    const gaps = gapCounts(item)
    const quiet = AUDIENCES.filter((a) => !gaps[a.value] && !filterQuestions(item, { audience: a.value }).length)
    expect(quiet.map((a) => a.value)).toContain('team')
    open(item)
    for (const a of quiet) expect(screen.getByText(`No open gaps for ${a.label}.`, { exact: false })).toBeTruthy()
  })

  it('gives chips, links and the status control names that are not colour or position', () => {
    open()
    const card = screen.getAllByRole('article', { name: /^Question: / })[0]
    expect(within(card).getByText('Type:', { exact: false })).toBeTruthy()
    expect(within(card).getByText('Audience:', { exact: false })).toBeTruthy()
    expect(within(card).getByText('Priority:', { exact: false })).toBeTruthy()
    expect(within(card).getByRole('combobox', { name: /^Status of this question: / })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /^Supports hypothesis H-\d+.*Show it in the register\.$/ }).length).toBeGreaterThan(0)
  })

  it('filters by audience with the pills', () => {
    const { item } = questionsSample()
    open(item)
    const a = AUDIENCES.find((x) => filterQuestions(item, { audience: x.value }).length)
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Audience: ${a.label}, \\d+ questions?$`) }))
    const shown = screen.getAllByRole('article', { name: /Question: / })
    // At most four show before "Show all".
    expect(shown.length).toBe(Math.min(4, filterQuestions(item, { audience: a.value }).length))
  })

  it('accepting a draft makes it a question of yours', async () => {
    const { item } = questionsSample()
    let latest = item
    open(item, (n) => { latest = n })
    const draftsBefore = questionsOf(item).filter(isDraft).length
    expect(draftsBefore).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: /Accept all/ }))
    await waitFor(() => expect(questionsOf(latest).filter(isDraft)).toHaveLength(0))
    expect(questionsOf(latest)).toHaveLength(questionsOf(item).length)
  })

  it('with no brief, sends you to Define instead of drafting from nothing', () => {
    const { item } = questionsSample()
    open({ ...item, clientProfile: { ...item.clientProfile, problemYours: '' }, questionsToAsk: [] })
    expect(screen.getByText("Add the client's brief in Define first")).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Go to Define' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Draft with Agent \.0/ }).disabled).toBe(true)
    expect(screen.getByRole('button', { name: 'Add my own question' }).disabled).toBe(false)
  })
})
