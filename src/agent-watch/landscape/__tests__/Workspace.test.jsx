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
import { BOT_BOX_H, PORTRAIT_H, PLATFORM_DROP } from '../layout.js'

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
