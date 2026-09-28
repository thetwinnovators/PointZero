// Trade insight generator — sends a day's trade data to Ollama and returns
// AI-generated "what it learned" and "adjustments" bullets.
// Results are cached per date in localStorage; today's entry re-generates
// after 60 minutes; past days are cached indefinitely (up to 90 days).

import { chatJson } from '../../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { saveLocal } from '../../lib/storage/saveLocal.js'

const CACHE_KEY = 'flow-trade.insights'

const PROTOCOL_LABEL = {
  failed_breakout_fade:  'BK Fade',
  pullback_continuation: 'PB Cont',
  vwap_reclaim:          'VWAP Rcl',
  vwap_failure:          'VWAP Fail',
  momentum_breakout:     'Mom BK',
  orb:                   'ORB',
  pattern_rejection:     'Pattern Rej',
}

function readCache() {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') } catch { return {} }
}

function writeCache(cache) {
  // A cache. Regenerable by definition, so a failed write costs one recompute.
  saveLocal(CACHE_KEY, cache)
}

function buildUserPrompt(date, dayTrades, allTrades) {
  const wins  = dayTrades.filter(t => t.outcome === 'target_hit').length
  const total = dayTrades.length
  const pl    = dayTrades.reduce((s, t) => s + t.pl, 0)

  // Strategy breakdown for the day
  const stratMap = {}
  dayTrades.forEach(t => {
    if (!t.protocol) return
    if (!stratMap[t.protocol]) stratMap[t.protocol] = { wins: 0, total: 0 }
    stratMap[t.protocol].total++
    if (t.outcome === 'target_hit') stratMap[t.protocol].wins++
  })
  const stratLine = Object.entries(stratMap)
    .map(([k, v]) => `${PROTOCOL_LABEL[k] ?? k} ${v.wins}/${v.total} (${Math.round(v.wins / v.total * 100)}%)`)
    .join(', ') || 'none'

  // Direction breakdown
  const dirMap = {}
  dayTrades.forEach(t => {
    const d = (t.dir ?? '').toUpperCase() || 'OTHER'
    if (!dirMap[d]) dirMap[d] = { wins: 0, total: 0 }
    dirMap[d].total++
    if (t.outcome === 'target_hit') dirMap[d].wins++
  })
  const dirLine = Object.entries(dirMap)
    .filter(([, v]) => v.total > 0)
    .map(([k, v]) => `${k} ${v.wins}/${v.total}`)
    .join(', ') || 'none'

  // Conviction breakdown
  const convMap = {}
  dayTrades.forEach(t => {
    if (t.score == null) return
    if (!convMap[t.score]) convMap[t.score] = { wins: 0, total: 0 }
    convMap[t.score].total++
    if (t.outcome === 'target_hit') convMap[t.score].wins++
  })
  const convLine = [5, 4, 3, 2, 1]
    .filter(s => convMap[s])
    .map(s => `${s}★ ${convMap[s].wins}/${convMap[s].total}`)
    .join(', ') || 'none'

  // 30-day aggregate (exclude today)
  const cutoff = new Date(date + 'T00:00:00')
  cutoff.setDate(cutoff.getDate() - 30)
  const hist = allTrades.filter(t => {
    const d = t.closedAt || t.openedAt
    if (!d) return false
    return new Date(d) >= cutoff && d.slice(0, 10) !== date
  })
  const hist30Map = {}
  hist.forEach(t => {
    if (!t.protocol) return
    if (!hist30Map[t.protocol]) hist30Map[t.protocol] = { wins: 0, total: 0, sumR: 0 }
    hist30Map[t.protocol].total++
    if (t.outcome === 'target_hit') { hist30Map[t.protocol].wins++; hist30Map[t.protocol].sumR += (t.realR ?? 0) }
    if (t.outcome === 'stopped') hist30Map[t.protocol].sumR += (t.realR ?? 0)
  })
  const hist30Line = Object.entries(hist30Map)
    .map(([k, v]) => {
      const avg = (v.sumR / v.total).toFixed(1)
      return `${PROTOCOL_LABEL[k] ?? k} ${v.wins}/${v.total} (${Math.round(v.wins / v.total * 100)}%, avg ${avg}R)`
    })
    .join('; ') || 'insufficient history'

  // Prior 3 days' AI recommendations (for feedback loop)
  const cache = readCache()
  const priorLines = []
  for (let i = 1; i <= 3; i++) {
    const d = new Date(date + 'T12:00:00')
    d.setDate(d.getDate() - i)
    const key = d.toLocaleDateString('en-CA')
    const prior = cache[key]
    if (prior?.adjustments?.length) {
      priorLines.push(`${key}: ${prior.adjustments.join('; ')}`)
    }
  }

  const todayStr = new Date().toLocaleDateString('en-CA')
  const tag = date === todayStr ? ' (session in progress)' : ''

  return [
    `Date: ${date}${tag}`,
    `Today: ${wins}/${total} hit target (${total > 0 ? Math.round(wins / total * 100) : 0}% win rate), net P&L: ${pl >= 0 ? '+' : ''}$${pl.toFixed(2)}`,
    `By strategy: ${stratLine}`,
    `By direction: ${dirLine}`,
    `By conviction: ${convLine}`,
    '',
    `30-day baseline (excluding today):`,
    hist30Line,
    ...(priorLines.length ? ['', 'Prior session recommendations:', ...priorLines] : []),
  ].join('\n')
}

// Returns { learned: string[], adjustments: string[], generatedAt: number }
// or null if Ollama is unavailable or disabled.
export async function getInsight(date, allTrades, opts = {}) {
  if (!OLLAMA_CONFIG.enabled) return null

  const cache    = readCache()
  const todayStr = new Date().toLocaleDateString('en-CA')
  const isToday  = date === todayStr
  const cached   = cache[date]

  // Return cached if valid — past days forever; today for 60 min
  if (cached?.learned && cached?.adjustments) {
    const age = Date.now() - (cached.generatedAt ?? 0)
    if (!isToday || age < 60 * 60 * 1000) return cached
  }

  const dayTrades = allTrades.filter(t => {
    const d = t.closedAt || t.openedAt
    return d && d.slice(0, 10) === date
  })
  if (!dayTrades.length) return null

  const messages = [
    {
      role: 'system',
      content:
        'You are a trading performance coach reviewing a paper-trading session. ' +
        'Return ONLY valid JSON — no markdown, no explanation, no preamble:\n' +
        '{"learned":["...","..."],"adjustments":["...","..."]}\n\n' +
        'Guidelines:\n' +
        '- learned: 2-3 specific observations drawn from today\'s numbers (patterns, calibration, what setup worked or failed and why the data suggests it)\n' +
        '- adjustments: 1-3 concrete next-session actions (name the specific strategy, conviction level, or direction; avoid generic phrases)\n' +
        '- If prior recommendations were made but performance did not improve, acknowledge it and suggest something different\n' +
        '- Each item 15-25 words. Direct. No filler.',
    },
    {
      role: 'user',
      content: buildUserPrompt(date, dayTrades, allTrades),
    },
  ]

  const raw = await chatJson(messages, { temperature: 0.25, signal: opts.signal })
  if (!raw) return null

  const learned     = Array.isArray(raw.learned)     ? raw.learned.filter(s => typeof s === 'string' && s.trim())     : []
  const adjustments = Array.isArray(raw.adjustments) ? raw.adjustments.filter(s => typeof s === 'string' && s.trim()) : []
  if (!learned.length && !adjustments.length) return null

  const insight = { learned, adjustments, generatedAt: Date.now() }

  // Persist and prune old entries
  cache[date] = insight
  const cutoff = new Date()
  cutoff.setDate(cutoff.getDate() - 90)
  const cutoffStr = cutoff.toLocaleDateString('en-CA')
  for (const k of Object.keys(cache)) { if (k < cutoffStr) delete cache[k] }
  writeCache(cache)

  return insight
}

export function getCachedInsight(date) {
  return readCache()[date] ?? null
}

export function clearInsight(date) {
  const cache = readCache()
  delete cache[date]
  writeCache(cache)
}
