// The bot is the status indicator, so what it shows has to be driven by real
// state — and the states worth testing are the ones nobody can currently see on
// the live page, because no agent is implemented yet.
//
// The one that matters most is the progress bar. A running task that reports no
// progress has `currentTaskProgress === undefined`, which is not zero: zero
// claims no progress has been made, when the truth is that nobody is counting.
// A bar that renders those identically is lying about one of them.

import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import AgentBot, { AgentProgress } from '../AgentBot.jsx'

const agent = (over = {}) => ({
  id: 'flow-research',
  name: 'Flow Research',
  category: 'learning',
  maturity: 'active',
  status: 'available',
  hasImplementation: true,
  ...over,
})

const bar = (c) => c.container.querySelector('[role="progressbar"]')

describe('AgentProgress', () => {
  it('shows nothing at all when the agent is not working', () => {
    for (const status of ['available', 'blocked', 'error', 'disabled', 'waiting_for_approval']) {
      const c = render(<AgentProgress agent={agent({ status })} />)
      expect(bar(c), status).toBeNull()
      c.unmount()
    }
  })

  it('fills to a reported percentage', () => {
    const c = render(<AgentProgress agent={agent({ status: 'working', currentTaskProgress: 0.4 })} />)
    expect(bar(c).getAttribute('aria-valuenow')).toBe('40')
    expect(c.container.textContent).toContain('40%')
  })

  // The distinction this component exists to preserve.
  it('does not report an unmeasured task as 0%', () => {
    const c = render(<AgentProgress agent={agent({ status: 'working' })} />)
    expect(c.container.textContent).not.toContain('0%')
    expect(c.container.textContent).toContain('working')
    // No aria-valuenow: an indeterminate bar must not claim a value.
    expect(bar(c).getAttribute('aria-valuenow')).toBeNull()
  })

  it('still reports a real zero as zero', () => {
    const c = render(<AgentProgress agent={agent({ status: 'working', currentTaskProgress: 0 })} />)
    expect(bar(c).getAttribute('aria-valuenow')).toBe('0')
    expect(c.container.textContent).toContain('0%')
  })

  it('sweeps rather than fills when there is no number', () => {
    const c = render(<AgentProgress agent={agent({ status: 'working' })} />)
    expect(c.container.querySelector('.agent-progress-sweep')).toBeTruthy()
  })

  // Being on step 2 of 4 means one is done, not two.
  it('derives a fraction from plan position when the task reports none', () => {
    const c = render(<AgentProgress agent={agent({
      status: 'working',
      currentStep: { order: 2, total: 4, objective: 'Frame the problem' },
    })} />)
    expect(bar(c).getAttribute('aria-valuenow')).toBe('25')
    expect(c.container.textContent).toContain('step 2 of 4')
  })

  it('starts a first step at zero rather than at one quarter', () => {
    const c = render(<AgentProgress agent={agent({
      status: 'working',
      currentStep: { order: 1, total: 4, objective: 'Gather evidence' },
    })} />)
    expect(bar(c).getAttribute('aria-valuenow')).toBe('0')
  })

  it('prefers the reported number over the step estimate', () => {
    const c = render(<AgentProgress agent={agent({
      status: 'working',
      currentTaskProgress: 0.9,
      currentStep: { order: 1, total: 4, objective: 'x' },
    })} />)
    expect(bar(c).getAttribute('aria-valuenow')).toBe('90')
  })

  it('clamps a value outside 0-1 rather than overflowing the track', () => {
    const c = render(<AgentProgress agent={agent({ status: 'working', currentTaskProgress: 1.8 })} />)
    expect(bar(c).getAttribute('aria-valuenow')).toBe('100')
  })

  it('names what is being worked on', () => {
    const c = render(<AgentProgress agent={agent({
      status: 'working',
      currentStep: { order: 1, total: 2, objective: 'Gather evidence from approved sources' },
    })} />)
    expect(c.container.textContent).toContain('Gather evidence from approved sources')
  })
})

describe('AgentBot', () => {
  const svg = (c) => c.container.querySelector('svg')

  it('animates only while working', () => {
    const idle = render(<AgentBot agent={agent({ status: 'available' })} />)
    expect(svg(idle).classList.contains('agent-bot-working')).toBe(false)

    const busy = render(<AgentBot agent={agent({ status: 'working' })} />)
    expect(svg(busy).classList.contains('agent-bot-working')).toBe(true)
  })

  // An unbuilt agent must not read as an idle one that could pick up work.
  it('powers a planned agent down rather than showing it idle', () => {
    const c = render(<AgentBot agent={agent({ maturity: 'planned', hasImplementation: false })} />)
    // No eyes: the visor is simply dark.
    expect(c.container.querySelectorAll('circle[cy="23"]')).toHaveLength(0)
  })

  it('gives a built idle agent its eyes', () => {
    const c = render(<AgentBot agent={agent({ status: 'available' })} />)
    expect(c.container.querySelectorAll('circle[cy="23"]').length).toBeGreaterThan(0)
  })

  // Flat lines rather than dots, so the error state survives colour-blindness
  // instead of depending on red alone.
  it('shows an errored agent shut-eyed, not merely recoloured', () => {
    const c = render(<AgentBot agent={agent({ status: 'error' })} />)
    expect(c.container.querySelectorAll('circle[cy="23"]')).toHaveLength(0)
    expect(c.container.querySelectorAll('line[y1="23"]')).toHaveLength(2)
  })

  it('treats a missing implementation as dormant whatever the maturity claims', () => {
    const c = render(<AgentBot agent={agent({ maturity: 'active', hasImplementation: false })} />)
    expect(c.container.querySelectorAll('circle[cy="23"]')).toHaveLength(0)
  })

  it('gives each agent its own gradient ids, so two bots cannot share a fill', () => {
    const c = render(
      <>
        <AgentBot agent={agent({ id: 'a' })} />
        <AgentBot agent={agent({ id: 'b' })} />
      </>,
    )
    const ids = [...c.container.querySelectorAll('linearGradient, radialGradient')].map((n) => n.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('colours by category', () => {
    const learning = render(<AgentBot agent={agent({ category: 'learning' })} />)
    const domain = render(<AgentBot agent={agent({ id: 'x', category: 'domain' })} />)
    expect(learning.container.innerHTML).toContain('#34d399')
    expect(domain.container.innerHTML).toContain('#38bdf8')
  })
})

// ── Stalled ──────────────────────────────────────────────────────────────────
//
// A blocked bot was drawn exactly like an idle one apart from its colour: same
// ambient glow, same everything. On the live page that read as an agent busy
// with something, when in fact its work had stopped and nothing was going to
// restart it. The glow is the part that says "there is energy in this right
// now", so that is the part that goes.
//
// It must NOT become the dormant treatment. Dormant means unbuilt, and a
// stalled agent is built and could work — conflating them would be a new false
// statement in the other direction.
describe('a stalled bot', () => {
  const glow = (c) => c.container.querySelector('circle[fill^="url(#"][fill*="glow"]')

  it('stops radiating', () => {
    const c = render(<AgentBot agent={agent({ status: 'blocked' })} stalled />)
    expect(glow(c)).toBeNull()
  })

  it('still radiates when merely blocked, because that work can resume', () => {
    const c = render(<AgentBot agent={agent({ status: 'blocked' })} />)
    expect(glow(c)).not.toBeNull()
  })

  it('keeps its status colour, so "blocked" is still readable', () => {
    const c = render(<AgentBot agent={agent({ status: 'blocked' })} stalled />)
    const stops = [...c.container.querySelectorAll('stop')].map((s) => s.getAttribute('stop-color'))
    // The blocked orange, not the dormant grey.
    expect(stops).toContain('#fb923c')
    expect(stops).not.toContain('#4b5563')
  })

  it('is not mistaken for an unbuilt agent', () => {
    const stalledBot = render(<AgentBot agent={agent({ status: 'blocked' })} stalled />)
    const unbuilt = render(<AgentBot agent={agent({ maturity: 'planned', hasImplementation: false })} />)
    const colours = (c) => [...c.container.querySelectorAll('stop')].map((s) => s.getAttribute('stop-color')).join(',')
    expect(colours(stalledBot)).not.toBe(colours(unbuilt))
  })
})
