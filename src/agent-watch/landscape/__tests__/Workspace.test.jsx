// What a workspace draws when the work has stopped for good.
//
// The bug this pins was visible on the live page: Flow Lab showed a bar reading
// "3 of 4 steps" above a card reading "Blocked — the hypothesis is not
// testable". Both halves were true and the pair was a lie, because a bar over a
// blocked task claims the remaining step is still coming, and for that task
// nothing was going to produce it. Nothing re-runs the research between
// attempts, so step 4 was never arriving.
//
// The fix is narrow on purpose. Not every block is dead: a search waiting out a
// CAPTCHA really is paused part-way through, and erasing its progress would
// throw away true state. So the runtime reports `stalled` — blocked AND nothing
// can change without a person — and only that case resets.

import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import Workspace from '../Workspace.jsx'
import { BOT_BOX_H, PORTRAIT_H, PLATFORM_DROP, ago, lastActive, collapseRuns } from '../layout.js'

const spec = { id: 'flow-lab', accent: '#f472b6', role: 'Designs measurable experiments' }

/**
 * A blocked agent as the runtime actually reports one.
 *
 * No `currentTaskId` and no `currentTaskTitle` — the agent is released when its
 * task stops, which is precisely why the live card fell back to the task's
 * "3 of 4 steps" for the bar and to the task's statusMessage for the reason.
 * A fixture that kept those set would exercise a state the page never reaches
 * and quietly test the wrong branch of both.
 */
const agent = (over = {}) => ({
  id: 'flow-lab',
  name: 'Flow Lab',
  category: 'learning',
  maturity: 'prototype',
  status: 'blocked',
  hasImplementation: true,
  tools: [],
  recentLearningCount: 0,
  ...over,
})

/** The real shape: a four-step plan stopped after the third. */
const task = (over = {}) => ({
  id: 'task_1',
  title: 'Find out why new providers stop before their first booking',
  status: 'blocked',
  statusMessage: 'The hypothesis is not testable, so there is nothing to design an experiment around.',
  stepsTotal: 4,
  stepsDone: 3,
  progress: 0.75,
  stalled: false,
  ...over,
})

const noop = () => {}
const draw = (props) => render(
  <Workspace
    spec={spec}
    agent={agent()}
    approvals={[]}
    botRef={noop}
    onOpenAgent={noop}
    onOpenApproval={noop}
    onOpenTool={noop}
    onOpenReport={noop}
    {...props}
  />,
)

const bar = (c) => c.container.querySelector('[role="progressbar"]')

// ── Standing on the floor ────────────────────────────────────────────────────
//
// The scene draws each platform from the MEASURED centre of the box a workspace
// puts its figure in, dropped by a constant. The workspace renders the box; the
// scene renders the floor; neither can see the other. Both heights used to be
// literals here (66 and 62), which is exactly how a figure ends up hovering over
// its own platform with nothing in either file looking wrong.
describe('where the agent stands', () => {
  it('sizes the figure box from the shared constant, not a literal', () => {
    const c = draw({ task: task() })
    const boxes = [...c.container.querySelectorAll('div')]
      .filter((d) => d.style.height === `${BOT_BOX_H}px`)
    expect(boxes).toHaveLength(1)
  })

  it('renders the figure at the height the platform offset was derived from', () => {
    const c = draw({ task: task() })
    expect(c.container.querySelector('.agent-bot').style.height).toBe(`${PORTRAIT_H}px`)
  })

  // The whole coupling in one line: half the box down from its centre, plus the
  // drop, is where the feet are.
  it('puts the platform exactly at the feet', () => {
    expect(BOT_BOX_H / 2 + PLATFORM_DROP).toBe(PORTRAIT_H)
  })
})

// ── When the agent last did anything ─────────────────────────────────────────
//
// Three cases that must not collapse into each other. An agent that has never
// started is not an agent that ran a long time ago, and a board where every
// card reads "just now" because the browser's clock drifted is worse than one
// with no ages at all — it is confidently wrong about which agents are busy.
describe('the last-active age', () => {
  const NOW = '2026-09-15T12:00:00.000Z'
  const age = (c) => [...c.container.querySelectorAll('span')]
    .map((s) => s.textContent)
    .find((t) => /ago|just now|never run|active now/.test(t ?? ''))

  it('shows how long ago the most recent run started', () => {
    const c = draw({
      agent: agent({ status: 'available', lastActivityAt: '2026-09-15T09:00:00.000Z' }),
      task: task(), now: NOW,
    })
    expect(age(c)).toBe('3h ago')
  })

  it('counts in minutes, hours and days as the gap grows', () => {
    expect(ago('2026-09-15T11:58:00.000Z', NOW)).toBe('2m ago')
    expect(ago('2026-09-15T07:00:00.000Z', NOW)).toBe('5h ago')
    expect(ago('2026-09-13T12:00:00.000Z', NOW)).toBe('2d ago')
    expect(ago('2026-09-15T11:59:40.000Z', NOW)).toBe('just now')
  })

  // The distinction the phrase exists for.
  it('says an agent that has never run has never run', () => {
    const c = draw({ agent: agent({ status: 'available' }), task: task(), now: NOW })
    expect(age(c)).toBe('never run')
  })

  it('does not render a missing timestamp as a very old one', () => {
    const missing = lastActive({ status: 'available' }, NOW)
    expect(missing.text).toBe('never run')
    expect(missing.known).toBe(false)
    expect(missing.text).not.toMatch(/ago/)
  })

  // A duration beside a running agent reads as though it stopped.
  it('says a working agent is active now rather than dating its start', () => {
    const c = draw({
      agent: agent({ status: 'working', lastActivityAt: '2026-09-15T09:00:00.000Z' }),
      task: task({ status: 'running' }), now: NOW,
    })
    expect(age(c)).toBe('active now')
  })

  // "2h ago" beside a finished agent is naturally read as "finished 2h ago",
  // which is a different claim and one nothing records.
  it('says in the title that the time is when the run began', () => {
    const c = draw({
      agent: agent({ status: 'available', lastActivityAt: '2026-09-15T09:00:00.000Z' }),
      task: task(), now: NOW,
    })
    const titled = [...c.container.querySelectorAll('[title]')]
      .find((n) => /^Last active/.test(n.getAttribute('title') ?? ''))
    expect(titled).toBeTruthy()
    expect(titled.getAttribute('title')).toMatch(/when the activity began, not when it finished/)
    // And it names what the figure is drawn from, because a run alone is not
    // the whole of what an agent does.
    expect(titled.getAttribute('title')).toMatch(/runs and the events it recorded/)
  })

  it('uses the runtime clock it was given, not the browser clock', () => {
    // A browser an hour fast would otherwise report this as an hour older.
    expect(ago('2026-09-15T11:00:00.000Z', NOW)).toBe('1h ago')
    expect(ago('2026-09-15T11:00:00.000Z', '2026-09-15T13:00:00.000Z')).toBe('2h ago')
  })
})

// ── Runs, folded ─────────────────────────────────────────────────────────────
//
// Flow Lab's drawer showed eight lines of "the hypothesis is not testable",
// which reads as an agent failing eight different times. It was one refusal
// asked again on a timer — 177 identical blocked runs across 49 attempts. The
// reasonable conclusion from that screen was that the agent was useless; the
// true one was that it had answered once and been asked repeatedly.
describe('collapsing repeated runs', () => {
  const run = (over = {}) => ({
    id: Math.random().toString(36).slice(2),
    status: 'blocked',
    outputSummary: 'The hypothesis is not testable.',
    startedAt: '2026-09-15T10:00:00.000Z',
    ...over,
  })

  it('folds consecutive identical outcomes into one row with a count', () => {
    const rows = collapseRuns([run(), run(), run(), run()])
    expect(rows).toHaveLength(1)
    expect(rows[0].count).toBe(4)
    expect(rows[0].line).toBe('The hypothesis is not testable.')
  })

  it('keeps the span, so the repetition is dateable', () => {
    const rows = collapseRuns([
      run({ startedAt: '2026-09-15T11:00:00.000Z' }),
      run({ startedAt: '2026-09-15T10:30:00.000Z' }),
      run({ startedAt: '2026-09-15T10:00:00.000Z' }),
    ])
    expect(rows[0].newestAt).toBe('2026-09-15T11:00:00.000Z')
    expect(rows[0].oldestAt).toBe('2026-09-15T10:00:00.000Z')
  })

  // Two separate stretches of the same failure are two facts. Merging them
  // would hide that it came back.
  it('does not fold across a different outcome in between', () => {
    const rows = collapseRuns([
      run(), run(),
      run({ status: 'completed', outputSummary: 'Designed an experiment.' }),
      run(), run(), run(),
    ])
    expect(rows.map((r) => r.count)).toEqual([2, 1, 3])
  })

  it('treats a different error as a different outcome', () => {
    const rows = collapseRuns([run({ error: 'a' }), run({ error: 'b' })])
    expect(rows).toHaveLength(2)
  })

  it('leaves genuinely distinct runs alone', () => {
    const rows = collapseRuns([
      run({ outputSummary: 'one' }), run({ outputSummary: 'two' }), run({ outputSummary: 'three' }),
    ])
    expect(rows.map((r) => r.count)).toEqual([1, 1, 1])
  })

  it('survives an empty or missing list', () => {
    expect(collapseRuns([])).toEqual([])
    expect(collapseRuns(undefined)).toEqual([])
  })
})

describe('a workspace whose work has stalled', () => {
  it('draws no progress bar at all', () => {
    const c = draw({ task: task({ stalled: true }) })
    expect(bar(c)).toBeNull()
  })

  it('drops the step count with it, not just the track', () => {
    // An empty bar still captioned "3 of 4 steps" would make the same claim in
    // words that the bar made in ink.
    const c = draw({ task: task({ stalled: true }) })
    expect(c.container.textContent).not.toContain('3 of 4 steps')
  })

  it('still says it is blocked, and why', () => {
    // Resetting the progress must not reset the explanation — the card is the
    // only place the reason appears.
    const c = draw({ task: task({ stalled: true }) })
    expect(c.container.textContent).toContain('Blocked')
    expect(c.container.textContent).toContain('The hypothesis is not testable')
  })
})

// ── Out of attempts ──────────────────────────────────────────────────────────
//
// The driver stops executing a task after its second attempt. Without a word on
// the card that is indistinguishable from a task still waiting out a backoff:
// same "Blocked", same everything, forever — and on the live page a task did
// sit there looking busy while nothing was ever going to run again.
//
// It is NOT the stalled case. Stalled means no attempt could change the answer;
// this means only that we stopped attempting. Conflating them would print "this
// will not clear on its own" over work that might.
describe('a workspace that has run out of attempts', () => {
  const spent = (over = {}) =>
    task({ retriesExhausted: true, attempts: 2, maxAttempts: 2, ...over })

  it('says it has stopped, and shows the count behind the claim', () => {
    const c = draw({ task: spent() })
    expect(c.container.textContent).toContain('Stopped after 2 of 2 attempts')
  })

  it('says plainly that nothing more will happen', () => {
    const c = draw({ task: spent() })
    expect(c.container.textContent).toContain('will not run again')
  })

  // A bar over a task that will never run again claims the remaining step is
  // still coming — the same lie the stalled case exists to stop.
  it('draws no progress bar over work that has stopped', () => {
    const c = draw({ task: spent() })
    expect(bar(c)).toBeNull()
    expect(c.container.textContent).not.toContain('3 of 4 steps')
  })

  it('keeps the reason the task gave', () => {
    const c = draw({ task: spent() })
    expect(c.container.textContent).toContain('The hypothesis is not testable')
  })

  // The stalled banner names a reason; this one only reports a count. When a
  // task is both, the more informative line is the one to show — and showing
  // both would read as two separate findings about one task.
  it('defers to the stalled banner when a task is both', () => {
    const c = draw({ task: spent({ stalled: true }), onDismissTask: noop })
    expect(c.container.textContent).not.toContain('Stopped after')
    expect(c.container.textContent).toContain('this will not clear on its own')
  })

  // ── The count can exceed the ceiling, and did on day one ──
  //
  // Every task that ran under the old limit of three was over the new limit of
  // two the moment it shipped. The live page read "Stopped after 7 of 2
  // attempts" — two true numbers in an arrangement that cannot be true, which
  // reads as a broken counter rather than as a stopped task.
  it('does not print a ratio that cannot hold', () => {
    const c = draw({ task: spent({ attempts: 7 }) })
    expect(c.container.textContent).not.toContain('7 of 2')
  })

  it('says plainly that it went over the limit instead', () => {
    const c = draw({ task: spent({ attempts: 7 }) })
    expect(c.container.textContent).toContain('Stopped after 7 attempts, over the current limit of 2')
    expect(c.container.textContent).toContain('will not run again')
  })

  it('still uses the ratio when the ratio makes sense', () => {
    const c = draw({ task: spent() })
    expect(c.container.textContent).toContain('Stopped after 2 of 2 attempts')
  })

  // An older daemon sends no such field. Absent must read as "still going",
  // never as stopped — announcing a halt that has not happened would be the
  // same failure pointing the other way.
  it('says nothing when the runtime did not mention attempts', () => {
    const c = draw({ task: task() })
    expect(c.container.textContent).not.toContain('Stopped after')
    expect(bar(c)).not.toBeNull()
  })
})

describe('a workspace that has merely paused', () => {
  // The distinction the whole thing turns on.
  it('keeps its progress when the block may clear by itself', () => {
    const c = draw({ task: task({ stalled: false }) })
    expect(bar(c)).not.toBeNull()
    expect(c.container.textContent).toContain('3 of 4 steps')
  })

  it('keeps it when the runtime said nothing about stalling', () => {
    // An older daemon sends no `stalled` field. Absent must behave as "not
    // known to be stalled" rather than erasing a real measurement.
    const { stalled, ...withoutField } = task()
    const c = draw({ task: withoutField })
    expect(bar(c)).not.toBeNull()
  })

  it('keeps it while an agent is working normally', () => {
    const c = draw({
      agent: agent({
        status: 'working',
        currentTaskId: 'task_1',
        currentTaskTitle: 'Find out why new providers stop before their first booking',
        currentTaskProgress: 0.5,
      }),
      task: task({ status: 'running', stalled: false }),
    })
    expect(bar(c)).not.toBeNull()
    expect(c.container.textContent).toContain('50%')
  })
})

describe('the speech bubble', () => {
  it('is absent when there is no report', () => {
    const c = draw({ task: task(), report: null })
    expect(c.container.querySelector('.landscape-bubble')).toBeNull()
  })

  it('carries the headline when there is one', () => {
    const c = draw({
      task: task(),
      report: {
        label: 'Blocked upstream',
        headline: 'Flow Lab stopped — Flow Research is where it broke.',
        tone: '#fb7185',
        isNew: true,
      },
    })
    const bubble = c.container.querySelector('.landscape-bubble')
    expect(bubble).not.toBeNull()
    expect(bubble.textContent).toContain('Flow Research is where it broke')
  })
})

// A task that will never clear on its own sits on the board reading "Blocked"
// forever, and the agent reads blocked with it long after it has moved on to
// other work. Poschi Intelligence showed Blocked while it was successfully
// producing reports, because one abandoned task from days earlier was still
// counted as its current state.
describe('setting aside work that will not resume', () => {
  const setAside = (c) => [...c.container.querySelectorAll('button')]
    .find((b) => /set aside/i.test(b.textContent ?? ''))

  it('offers to set aside a stalled task', () => {
    const c = draw({ task: task({ stalled: true }), onDismissTask: noop })
    expect(setAside(c)).toBeTruthy()
  })

  // A block that clears itself will. Offering to dismiss it would invite
  // cancelling work that was about to continue.
  it('does not offer it for a block that can still clear', () => {
    const c = draw({ task: task({ stalled: false }), onDismissTask: noop })
    expect(setAside(c)).toBeFalsy()
  })

  it('does not offer it when there is no task', () => {
    const c = draw({ task: undefined, onDismissTask: noop })
    expect(setAside(c)).toBeFalsy()
  })

  it('hands back the whole task, so the caller can name it in the reason', () => {
    const seen = []
    const t = task({ stalled: true })
    const c = draw({ task: t, onDismissTask: (x) => seen.push(x) })
    setAside(c).click()
    expect(seen).toEqual([t])
  })

  // The control is a promise about what happens, and cancelling a task is not
  // hiding a banner.
  it('says the work stops rather than implying the banner goes away', () => {
    const c = draw({ task: task({ stalled: true }), onDismissTask: noop })
    expect(setAside(c).getAttribute('title')).toMatch(/history|cancelled/i)
  })
})

describe('dismissing a report bubble', () => {
  const report = (over = {}) => ({
    label: 'Blocked',
    headline: 'The hypothesis is not testable, so there is nothing to design an experiment around.',
    tone: '#fb7185',
    isNew: false,
    full: { headline: 'x' },
    ...over,
  })
  const closer = (c) => c.container.querySelector('.landscape-bubble-close')

  it('offers a dismiss control on the bubble', () => {
    const c = draw({ report: report(), onDismissReport: noop })
    expect(closer(c)).toBeTruthy()
  })

  it('leaves the bubble alone when nothing can be dismissed', () => {
    const c = draw({ report: report() })
    expect(closer(c)).toBeFalsy()
    // And the bubble itself still renders.
    expect(c.container.querySelector('.landscape-bubble')).toBeTruthy()
  })

  it('does not open the report when the dismiss control is used', () => {
    const opened = []
    const dismissed = []
    const c = draw({
      report: report(), onOpenReport: () => opened.push(1), onDismissReport: (r) => dismissed.push(r),
    })
    closer(c).click()
    expect(dismissed).toHaveLength(1)
    expect(opened).toHaveLength(0)
  })

  // It is a notification, not the state, so it must not read as resolving one.
  it('says it comes back if the situation changes', () => {
    const c = draw({ report: report(), onDismissReport: noop })
    expect(closer(c).getAttribute('aria-label')).toMatch(/returns if the situation changes/i)
  })
})
