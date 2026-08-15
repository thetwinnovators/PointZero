// daemon/src/producers/mission.ts
//
// What FlowAgent is allowed to keep.
//
// The other gates ask whether a page is readable, English, and about the query
// that fetched it. None of them asks whether it is about the WORK. So an
// on-query page could still be off-mission: "Building — Wikipedia" arrived on
// the word "building", "Pattern — Wikipedia" on "pattern", and a 2019 paper on
// diversity in software engineering on "software businesses". All three were
// real, English, substantial pages about nothing the user is trying to do.
//
// The priority areas below are the user's own, stated directly. A document has
// to land in at least one to be worth the shelf space.

export type MissionArea =
  | 'monetisation' | 'ai_product' | 'trading' | 'personal_finance'
  | 'entrepreneurship' | 'claude_code'

export const AREA_LABEL: Record<MissionArea, string> = {
  monetisation:     'Making money',
  ai_product:       'AI and AI products',
  trading:          'Trading and markets',
  personal_finance: 'Personal finance',
  entrepreneurship: 'Building and shipping',
  claude_code:      'Claude Code',
}

/** Terms chosen to be specific to their area. A word that also lives in
 *  everyday English — "agent" alone matches a chemistry article on reducing
 *  agents — is paired or qualified rather than trusted on its own. */
const AREA_TERMS: Record<MissionArea, string[]> = {
  monetisation: [
    'monetise', 'monetize', 'monetisation', 'monetization', 'revenue', 'pricing',
    'subscription', 'saas', 'paying customers', 'churn', 'mrr', 'arr',
    'business model', 'profit margin', 'income stream', 'side income',
    'freelance', 'consulting rate', 'sell a product', 'first customer',
  ],
  ai_product: [
    'llm', 'large language model', 'agentic', 'ai agent', 'prompt engineering',
    'inference', 'embedding', 'retrieval augmented', 'rag', 'fine-tune',
    'fine tuning', 'anthropic', 'openai', 'gpt-', 'transformer model',
    'machine learning', 'ai product', 'ai tool', 'ai workflow', 'context window',
  ],
  trading: [
    'trading', 'trader', 'backtest', 'expectancy', 'drawdown', 'win rate',
    'position sizing', 'risk per trade', 'stop loss', 'take profit',
    'breakout', 'mean reversion', 'momentum', 'volatility', 'intraday',
    'day trading', 'swing trading', 'market regime', 'candlestick', 'r-multiple',
    'equity curve', 'sharpe',
  ],
  personal_finance: [
    'budgeting', 'savings rate', 'personal finance', 'cash flow', 'expenses',
    'net worth', 'compound interest', 'index fund', 'portfolio allocation',
    'debt payoff', 'emergency fund', 'tax deduction', 'cut costs',
  ],
  entrepreneurship: [
    'startup', 'founder', 'bootstrapped', 'bootstrapping', 'mvp',
    'product-market fit', 'product market fit', 'indie hacker', 'side project',
    'solo founder', 'micro saas', 'go to market', 'customer discovery',
    'validate an idea', 'ship a product',
  ],
  claude_code: [
    'claude code', 'claude.ai', 'anthropic api', 'mcp server',
    'model context protocol', 'subagent', 'agent skills', 'slash command',
    'claude desktop', 'claude api', 'tool use',
  ],
}

export interface MissionVerdict {
  ok: boolean
  areas: MissionArea[]
  reason?: string
}

/**
 * Which priority areas a page touches, and how strongly. The title counts
 * double for the same reason it does in relevance scoring: a title carrying
 * the subject means the page is about it.
 */
export function scoreAreas(title: string, text: string): Array<{ area: MissionArea; hits: number; inTitle: number }> {
  const t = String(title ?? '').toLowerCase()
  const b = String(text ?? '').toLowerCase().slice(0, 30_000)
  const out: Array<{ area: MissionArea; hits: number; inTitle: number }> = []

  for (const [area, terms] of Object.entries(AREA_TERMS) as Array<[MissionArea, string[]]>) {
    let hits = 0, inTitle = 0
    for (const term of terms) {
      const inT = t.includes(term)
      if (inT) { inTitle++; hits++ }
      else if (b.includes(term)) hits++
    }
    if (hits > 0) out.push({ area, hits, inTitle })
  }
  return out.sort((a, b2) => (b2.inTitle - a.inTitle) || (b2.hits - a.hits))
}

/**
 * A page earns its place by hitting one area properly — two distinct terms, or
 * one that reaches the title. A single incidental mention in a long article is
 * not the subject of that article, which is what let a Wikipedia entry on
 * physical buildings through a moat-building query.
 */
export function judgeMission(title: string, text: string): MissionVerdict {
  const scored = scoreAreas(title, text)
  const strong = scored.filter((s) => s.hits >= 2 || s.inTitle >= 1)

  if (!strong.length) {
    const near = scored[0]
    return {
      ok: false,
      areas: [],
      reason: near
        ? `not about your priorities — only a passing mention of ${AREA_LABEL[near.area].toLowerCase()}`
        : 'not about any of your priority areas',
    }
  }
  return { ok: true, areas: strong.map((s) => s.area) }
}
