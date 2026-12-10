// The client proposal (user, 2026-12-07): built from the project with nothing
// invented, priced from your rates, checked, and approved only by a person.
// Fixture data is made up.
import { describe, it, expect } from 'vitest'
import {
  draftProposal, reviewItems, approvalGate, approve, editAgain, update, confirmItem, optionPrice,
  investmentLine, schedule, clean, fit, words, readSlideAnswer, applySlideAnswer, knownNumbers, projectFacts,
  pdfName, setHidden, snapshot, restore, visibleSlides, SLIDES, WORD_LIMIT, cleanProposal, updateDeliverables,
  nameVariants, slidePrompt, money, markEdited, slideEdited, slidesEdited,
} from '../proposal.js'

export const NOW = new Date('2026-12-07T10:00:00Z')
export const ITEM = {
  id: 'cd_fixture_1',
  title: 'Repeat prescriptions',
  projectMode: 'client_discovery',
  clientProfile: {
    clientName: 'Northwind Pharmacies',
    industry: 'Independent retail pharmacy',
    size: '14 stores, about 220 staff',
    problemYours: 'Repeat prescriptions are slow: patients call several times to ask whether they are ready.',
    problemClient: 'Our phones never stop ringing about prescriptions.',
    asked: 'A review of the prescription process and ideas for an app.',
    success: 'Half as many "is it ready?" calls within six months.',
    deadlines: 'Board meeting on 15 March; no new staff budget.',
    stakeholders: 'Operations director (sponsor), store managers, pharmacists.',
  },
  knownUnknown: { problemClient: { state: 'known-client' } },
  stage1: { what: 'Patients cannot tell when a repeat prescription is ready, so they phone the store.', who: { primary: 'Patients on repeat medication' }, whyHow: { rootCause: 'Nothing tells the patient when the prescription is ready.' } },
  stage3: [{ title: 'Ready-to-collect text message', pitch: 'A text tells the patient the moment their prescription is ready.', v1Scope: ['Text when ready', 'Collection window'], successSignal: 'Fewer status calls per store per day' }],
  hypotheses: [{ statement: 'Most calls ask whether a prescription is ready.', method: 'Call log for two weeks' }],
}
const SETTINGS = { company: { name: 'Fieldwork Studio', positioning: 'Research-led service design.', accent: '#0a7b83' }, rates: { currency: 'GBP', dayRate: 900 } }
const TEAM = [{ name: 'Kel A.', role: 'edit' }]

const draft = (o = {}) => draftProposal(ITEM, { settings: SETTINGS, team: TEAM, now: NOW, who: 'Chech A.', ...o })

describe('draftProposal', () => {
  it('fills every slide with finished copy and no placeholders', () => {
    const p = draft()
    for (const s of SLIDES) {
      expect(p.slides[s.id].title.length).toBeGreaterThan(3)
      expect(p.slides[s.id].body.length).toBeGreaterThan(3)
      expect(words(p.slides[s.id].body)).toBeLessThanOrEqual(WORD_LIMIT)
      expect(`${p.slides[s.id].title} ${p.slides[s.id].body}`).not.toMatch(/TBD|\[Client\]|[—–]/)
    }
    expect(p.client.name).toBe('Northwind Pharmacies')
    expect(p.company.name).toBe('Fieldwork Studio')
    expect(p.id).toMatch(/^NP-2026-\d{3}$/)
  })

  it('quotes the client only when the brief recorded their words as theirs', () => {
    expect(draft().quotes).toHaveLength(1)
    const other = draftProposal({ ...ITEM, knownUnknown: {} }, { settings: SETTINGS, now: NOW })
    expect(other.quotes).toHaveLength(0)
    expect(other.flags.some((f) => f.id === 'confirm:paraphrase')).toBe(true)
  })

  it('hides Proof until there is a project to show, and never invents one', () => {
    const p = draft()
    expect(p.proof).toEqual([])
    expect(p.slides.proof.hidden).toBe(true)
  })

  it('uses only the numbers the project has', () => {
    const p = draft()
    expect(p.measures[0].baseline).toBe('')
    expect(p.flags.map((f) => f.id)).toContain('confirm:measures')
  })
})

describe('prices', () => {
  it('works out each option from its days at the day rate, or uses the price typed', () => {
    const p = draft()
    const rec = p.options.find((o) => o.recommended)
    expect(optionPrice(p, rec)).toBe(rec.days * 900)
    expect(optionPrice(p, { ...rec, price: 12000 })).toBe(12000)
    expect(investmentLine(p)).toContain('Recommended')
  })

  it('makes a missing price a blocker, with no guess', () => {
    const p = draftProposal(ITEM, { settings: { company: SETTINGS.company }, now: NOW })
    expect(p.dayRate).toBeNull()
    const r = reviewItems(p)
    expect(r.blockers.filter((b) => b.id.startsWith('block:price:'))).toHaveLength(3)
    expect(optionPrice(p, p.options[0])).toBeNull()
  })

  it('a day-rate change reaches every option and the summary line', () => {
    let p = draft()
    p = update(p, 'dayRate', 1000, NOW)
    expect(p.options.map((o) => optionPrice(p, o))).toEqual(p.options.map((o) => o.days * 1000))
    expect(investmentLine(p)).toContain('$')
  })

  it('checks the payment schedule adds up to 100%', () => {
    let p = draft()
    p = update(p, 'payment', [{ id: 'a', when: 'At kickoff', percent: 50 }], NOW)
    expect(reviewItems(p).quality.map((q) => q.id)).toContain('q:payment')
  })
})

describe('dates', () => {
  it('lays the phases end to end from the start date', () => {
    const p = draft()
    const s = schedule(p)
    expect(s[0].from).toBe(p.start)
    expect(s[1].from > s[0].to).toBe(true)
  })

  it('flags a start before the proposal date', () => {
    const p = update(draft(), 'start', '2026-11-01', NOW)
    expect(reviewItems(p).quality.map((q) => q.id)).toContain('q:start')
  })
})

describe('the approval gate', () => {
  function ready() {
    let p = draft()
    p = update(p, 'client', { name: 'Northwind Pharmacies', contact: 'Operations director' }, NOW)
    for (const c of reviewItems(p).confirm) p = confirmItem(p, c.id)
    return p
  }

  it('stays shut while there are blockers or items to confirm', () => {
    const p = draft()
    const g = approvalGate(p)
    expect(g.ok).toBe(false)
    expect(g.reasons.join(' ')).toMatch(/blocker/)
    expect(approve(p, 'Chech A.', NOW)).toBe(p)
  })

  it('opens when everything is cleared, records who and when, and locks', () => {
    const p = ready()
    expect(approvalGate(p).ok).toBe(true)
    const a = approve(p, 'Chech A.', NOW)
    expect(a.status).toBe('approved')
    expect(a.approval).toEqual({ by: 'Chech A.', at: NOW.toISOString(), version: 1 })
    expect(update(a, 'slides.summary', { title: 'Changed' }, NOW)).toBe(a)
    const e = editAgain(a, NOW)
    expect(e.status).toBe('draft')
    expect(e.version).toBe(2)
    expect(e.approval).toBeNull()
    expect(pdfName(a)).toBe(`Northwind-Pharmacies-Proposal-${a.id}-v1.pdf`)
  })

  it('an edit to what a flag is about makes it yours, so the flag goes', () => {
    let p = draft()
    expect(p.flags.some((f) => f.field === 'phases')).toBe(true)
    p = update(p, 'phases', p.phases.map((ph) => ({ ...ph, weeks: 2 })), NOW)
    expect(p.flags.some((f) => f.field === 'phases')).toBe(false)
  })

  it('editing deliverables clears only the scope item', () => {
    const p = updateDeliverables(draft(), draft().phases, NOW)
    expect(p.flags.some((f) => f.field === 'deliverables')).toBe(false)
    expect(p.flags.some((f) => f.field === 'phases')).toBe(true)
  })

  it('a required slide cannot be hidden without a check failing', () => {
    const p = setHidden(ready(), 'investment', true, NOW)
    expect(reviewItems(p).quality.map((q) => q.id)).toContain('q:required:investment')
    expect(visibleSlides(p)).not.toContain('investment')
  })
})

describe('copy', () => {
  it('takes out em dashes and emojis', () => {
    expect(clean('Fast — and simple 🚀')).toBe('Fast, and simple')
    expect(clean('2–3 weeks')).toBe('2 to 3 weeks')
    const typed = update(draft(), 'slides.summary', { body: 'A — B ' }, NOW)
    expect(typed.slides.summary.body).toBe('A — B ')       // kept as typed while you edit
    expect(cleanProposal(typed).slides.summary.body).toBe('A, B')
  })

  it('fits body copy to the word limit at a sentence', () => {
    const long = Array.from({ length: 20 }, (_, i) => `Sentence ${i} has five words.`).join(' ')
    expect(words(fit(long))).toBeLessThanOrEqual(WORD_LIMIT)
  })
})

describe(".0's rewrite", () => {
  it('takes the JSON asked for, and flags a number the project does not have', () => {
    const p = draft()
    const known = knownNumbers(projectFacts(ITEM, NOW))
    const ans = readSlideAnswer('{"title":"Fewer calls, happier patients","body":"Calls fall by 73% in six months."}', known)
    expect(ans.numbers).toEqual(['73'])
    const next = applySlideAnswer(p, 'summary', ans)
    expect(next.slides.summary.origin).toBe('ai')
    expect(next.flags.map((f) => f.id)).toContain('confirm:num:summary')
  })

  it('keeps the draft when the answer is not usable', () => {
    expect(readSlideAnswer('Sure! Here is a slide.', new Set())).toBeNull()
    expect(readSlideAnswer('{"title":"[Client] wins","body":"TBD"}', new Set())).toBeNull()
  })
})

describe('versions', () => {
  it('keeps copies and goes back to one', () => {
    let p = draft()
    p = snapshot(p, 'Generated', NOW)
    const at = p.versions[0].at
    p = update(p, 'slides.summary', { title: 'Something else' }, NOW)
    p = restore(p, at)
    expect(p.slides.summary.title).not.toBe('Something else')
    expect(p.versions).toHaveLength(1)
  })
})

describe('checks for what .0 can get wrong (user, 2026-12-07)', () => {
  it('flags a shortened client name, but not the name itself', () => {
    const find = nameVariants('Harbourline Physiotherapy')
    expect(find('For Harb Phiz, we deliver a plan.')).toBe('Harb Phiz')
    expect(find("Harbourline's patients book online.")).toBeNull()
    const p = update(draft(), 'slides.cover', { body: 'For North Phar, a ten week plan.' })
    expect(reviewItems(p).quality.some((q) => q.id === 'q:name:cover:body')).toBe(true)
  })

  it('prices in dollars only, and flags money in any other currency', () => {
    expect(draft().currency).toBe('USD')
    expect(money({ currency: 'GBP' }, 22500)).toBe('$22,500')
    const p = update(draft(), 'slides.heard', { body: 'You lose about £928,000 a year to missed visits.' })
    const q = reviewItems(p).quality.find((x) => x.id === 'q:currency:heard:body')
    expect(q?.text).toContain('£928,000')
    expect(q?.text).toContain('dollars ($)')
    const ok = update(draft(), 'slides.heard', { body: 'You lose about $928,000 (US$0.9m) a year to missed visits.' })
    expect(reviewItems(ok).quality.some((x) => x.id.startsWith('q:currency'))).toBe(false)
  })

  it('keeps titles short: the measures slide is a headline, the goal goes in the body', () => {
    const p = draft()
    expect(p.slides.measures.title).toBe('How we will know it worked')
    expect(p.slides.measures.body).toContain('We will know it worked when')
    const long = update(p, 'slides.summary', { title: 'One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen' })
    expect(reviewItems(long).quality.some((q) => q.id === 'q:title:summary')).toBe(true)
  })

  it('keeps the capitals on a person named in the brief', () => {
    const named = draftProposal({ ...ITEM, clientProfile: { ...ITEM.clientProfile, stakeholders: 'Dana Okafor (Chief Operating Officer), store managers' } }, { settings: SETTINGS, now: NOW })
    expect(named.clientTasks[0].text).toMatch(/^Access to Dana Okafor/)
    expect(draft().clientTasks[0].text).toMatch(/^Access to operations director/)
  })

  it("tells .0 the client's full name and the currency", () => {
    const pr = slidePrompt('cover', draft(), projectFacts(ITEM))
    expect(pr.system).toContain('exactly "Northwind Pharmacies"')
    expect(pr.system).toContain('Money is in US dollars')
  })
})

describe('which slides you have edited (user, 2026-12-10)', () => {
  it('starts with none; text you change and details you change both count', () => {
    let p = draft()
    expect(slidesEdited(p).every((r) => !r.edited)).toBe(true)
    expect(slidesEdited(p).map((r) => r.id)).toEqual(visibleSlides(p))
    p = update(p, 'slides.summary', { title: 'A shorter title' }, NOW)
    p = markEdited(update(p, 'terms', 'Net 30.', NOW), 'next')
    expect(slideEdited(p, 'summary')).toBe(true)
    expect(slideEdited(p, 'next')).toBe(true)
    expect(slideEdited(p, 'cover')).toBe(false)
    expect(slidesEdited(p).filter((r) => r.edited).map((r) => r.label)).toEqual(['Executive summary', 'Next steps and approval'])
  })
  it('a slide .0 rewrites stays edited when you changed its details; hidden slides are not listed', () => {
    let p = markEdited(draft(), 'next')
    p = applySlideAnswer(p, 'next', { title: 'Next steps', body: 'Agree the proposal and start.', numbers: [] })
    expect(slideEdited(p, 'next')).toBe(true)
    p = setHidden(p, 'appendix', true, NOW)
    expect(slidesEdited(p).some((r) => r.id === 'appendix')).toBe(false)
  })
  it('an approved proposal does not change', () => {
    const p = { ...draft(), status: 'approved' }
    expect(markEdited(p, 'cover')).toBe(p)
  })
})
