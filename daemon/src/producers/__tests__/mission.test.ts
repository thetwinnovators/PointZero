// The eight documents that survived every other gate and still had no reason
// to exist. Each was readable, English, substantial, and about the query that
// fetched it — and about nothing the user is trying to do.

import { describe, it, expect } from 'vitest'
import { judgeMission, scoreAreas } from '../mission.js'

describe('judgeMission', () => {
  it('rejects the Wikipedia entries that arrived on a single common word', () => {
    const building = judgeMission('Building - Wikipedia',
      'From Wikipedia, the free encyclopedia. Enclosed structure with a roof and walls, such as a house or factory. For the act of construction see construction.')
    expect(building.ok).toBe(false)
    expect(building.reason).toMatch(/not about/)

    const pattern = judgeMission('Pattern - Wikipedia',
      'Regularity in sensory qualia or abstract ideas. Patterns in nature are visible regularities of form found in the natural world.')
    expect(pattern.ok).toBe(false)
  })

  it('rejects an academic paper that is real research about the wrong thing', () => {
    const v = judgeMission('Challenges for Inclusion in Software Engineering',
      'This paper studies representation and inclusion among software engineering practitioners across several organisations.')
    expect(v.ok).toBe(false)
  })

  it('rejects a link stub with no subject at all', () => {
    expect(judgeMission('Awesome Harness Engineering - GitHub', 'A curated list of resources.').ok).toBe(false)
  })

  it('keeps a Claude Code guide', () => {
    const v = judgeMission('How to Use Claude Code in Terminal',
      'Claude Code is an AI coding assistant that runs in your terminal. It reads your codebase and edits files directly.')
    expect(v.ok).toBe(true)
    expect(v.areas).toContain('claude_code')
  })

  it('keeps trading research', () => {
    const v = judgeMission('Reducing drawdown in intraday breakout systems',
      'Position sizing and stop loss placement drive the equity curve more than entry timing. Backtest results show expectancy improves when risk per trade is fixed.')
    expect(v.ok).toBe(true)
    expect(v.areas).toContain('trading')
  })

  it('keeps monetisation and AI product material', () => {
    expect(judgeMission('How solo founders price a micro SaaS',
      'Pricing and subscription revenue for a bootstrapped product. Getting the first paying customers matters more than churn early on.').ok).toBe(true)
    expect(judgeMission('Designing an agentic AI workflow',
      'An ai agent that plans, calls tools and checks its own work. Prompt engineering and the context window set the ceiling.').ok).toBe(true)
  })

  // "Reducing agent" is a chemistry article. One incidental word must not
  // qualify a page, or the same class of junk returns through a new door.
  it('will not qualify a page on one incidental mention', () => {
    const chemistry = judgeMission('Reducing agent - Wikipedia',
      'A reducing agent loses an electron in a redox reaction. Common examples include hydrogen and metals.')
    expect(chemistry.ok).toBe(false)
  })

  it('reports every area a page belongs to, densest first', () => {
    const scored = scoreAreas('Claude Code for trading research',
      'claude code helps with backtest and drawdown analysis for day trading strategies')
    const areas = scored.map((s) => s.area)
    expect(areas).toContain('claude_code')
    expect(areas).toContain('trading')
    // Both reach the title, so the denser body decides the order.
    expect(areas[0]).toBe('trading')
  })
})
