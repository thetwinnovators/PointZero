// The agent's portrait is the status indicator, so what it shows has to be
// driven by real state — and the states worth testing are the ones nobody can
// currently see on the live page, because no agent is implemented yet.
//
// These tests were written against a drawn robot, which said everything with its
// own body: dark visor for unbuilt, flat-line eyes for errored, a glow for
// "there is energy in this". A photograph cannot change its face, so each of
// those moved to a layer around the portrait — and the point of keeping the
// tests is that the DISTINCTIONS had to survive the swap even though none of
// the markup did.
//
// The other half is the progress bar. A running task that reports no progress
// has `currentTaskProgress === undefined`, which is not zero: zero claims no
// progress has been made, when the truth is that nobody is counting. A bar that
// renders those identically is lying about one of them.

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
  const root = (c) => c.container.querySelector('.agent-bot')
  const pip = (c) => c.container.querySelector('.agent-bot-pip')
  const accent = (c) => root(c).style.getPropertyValue('--agent-accent')

  it('animates only while working', () => {
    const idle = render(<AgentBot agent={agent({ status: 'available' })} />)
    expect(root(idle).classList.contains('agent-bot-working')).toBe(false)

    const busy = render(<AgentBot agent={agent({ status: 'working' })} />)
    expect(root(busy).classList.contains('agent-bot-working')).toBe(true)
  })

  // An unbuilt agent must not read as an idle one that could pick up work.
  // It gets no status pip at all: an agent that does not exist is not reporting
  // a status, and a dot saying "idle" would be inventing one.
  it('powers a planned agent down rather than showing it idle', () => {
    const c = render(<AgentBot agent={agent({ maturity: 'planned', hasImplementation: false })} />)
    expect(root(c).dataset.mood).toBe('dormant')
    expect(pip(c)).toBeNull()
  })

  it('gives a built idle agent a status of its own', () => {
    const c = render(<AgentBot agent={agent({ status: 'available' })} />)
    expect(root(c).dataset.mood).toBe('idle')
    expect(pip(c)).not.toBeNull()
  })

  // A glyph rather than a red tint, so the error state survives colour-blindness
  // instead of depending on hue alone — and so a face is not recoloured into
  // looking like a mood rather than a fault.
  it('shows an errored agent by a mark, not merely by colour', () => {
    const c = render(<AgentBot agent={agent({ status: 'error' })} />)
    expect(root(c).dataset.mood).toBe('error')
    expect(pip(c).textContent).toBe('✕')
  })

  it('gives every live status its own mark', () => {
    const marks = {}
    for (const [status, mood] of Object.entries({
      working: 'working',
      available: 'idle',
      waiting_for_approval: 'waiting',
      blocked: 'blocked',
      error: 'error',
    })) {
      const c = render(<AgentBot agent={agent({ status })} />)
      expect(root(c).dataset.mood, status).toBe(mood)
      marks[status] = pip(c).textContent
      c.unmount()
    }
    // No two statuses may share a glyph, or the glyph carries nothing.
    expect(new Set(Object.values(marks)).size).toBe(Object.keys(marks).length)
  })

  it('treats a missing implementation as dormant whatever the maturity claims', () => {
    const c = render(<AgentBot agent={agent({ maturity: 'active', hasImplementation: false })} />)
    expect(root(c).dataset.mood).toBe('dormant')
  })

  it('colours by category', () => {
    const learning = render(<AgentBot agent={agent({ category: 'learning' })} />)
    const domain = render(<AgentBot agent={agent({ id: 'flow-trade', category: 'domain' })} />)
    expect(accent(learning)).toBe('#34d399')
    expect(accent(domain)).toBe('#38bdf8')
  })
})

// ── Whose face is on which agent ─────────────────────────────────────────────
//
// A portrait is a claim about identity, and this page does not make claims the
// runtime did not. An agent with no portrait on file gets a plain mark: visibly
// "no portrait", never somebody else's face on the wrong desk.
describe('the portrait', () => {
  it('gives each agent its own', () => {
    const src = (id) => render(<AgentBot agent={agent({ id })} />)
      .container.querySelector('img')?.getAttribute('src')
    const ids = ['flow-watch', 'flow-orchestrator', 'flow-research', 'venture-flow', 'flow-critic',
      'flow-lab', 'poschi-intelligence', 'flow-money', 'flow-trade', 'operations']
    const seen = ids.map(src)
    expect(seen.every(Boolean)).toBe(true)
    expect(new Set(seen).size).toBe(ids.length)
  })

  it('draws a plain mark for an agent it has no portrait for', () => {
    const c = render(<AgentBot agent={agent({ id: 'not-a-real-agent', name: 'Ghost Agent' })} />)
    expect(c.container.querySelector('img')).toBeNull()
    expect(c.container.querySelector('.agent-bot-anon').textContent).toBe('GA')
  })
})

// ── Stalled ──────────────────────────────────────────────────────────────────
//
// A blocked agent was drawn exactly like an idle one apart from its colour: same
// ambient glow, same everything. On the live page that read as an agent busy
// with something, when in fact its work had stopped and nothing was going to
// restart it. The glow is the part that says "there is energy in this right
// now", so that is the part that goes.
//
// It must NOT become the dormant treatment. Dormant means unbuilt, and a
// stalled agent is built and could work — conflating them would be a new false
// statement in the other direction.
describe('a stalled agent', () => {
  const halo = (c) => c.container.querySelector('.agent-bot-halo')
  const root = (c) => c.container.querySelector('.agent-bot')

  it('stops radiating', () => {
    const c = render(<AgentBot agent={agent({ status: 'blocked' })} stalled />)
    expect(halo(c)).toBeNull()
  })

  it('still radiates when merely blocked, because that work can resume', () => {
    const c = render(<AgentBot agent={agent({ status: 'blocked' })} />)
    expect(halo(c)).not.toBeNull()
  })

  it('keeps its status colour and mark, so "blocked" is still readable', () => {
    const c = render(<AgentBot agent={agent({ status: 'blocked' })} stalled />)
    // The blocked orange, not the dormant grey.
    expect(root(c).style.getPropertyValue('--agent-accent')).toBe('#fb923c')
    expect(c.container.querySelector('.agent-bot-pip').textContent).toBe('⊘')
  })

  it('is not mistaken for an unbuilt agent', () => {
    const stalled = render(<AgentBot agent={agent({ status: 'blocked' })} stalled />)
    const unbuilt = render(<AgentBot agent={agent({ maturity: 'planned', hasImplementation: false })} />)
    expect(root(stalled).dataset.mood).toBe('blocked')
    expect(root(unbuilt).dataset.mood).toBe('dormant')
  })
})
