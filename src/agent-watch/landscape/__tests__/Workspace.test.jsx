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
