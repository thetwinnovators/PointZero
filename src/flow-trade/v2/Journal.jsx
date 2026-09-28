// src/flow-trade/v2/Journal.jsx
// §6.6 — Trade Journal — frozen theses, outcomes, hit-rate analytics
import { useState, useEffect } from 'react'
import { BookOpen, TrendingUp, TrendingDown, CalendarDays, List, X, Receipt } from 'lucide-react'
import { T, useT, ConvictionMeter, OutcomeChip, EmptyState, SectionLabel } from './ui.jsx'
import { useV2 } from './FlowTradeV2Context.jsx'
import { flowTradeApi } from '../api.js'
import { getInsight, getCachedInsight } from './tradeInsight.js'

// LEGACY short labels keyed by the "protocol" field old trades carry (the
// A–D "Protocol" taxonomy is retired; current strategy definitions come from
// the daemon's /flow-trade/strategy-defs). Kept only so historical journal
// rows still render a readable name — usage falls back to the raw setup key.
const LEGACY_PROTOCOL_LABEL = {
  failed_breakout_fade:  'BK Fade',
  pullback_continuation: 'PB Cont',
  vwap_reclaim:          'VWAP Rcl',
  vwap_failure:          'VWAP Fail',
  momentum_breakout:     'Mom BK',
  orb:                   'ORB',
}
const legacyLabel = key => (key ? (LEGACY_PROTOCOL_LABEL[key] ?? key.replace(/_/g, ' ')) : null)

const PATTERN_LABEL = {
  hammer:               'Hammer',
  shooting_star:        'Shooting Star',
  doji:                 'Doji',
  marubozu_bull:        'Marubozu Bull',
  marubozu_bear:        'Marubozu Bear',
  inside_bar_bull:      'Inside Bar ↑',
  inside_bar_bear:      'Inside Bar ↓',
  bullish_engulfing:    'Bull Engulf',
  bearish_engulfing:    'Bear Engulf',
  tweezer_bottom:       'Tweezer Bot',
  tweezer_top:          'Tweezer Top',
  morning_star:         'Morning Star',
  evening_star:         'Evening Star',
  three_white_soldiers: '3 White Sol',
  three_black_crows:    '3 Black Crows',
}

const LEVEL_LABEL = {
  pdh:        'PDH',
  pdl:        'PDL',
  pdc:        'PDC',
  vwap:       'VWAP',
  orh:        'ORH',
  orl:        'ORL',
  swing_high: 'Swing Hi',
  swing_low:  'Swing Lo',
}
// Full names for the strategy filter dropdown (same legacy "protocol" keys the
// journal rows carry — see LEGACY_PROTOCOL_LABEL above).
const LEGACY_PROTOCOL_FULL = {
  failed_breakout_fade:  'Failed Breakout Fade',
  pullback_continuation: 'Pullback Continuation',
  vwap_reclaim:          'VWAP Reclaim',
  vwap_failure:          'VWAP Failure',
  momentum_breakout:     'Momentum Breakout',
  orb:                   'Opening Range Breakout',
}

// ── Today's plain-English recap ───────────────────────────────────────────────
function DayRecap({ trades, T, date }) {
  const todayStr   = new Date().toLocaleDateString('en-CA')
  const targetDate = date ?? todayStr
  const isToday    = targetDate === todayStr
  const recapLabel = isToday
    ? "Today's recap"
    : new Date(targetDate + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' recap'

  const todayTrades = trades.filter(t => {
    const d = t.closedAt || t.openedAt
    return d && d.slice(0, 10) === targetDate
  })

  // ── AI insight state — hooks must come before any early return ───────────────
  const [aiInsight, setAiInsight] = useState(() => getCachedInsight(targetDate))
  const [aiLoading, setAiLoading] = useState(false)

  useEffect(() => {
    const cached = getCachedInsight(targetDate)
    setAiInsight(cached)
    if (!todayTrades.length) { setAiLoading(false); return }

    // Use cache if still fresh (past days: forever; today: 60 min)
    if (cached) {
      const age = Date.now() - (cached.generatedAt ?? 0)
      if (!isToday || age < 60 * 60 * 1000) { setAiLoading(false); return }
    }

    const ctrl = new AbortController()
    setAiLoading(true)
    getInsight(targetDate, trades, { signal: ctrl.signal })
      .then(result => { if (!ctrl.signal.aborted) { setAiInsight(result); setAiLoading(false) } })
      .catch(() => { if (!ctrl.signal.aborted) setAiLoading(false) })
    return () => ctrl.abort()
  }, [targetDate]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!todayTrades.length) {
    return (
      <div className="rounded-lg p-4" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
        <SectionLabel>{recapLabel}</SectionLabel>
        <p style={{ fontSize: 12, color: T.fgTertiary, margin: 0 }}>No trades closed {isToday ? 'today' : 'on this day'} yet.</p>
      </div>
    )
  }

  // ── Deterministic top section — always shown ─────────────────────────────────
  const totalPL = todayTrades.reduce((s, t) => s + t.pl, 0)
  const wins    = todayTrades.filter(t => t.outcome === 'target_hit').length
  const total   = todayTrades.length
  const rate    = wins / total

  const stratMap = {}
  todayTrades.forEach(t => {
    if (!t.protocol) return
    if (!stratMap[t.protocol]) stratMap[t.protocol] = { wins: 0, total: 0, pl: 0 }
    stratMap[t.protocol].total++
    if (t.outcome === 'target_hit') stratMap[t.protocol].wins++
    stratMap[t.protocol].pl += t.pl
  })
  const strats = Object.entries(stratMap)
    .map(([k, v]) => ({ key: k, ...v, rate: v.wins / v.total }))
    .sort((a, b) => b.rate - a.rate)

  const lines = []
  if (rate >= 0.6)       lines.push({ tone: 'good',    text: `Strong session — ${wins} of ${total} setup${total > 1 ? 's' : ''} hit target (${Math.round(rate * 100)}% win rate).` })
  else if (rate >= 0.4)  lines.push({ tone: 'neutral', text: `Mixed session — ${wins} win${wins !== 1 ? 's' : ''} in ${total} trade${total > 1 ? 's' : ''}.` })
  else                   lines.push({ tone: 'bad',     text: `Difficult session — only ${wins} of ${total} setup${total > 1 ? 's' : ''} hit target.` })
  if (Math.abs(totalPL) >= 0.01)
    lines.push({ tone: totalPL >= 0 ? 'good' : 'bad', text: `Net P&L: ${totalPL >= 0 ? '+' : ''}$${totalPL.toFixed(2)} today.` })
  const best = strats[0]
  if (best && best.rate === 1 && best.total >= 2)
    lines.push({ tone: 'good', text: `${legacyLabel(best.key)} went ${best.wins}/${best.total} — this setup is in sync with today's tape.` })
  else if (best && best.rate >= 0.67 && best.total >= 3)
    lines.push({ tone: 'good', text: `${legacyLabel(best.key)} led the day at ${Math.round(best.rate * 100)}% (${best.wins}/${best.total}).` })
  const worst = strats[strats.length - 1]
  if (worst && worst !== best && worst.rate === 0 && worst.total >= 2)
    lines.push({ tone: 'bad', text: `${legacyLabel(worst.key)} went 0/${worst.total} — avoid this setup until conditions improve.` })
  const highConvLoss = todayTrades.filter(t => t.score >= 4 && t.outcome !== 'target_hit').length
  const lowConvWins  = todayTrades.filter(t => t.score != null && t.score <= 2 && t.outcome === 'target_hit').length
  if (highConvLoss >= 2)  lines.push({ tone: 'bad',     text: `${highConvLoss} high-confirmation setups stopped out — consider whether market structure shifted.` })
  else if (lowConvWins >= 2) lines.push({ tone: 'neutral', text: `${lowConvWins} low-scoring trades won today — lucky edge or evolving setup worth tracking.` })

  // ── Hardcoded fallback (used only when Ollama is offline) ───────────────────
  const fallbackLearned = []
  const dirMap = {}
  todayTrades.forEach(t => {
    const d = (t.dir ?? '').toUpperCase() || 'OTHER'
    if (!dirMap[d]) dirMap[d] = { wins: 0, total: 0 }
    dirMap[d].total++
    if (t.outcome === 'target_hit') dirMap[d].wins++
  })
  const longRate  = dirMap.LONG?.total  >= 2 ? dirMap.LONG.wins  / dirMap.LONG.total  : null
  const shortRate = dirMap.SHORT?.total >= 2 ? dirMap.SHORT.wins / dirMap.SHORT.total : null
  if (longRate !== null && shortRate !== null && Math.abs(longRate - shortRate) >= 0.3) {
    const better = longRate > shortRate ? 'long' : 'short'
    fallbackLearned.push({ tone: 'neutral', text: `${better.charAt(0).toUpperCase() + better.slice(1)}-side outperformed ${better === 'long' ? 'short' : 'long'}-side — tape had a directional bias.` })
  }
  const hcTrades = todayTrades.filter(t => t.score >= 4)
  const lcTrades = todayTrades.filter(t => t.score != null && t.score <= 3)
  const hcRate   = hcTrades.length >= 2 ? hcTrades.filter(t => t.outcome === 'target_hit').length / hcTrades.length : null
  const lcRate   = lcTrades.length >= 2 ? lcTrades.filter(t => t.outcome  === 'target_hit').length / lcTrades.length : null
  if (hcRate !== null && lcRate !== null) {
    if      (hcRate > lcRate + 0.2) fallbackLearned.push({ tone: 'good', text: `Confirmation score calibrated — ${Math.round(hcRate*100)}% on high-rated vs ${Math.round(lcRate*100)}% on lower-rated.` })
    else if (hcRate < lcRate - 0.2) fallbackLearned.push({ tone: 'bad',  text: `High-scoring signals underperformed — the confirmation filter may be misaligned with current tape.` })
  }
  const failingStrats = strats.filter(s => s.rate === 0 && s.total >= 2)
  if (failingStrats.length > 0)
    fallbackLearned.push({ tone: 'bad', text: `${failingStrats.map(s => legacyLabel(s.key)).join(' and ')} had 0 wins — market structure is rejecting this setup.` })
  else if (strats.length >= 2 && strats[0].rate >= 0.67 && strats[0].total >= 2)
    fallbackLearned.push({ tone: 'good', text: `${legacyLabel(strats[0].key)} is the edge today at ${Math.round(strats[0].rate*100)}%.` })

  const fallbackAdjustments = []
  if (failingStrats.length > 0)
    fallbackAdjustments.push({ tone: 'neutral', text: `Shadow ${failingStrats.map(s => legacyLabel(s.key)).join(' & ')} — no live exposure until win rate recovers.` })
  if (longRate !== null && shortRate !== null && Math.abs(longRate - shortRate) >= 0.4)
    fallbackAdjustments.push({ tone: 'neutral', text: `Deprioritise ${longRate < shortRate ? 'long' : 'short'}-side entries until directional bias resolves.` })
  if (fallbackAdjustments.length === 0)
    fallbackAdjustments.push(rate >= 0.5
      ? { tone: 'good',    text: `No parameter changes — strategy and sizing within expected range.` }
      : { tone: 'neutral', text: `Reduce exposure — shadow-only until two consecutive wins.` })

  // ── Source selection — AI when available, fallback otherwise ─────────────────
  const shownLearned     = aiInsight ? aiInsight.learned.map(t => ({ tone: 'ai', text: t }))     : fallbackLearned
  const shownAdjustments = aiInsight ? aiInsight.adjustments.map(t => ({ tone: 'ai', text: t })) : fallbackAdjustments
  const aiPowered        = !!aiInsight

  const DOT = { good: '#2dd4bf', bad: '#f87171', neutral: 'rgba(255,255,255,0.38)', ai: '#818cf8' }

  function BulletList({ items }) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {items.map((l, i) => (
          <div key={i} style={{ display: 'flex', gap: 7, alignItems: 'flex-start' }}>
            <span style={{ width: 5, height: 5, borderRadius: '50%', background: DOT[l.tone] ?? DOT.neutral, flexShrink: 0, marginTop: 4 }} />
            <span style={{ fontSize: 12, color: T.fgSecondary, lineHeight: 1.55 }}>{l.text}</span>
          </div>
        ))}
      </div>
    )
  }

  function SubLabel({ children, ai }) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 6 }}>
        <span style={{ fontSize: 9, fontWeight: 600, letterSpacing: '0.08em', color: 'rgba(255,255,255,0.22)', textTransform: 'uppercase' }}>{children}</span>
        {ai && (
          <span style={{ fontSize: 8, fontWeight: 600, letterSpacing: '0.06em', color: '#818cf8', background: 'rgba(129,140,248,0.1)', border: '0.5px solid rgba(129,140,248,0.22)', borderRadius: 3, padding: '1px 5px', textTransform: 'uppercase' }}>
            Flow AI
          </span>
        )}
      </div>
    )
  }

  return (
    <div className="rounded-lg p-4" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
      <SectionLabel>{recapLabel}</SectionLabel>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <BulletList items={lines} />

        <div>
          <SubLabel ai={aiPowered}>What it learned</SubLabel>
          {aiLoading && !aiInsight
            ? <span style={{ fontSize: 11, color: 'rgba(129,140,248,0.6)', fontStyle: 'italic' }}>Analysing with Flow AI…</span>
            : <BulletList items={shownLearned} />}
        </div>

        <div>
          <SubLabel ai={aiPowered}>Adjustments</SubLabel>
          {aiLoading && !aiInsight
            ? <span style={{ fontSize: 11, color: 'rgba(129,140,248,0.6)', fontStyle: 'italic' }}>Analysing with Flow AI…</span>
            : <BulletList items={shownAdjustments} />}
        </div>
      </div>
    </div>
  )
}

// ── Analytics: hit-rate charts stacked vertically ─────────────────────────────
function Analytics({ trades, date }) {
  const T = useT()
  const [sigAnalytics, setSigAnalytics] = useState(null)

  useEffect(() => {
    flowTradeApi.getSignalAnalytics().then(setSigAnalytics).catch(() => {})
  }, [])

  // Filter to selected day; fall back to today if no date given
  const todayStr   = new Date().toLocaleDateString('en-CA')
  const targetDate = date ?? todayStr
  const dayTrades  = trades.filter(t => {
    const d = t.closedAt || t.openedAt
    return d && d.slice(0, 10) === targetDate
  })

  const byProtocol = {}
  dayTrades.forEach(t => {
    if (!t.protocol) return
    if (!byProtocol[t.protocol]) byProtocol[t.protocol] = { total: 0, hits: 0, sumR: 0 }
    byProtocol[t.protocol].total++
    if (t.outcome === 'target_hit') { byProtocol[t.protocol].hits++; byProtocol[t.protocol].sumR += (t.realR ?? 0) }
    if (t.outcome === 'stopped')     byProtocol[t.protocol].sumR += (t.realR ?? 0)
  })

  const byScore = {}
  dayTrades.forEach(t => {
    if (t.score == null) return
    if (!byScore[t.score]) byScore[t.score] = { total: 0, hits: 0 }
    byScore[t.score].total++
    if (t.outcome === 'target_hit') byScore[t.score].hits++
  })

  function HitBar({ label, hits, total, labelWidth = 72, showR = false, r }) {
    const rate = total > 0 ? hits / total : 0
    const barColor = rate >= 0.6 ? T.success : rate >= 0.4 ? T.warning : T.danger
    return (
      <div className="flex items-center gap-2">
        <span style={{ fontSize: 11, fontWeight: 500, color: T.fgSecondary, width: labelWidth, flexShrink: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {label}
        </span>
        <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
          <div className="h-full rounded-full" style={{ width: `${rate * 100}%`, background: barColor }} />
        </div>
        <span style={{ fontSize: 11, fontFamily: 'monospace', color: T.fgSecondary, width: 38, textAlign: 'right', flexShrink: 0 }}>
          {hits}/{total}
        </span>
        <span style={{ fontSize: 11, color: T.fgSecondary, width: 36, textAlign: 'right', flexShrink: 0 }}>
          {(rate * 100).toFixed(0)}%
        </span>
        {showR && r != null && (
          <span style={{ fontSize: 11, color: parseFloat(r) > 0 ? T.success : T.danger, width: 36, textAlign: 'right', flexShrink: 0 }}>
            {parseFloat(r) > 0 ? '+' : ''}{r}R
          </span>
        )}
      </div>
    )
  }

  const noDay = dayTrades.length === 0 && Object.keys(byProtocol).length === 0

  return (
    <div className="flex flex-col gap-4">
      {/* By strategy */}
      <div className="rounded-lg p-4" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
        <SectionLabel>Hit rate by strategy</SectionLabel>
        {noDay
          ? <p style={{ fontSize: 11, color: T.fgTertiary, margin: 0 }}>No closed trades for this day.</p>
          : <div className="space-y-2">
              {Object.entries(byProtocol).sort(([a],[b]) => a.localeCompare(b)).map(([proto, stats]) => {
                const exp = stats.total > 0 ? (stats.sumR / stats.total).toFixed(1) : null
                return (
                  <HitBar
                    key={proto}
                    label={legacyLabel(proto)}
                    hits={stats.hits} total={stats.total}
                    labelWidth={72} showR r={exp}
                  />
                )
              })}
            </div>
        }
      </div>

      {/* By confirmation score (legacy trades: stored conviction score) */}
      <div className="rounded-lg p-4" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
        <SectionLabel>Hit rate by confirmation score</SectionLabel>
        {noDay
          ? <p style={{ fontSize: 11, color: T.fgTertiary, margin: 0 }}>No closed trades for this day.</p>
          : <div className="space-y-2">
              {[5,4,3,2,1].map(score => {
                const s = byScore[score]
                if (!s) return null
                return (
                  <div key={score} className="flex items-center gap-2">
                    <div style={{ flexShrink: 0, width: 72 }}>
                      <ConvictionMeter value={score} size="sm" />
                    </div>
                    <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
                      <div className="h-full rounded-full" style={{ width: `${(s.hits/s.total)*100}%`, background: s.hits/s.total >= 0.6 ? T.success : s.hits/s.total >= 0.4 ? T.warning : T.danger }} />
                    </div>
                    <span style={{ fontSize: 11, fontFamily: 'monospace', color: T.fgSecondary, width: 38, textAlign: 'right', flexShrink: 0 }}>{s.hits}/{s.total}</span>
                    <span style={{ fontSize: 11, color: T.fgSecondary, width: 36, textAlign: 'right', flexShrink: 0 }}>{((s.hits/s.total)*100).toFixed(0)}%</span>
                  </div>
                )
              })}
            </div>
        }
      </div>

      {/* Pattern win rate — all time, from signal analytics endpoint */}
      {sigAnalytics?.byPattern?.length > 0 && (
        <div className="rounded-lg p-4" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
          <SectionLabel>Pattern win rate · all time</SectionLabel>
          <div className="space-y-2">
            {sigAnalytics.byPattern.map(({ key, total, wins }) => (
              <HitBar key={key} label={PATTERN_LABEL[key] ?? key} hits={wins} total={total} labelWidth={88} />
            ))}
          </div>
        </div>
      )}

      {/* Level win rate — all time */}
      {sigAnalytics?.byLevel?.length > 0 && (
        <div className="rounded-lg p-4" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
          <SectionLabel>Level win rate · all time</SectionLabel>
          <div className="space-y-2">
            {sigAnalytics.byLevel.map(({ key, total, wins }) => (
              <HitBar key={key} label={LEVEL_LABEL[key] ?? key} hits={wins} total={total} labelWidth={68} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Monthly calendar view ─────────────────────────────────────────────────────
const CAL_MONTHS = Array.from({ length: 6 }, (_, i) => {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() - i)
  return {
    year:  d.getFullYear(),
    month: d.getMonth(),
    label: d.toLocaleString('en-US', { month: 'long', year: 'numeric' }),
  }
})

// ── Day receipt — chronological fill ledger from Alpaca's books ───────────────
// Compact two-line rows: designed for the 280px analytics sidebar.
function DayReceipt({ date, onClose }) {
  const T = useT()
  const { risk, journal = [] } = useV2()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let alive = true
    setData(null); setError(null)
    flowTradeApi.getDayAudit(date)
      .then(d => { if (alive) setData(d) })
      .catch(e => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [date])

  // Shadow work for this day — what the gated strategies did without capital.
  // false = loaded, nothing to show (older daemon or a truly quiet day).
  const [shadow, setShadow] = useState(false)
  useEffect(() => {
    let alive = true
    setShadow(false)
    flowTradeApi.getShadowDays(date.slice(0, 7))
      .then(r => { if (alive) setShadow(r?.days?.[date] ?? false) })
      .catch(() => { if (alive) setShadow(false) })
    return () => { alive = false }
  }, [date])

  const isToday  = date === new Date().toLocaleDateString('en-CA')
  const fmtTime  = iso => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
  const fmtQty   = q => Number.isInteger(q) ? q : parseFloat(q.toFixed(4))
  const dayLabel = new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  const totalPos = (data?.totalRealized ?? 0) >= 0

  // Local-journal total for the same day — surfaced when it disagrees so
  // recording gaps are visible instead of silently confusing.
  const localTrades = journal.filter(t => new Date(t.closedAt ?? t.openedAt).toLocaleDateString('en-CA') === date)
  const localDayPL  = localTrades.length > 0 ? localTrades.reduce((s, t) => s + (t.pl ?? 0), 0) : null

  return (
    <div className="rounded-lg overflow-hidden" style={{ border: `0.5px solid ${T.borderDefault}`, background: T.bgSecondary }}>
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2.5" style={{ borderBottom: `0.5px solid ${T.borderDefault}` }}>
        <div className="flex items-center gap-1.5 min-w-0">
          <Receipt size={12} style={{ color: T.fgTertiary, flexShrink: 0 }} />
          <span style={{ fontSize: 11, fontWeight: 600, color: T.fgSecondary, whiteSpace: 'nowrap' }}>Day receipt — {dayLabel}</span>
        </div>
        <button aria-label="Close"
          onClick={onClose}
          style={{ background: 'transparent', border: 'none', padding: 2, lineHeight: 0, color: T.fgTertiary, cursor: 'pointer', flexShrink: 0 }}
        >
          <X size={12} />
        </button>
      </div>
      <div className="px-3 py-1" style={{ fontSize: 9, color: T.fgTertiary, borderBottom: `0.5px solid ${T.borderDefault}` }}>
        From Alpaca fill records — each close priced against its true entry
      </div>

      {/* Body */}
      {error && (
        <div className="px-3 py-3" style={{ fontSize: 11, color: T.danger }}>Could not load fills: {error}</div>
      )}
      {!error && !data && (
        <div className="px-3 py-3" style={{ fontSize: 11, color: T.fgTertiary }}>Loading fills…</div>
      )}
      {data && data.rows.length === 0 && (
        <div className="px-3 py-3" style={{ fontSize: 11, color: T.fgTertiary }}>No fills on this day.</div>
      )}
      {data && data.rows.length > 0 && (
        <>
          {/* Ledger rows — time/action/P&L over symbol/fill */}
          <div style={{ maxHeight: 340, overflowY: 'auto' }}>
            {data.rows.map((r, i) => {
              const opening = r.realized == null
              const buySide = r.action.startsWith('BUY') || r.action.startsWith('COVER')
              return (
                <div
                  key={i}
                  className="px-3 py-2"
                  style={{ borderBottom: i < data.rows.length - 1 ? `0.5px solid ${T.borderDefault}` : 'none' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 min-w-0">
                      <span style={{ fontSize: 10, fontFamily: 'monospace', color: T.fgTertiary, flexShrink: 0 }}>{fmtTime(r.time)}</span>
                      <span style={{ fontSize: 10, fontWeight: 700, color: buySide ? T.long : T.short, whiteSpace: 'nowrap' }}>{r.action}</span>
                    </span>
                    <span style={{ fontSize: 11, fontFamily: 'monospace', fontWeight: 600, flexShrink: 0, color: opening ? T.fgTertiary : r.realized >= 0 ? T.success : T.danger }}>
                      {opening ? '—' : `${r.realized >= 0 ? '+' : ''}$${r.realized.toFixed(2)}`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <span style={{ fontSize: 11, fontFamily: 'monospace', fontWeight: 600, color: T.fgPrimary }}>{r.symbol}</span>
                    <span style={{ fontSize: 10, fontFamily: 'monospace', color: T.fgTertiary }}>{fmtQty(r.qty)} sh @ ${r.price.toFixed(2)}</span>
                  </div>
                </div>
              )
            })}
          </div>
          {/* Totals */}
          <div className="px-3 py-2.5" style={{ borderTop: `0.5px solid ${T.borderDefault}`, background: T.bgTertiary }}>
            <div className="flex items-center justify-between gap-2">
              <span style={{ fontSize: 10, fontWeight: 600, color: T.fgSecondary, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Realized from trades</span>
              <span style={{ fontSize: 13, fontFamily: 'monospace', fontWeight: 700, color: totalPos ? T.success : T.danger }}>
                {totalPos ? '+' : ''}${data.totalRealized.toFixed(2)}
              </span>
            </div>
            {localDayPL != null && Math.abs(localDayPL - data.totalRealized) > 0.01 && (
              <div className="flex items-center justify-between gap-2 mt-1.5">
                <span style={{ fontSize: 9, color: T.fgTertiary }}>Local journal (can have recording gaps)</span>
                <span style={{ fontSize: 10, fontFamily: 'monospace', fontWeight: 600, color: localDayPL >= 0 ? T.success : T.danger }}>
                  {localDayPL >= 0 ? '+' : ''}${localDayPL.toFixed(2)}
                </span>
              </div>
            )}
            {isToday && risk && (
              <div className="flex items-center justify-between gap-2 mt-1.5">
                <span style={{ fontSize: 9, color: T.fgTertiary }}>Account day move (incl. overnight drift)</span>
                <span style={{ fontSize: 10, fontFamily: 'monospace', fontWeight: 600, color: risk.dailyPL >= 0 ? T.success : T.danger }}>
                  {risk.dailyPL >= 0 ? '+' : ''}${risk.dailyPL.toFixed(2)}
                </span>
              </div>
            )}
          </div>
        </>
      )}

      {/* Shadow work — the day's second ledger. Losses here cost nothing;
          they are the evidence that kept (or will re-open) the capital gates. */}
      {shadow && shadow.n > 0 && (
        <div className="px-3 py-2.5" style={{ borderTop: `0.5px solid ${T.borderDefault}` }}>
          <div className="flex items-center justify-between gap-2">
            <span style={{ fontSize: 10, fontWeight: 600, color: T.fgSecondary, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Shadow work — no capital</span>
            <span style={{ fontSize: 11, fontFamily: 'monospace', fontWeight: 700, color: shadow.netR >= 0 ? T.success : T.danger }}>
              {shadow.netR >= 0 ? '+' : ''}{shadow.netR.toFixed(1)}R
            </span>
          </div>
          <div style={{ fontSize: 9, color: T.fgTertiary, marginTop: 3, lineHeight: 1.5 }}>
            {shadow.n} paper trade{shadow.n !== 1 ? 's' : ''} · {shadow.wins}W / {shadow.losses}L — what the gated strategies
            would have done. These losses cost nothing and feed the evidence loop.
          </div>
          {Object.entries(shadow.bySetup ?? {})
            .sort((a, b) => b[1].n - a[1].n)
            .map(([setup, s]) => (
              <div key={setup} className="flex items-center justify-between gap-2 mt-1">
                <span style={{ fontSize: 10, color: T.fgTertiary }}>{setup.replace(/_/g, ' ')}</span>
                <span style={{ fontSize: 10, fontFamily: 'monospace', color: s.netR >= 0 ? T.success : T.danger }}>
                  {s.n} · {s.netR >= 0 ? '+' : ''}{s.netR.toFixed(1)}R
                </span>
              </div>
            ))}
        </div>
      )}
    </div>
  )
}

function CalendarView({ trades, onSelectDay, selectedDay }) {
  const T = useT()
  const { risk } = useV2()
  const now = new Date()
  const [viewYear,  setViewYear]  = useState(now.getFullYear())
  const [viewMonth, setViewMonth] = useState(now.getMonth())

  // Fill-based per-day P&L from Alpaca — same source as the day receipt, so
  // calendar cells and receipts match by construction. Falls back to the
  // local journal while loading or if the daemon is unreachable.
  const [fillDays, setFillDays] = useState(null)
  useEffect(() => {
    let alive = true
    setFillDays(null)
    flowTradeApi.getMonthAudit(`${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`)
      .then(r => { if (alive) setFillDays(r?.days ?? {}) })
      .catch(() => { if (alive) setFillDays(null) })
    return () => { alive = false }
  }, [viewYear, viewMonth])

  // Shadow work per day — a quiet day with 24 shadow resolutions is the
  // opposite story from a day where nothing fired; the muted line keeps the
  // two distinguishable at a glance. Missing on older daemons → line hidden.
  const [shadowDays, setShadowDays] = useState(null)
  useEffect(() => {
    let alive = true
    setShadowDays(null)
    flowTradeApi.getShadowDays(`${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`)
      .then(r => { if (alive) setShadowDays(r?.days ?? {}) })
      .catch(() => { if (alive) setShadowDays(null) })
    return () => { alive = false }
  }, [viewYear, viewMonth])

  const firstDay    = new Date(viewYear, viewMonth, 1).getDay()
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()

  // Local-journal fallback aggregation
  const dayMap = {}
  let localTotalPL    = 0
  let localTradeCount = 0
  trades.forEach(t => {
    // Group by close date (when P&L was realised); fall back to open date
    const d = new Date(t.closedAt ?? t.openedAt)
    if (d.getFullYear() === viewYear && d.getMonth() === viewMonth) {
      const key = d.getDate()
      if (!dayMap[key]) dayMap[key] = { pl: 0, count: 0 }
      dayMap[key].pl    += t.pl
      dayMap[key].count++
      localTotalPL    += t.pl
      localTradeCount++
    }
  })

  // Prefer fill truth when loaded
  const usingFills = fillDays != null
  const isViewingCurrentMonth = viewYear === now.getFullYear() && viewMonth === now.getMonth()
  const todayDate = now.getDate()

  // For today: patch the stale fill value with the LIVE REALIZED figure
  // (daily_risk.realized_pnl — the same book as every other cell). NOT
  // risk.dailyPL: that includes unrealized marks on open positions, which
  // put phantom P&L into a realized-only calendar — 2026-07-26, the weekend
  // marks on three carried shorts (−$431.51) made July read −$733.56 while
  // its cells summed −$302.05.
  const todayKey = isViewingCurrentMonth
    ? `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(todayDate).padStart(2, '0')}`
    : null
  const todayFd = todayKey && fillDays ? fillDays[todayKey] : null
  const liveTodayPL = isViewingCurrentMonth && risk?.riskLoaded ? risk.breakerRealizedPL : null

  const monthTotalPL = usingFills
    ? Object.values(fillDays).reduce((s, d) => s + d.realized, 0)
      - (todayFd?.realized ?? 0) + (liveTodayPL ?? todayFd?.realized ?? 0)
    : localTotalPL
  const monthTradeCount = usingFills
    ? Object.values(fillDays).reduce((s, d) => s + d.closes, 0)
    : localTradeCount
  const dataForDay = (day) => {
    const isToday = isViewingCurrentMonth && day === todayDate
    if (usingFills) {
      const fd = fillDays[`${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`]
      if (isToday && liveTodayPL != null) {
        const count = fd?.closes ?? 0
        return count > 0 ? { pl: liveTodayPL, count } : null
      }
      return fd && fd.closes > 0 ? { pl: fd.realized, count: fd.closes } : null
    }
    return dayMap[day] ?? null
  }

  const plPos       = monthTotalPL >= 0
  const monthLabel  = CAL_MONTHS.find(m => m.year === viewYear && m.month === viewMonth)?.label
    ?? new Date(viewYear, viewMonth, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

  const WEEKDAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']

  // Build grid cells: blank leading cells + month days
  const cells = []
  for (let i = 0; i < firstDay; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(d)
  while (cells.length % 7 !== 0) cells.push(null)

  return (
    <div>
      {/* Month header */}
      <div className="flex items-center justify-between mb-4">
        {/* Left: month name + total P&L */}
        <div className="flex items-center gap-3">
          <span style={{ fontSize: 14, fontWeight: 500, color: T.fgPrimary }}>{monthLabel}</span>
          {monthTradeCount > 0 && (
            <span style={{ fontSize: 14, fontFamily: 'monospace', fontWeight: 600, color: plPos ? T.success : T.danger }}>
              {plPos ? '+' : ''}${monthTotalPL.toFixed(2)}
            </span>
          )}
        </div>
        {/* Right: trade count + month dropdown */}
        <div className="flex items-center gap-3">
          <span style={{ fontSize: 11, color: T.fgTertiary }}>
            {monthTradeCount} close{monthTradeCount !== 1 ? 's' : ''}{usingFills ? '' : ' (local)'}
          </span>
          <select
            value={`${viewYear}-${viewMonth}`}
            onChange={e => {
              const [y, m] = e.target.value.split('-').map(Number)
              setViewYear(y); setViewMonth(m)
            }}
            style={{
              fontSize: 11, color: T.fgSecondary,
              background: T.bgTertiary,
              border: `0.5px solid ${T.borderDefault}`,
              borderRadius: 6, padding: '4px 8px',
              cursor: 'pointer', outline: 'none',
            }}
          >
            {CAL_MONTHS.map(opt => (
              <option key={`${opt.year}-${opt.month}`} value={`${opt.year}-${opt.month}`}
                style={{ background: '#1a1c22', color: 'rgba(255,255,255,0.85)' }}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Weekday labels */}
      <div className="grid grid-cols-7 gap-1.5 mb-1.5">
        {WEEKDAYS.map(d => (
          <div key={d} className="text-center" style={{ fontSize: 11, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em', padding: '3px 0' }}>
            {d}
          </div>
        ))}
      </div>

      {/* Day grid */}
      <div className="grid grid-cols-7 gap-1.5">
        {cells.map((day, i) => {
          if (!day) {
            return <div key={`blank-${i}`} style={{ minHeight: 72 }} />
          }
          const data = dataForDay(day)
          const isToday    = day === now.getDate() && viewYear === now.getFullYear() && viewMonth === now.getMonth()
          const dayKey     = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
          const isSelected = selectedDay === dayKey
          const plPos      = data && data.pl >= 0

          return (
            <div
              key={day}
              className="rounded-lg flex flex-col p-2"
              onClick={() => onSelectDay?.(dayKey)}
              title="Open day receipt"
              style={{
                minHeight: 72,
                cursor: 'pointer',
                background: isToday ? 'rgba(99,102,241,0.08)' : data ? (plPos ? 'rgba(45,212,191,0.05)' : 'rgba(248,113,113,0.05)') : T.bgSecondary,
                border: isSelected
                  ? '2px solid rgba(255,255,255,0.85)'
                  : `0.5px solid ${isToday ? 'rgba(99,102,241,0.35)' : data ? (plPos ? 'rgba(45,212,191,0.22)' : 'rgba(248,113,113,0.22)') : T.borderDefault}`,
              }}
            >
              <span style={{ fontSize: 12, fontWeight: isToday ? 600 : 400, color: isToday ? '#818cf8' : T.fgSecondary }}>
                {day}
              </span>
              {data && (
                <>
                  <span style={{ fontSize: 13, fontFamily: 'monospace', fontWeight: 600, color: plPos ? T.success : T.danger, marginTop: 4 }}>
                    {plPos ? '+' : '-'}${Math.abs(data.pl).toFixed(2)}
                  </span>
                  <span style={{ fontSize: 11, color: T.fgTertiary, marginTop: 2 }}>
                    {data.count} close{data.count !== 1 ? 's' : ''}
                  </span>
                </>
              )}
              {(() => {
                const sd = shadowDays?.[dayKey]
                if (!sd || sd.n === 0) return null
                return (
                  <span style={{ fontSize: 9.5, fontFamily: 'monospace', color: T.fgTertiary, marginTop: data ? 2 : 4 }}>
                    {sd.n} shadow{sd.n !== 1 ? 's' : ''} · {sd.netR >= 0 ? '+' : ''}{sd.netR.toFixed(1)}R
                  </span>
                )
              })()}
            </div>
          )
        })}
      </div>

      {/* Legend */}
      <div className="flex items-center gap-4 mt-3">
        <div className="flex items-center gap-1.5">
          <div className="w-2 h-2 rounded-sm" style={{ background: 'rgba(45,212,191,0.22)' }} />
          <span style={{ fontSize: 11, color: T.fgTertiary }}>Profitable day</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-2 h-2 rounded-sm" style={{ background: 'rgba(248,113,113,0.22)' }} />
          <span style={{ fontSize: 11, color: T.fgTertiary }}>Loss day</span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="w-2 h-2 rounded-sm" style={{ background: 'rgba(99,102,241,0.20)', border: '0.5px solid rgba(99,102,241,0.35)' }} />
          <span style={{ fontSize: 11, color: T.fgTertiary }}>Today</span>
        </div>
        <span style={{ fontSize: 11, color: T.fgTertiary }}>
          Muted line = shadow work (no capital moved — gated strategies still measured)
        </span>
      </div>
    </div>
  )
}

// ── Journal row in the trade table ────────────────────────────────────────────
function JournalRow({ trade }) {
  const T = useT()
  const isLong     = trade.dir === 'long'
  const dirColor   = isLong ? T.long : T.short
  const Icon       = isLong ? TrendingUp : TrendingDown
  const plPositive = trade.pl >= 0
  const openDate   = new Date(trade.openedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return (
    <tr style={{ borderBottom: `0.5px solid ${T.borderDefault}` }}>
      <td className="py-3 px-4">
        <div className="flex items-center gap-1.5">
          <span style={{ fontSize: 14, fontWeight: 600, fontFamily: 'monospace', color: T.fgPrimary }}>{trade.symbol}</span>
          <Icon size={11} style={{ color: dirColor, flexShrink: 0 }} />
        </div>
      </td>
      <td className="py-3 px-4">
        <span style={{ fontSize: 13, color: T.fgSecondary }}>{legacyLabel(trade.protocol) ?? '—'}</span>
      </td>
      <td className="py-3 px-4">
        <ConvictionMeter value={trade.score} />
      </td>
      <td className="py-3 px-4">
        <OutcomeChip outcome={trade.outcome} />
      </td>
      <td className="py-3 px-4">
        <span style={{ fontSize: 13, fontFamily: 'monospace', fontWeight: 500, color: trade.realR != null ? (trade.realR >= 0 ? T.success : T.danger) : T.fgTertiary }}>
          {trade.realR != null ? `${trade.realR >= 0 ? '+' : ''}${trade.realR}R` : '—'}
        </span>
      </td>
      <td className="py-3 px-4">
        <span style={{ fontSize: 13, fontFamily: 'monospace', fontWeight: 500, color: plPositive ? T.success : T.danger }}>
          {plPositive ? '+' : ''}${trade.pl.toFixed(2)}
        </span>
      </td>
      <td className="py-3 px-4">
        <span style={{ fontSize: 12, color: T.fgSecondary }}>{openDate}</span>
      </td>
    </tr>
  )
}

// ── Journal ───────────────────────────────────────────────────────────────────
// ── Shadow validation ledger ──────────────────────────────────────────────────
// Individual paper-only validation trades — the engine's primary activity
// while buckets climb the ladder. These risk no capital and never touch the
// account balance; every resolution feeds the scorecard. Hidden entirely when
// the daemon predates the /flow-trade/shadow-trades route (404) or is offline.
const SHADOW_OUTCOME = {
  open:       { label: 'open',       color: '#2dd4bf', bg: 'rgba(45,212,191,0.10)' },
  stop_hit:   { label: 'stop hit',   color: '#fb7185', bg: 'rgba(251,113,133,0.10)' },
  target_hit: { label: 'target hit', color: '#2dd4bf', bg: 'rgba(45,212,191,0.10)' },
  eod_flat:   { label: 'EOD flat',   color: 'rgba(255,255,255,0.55)', bg: 'rgba(255,255,255,0.07)' },
}

function ShadowLedger() {
  const T = useT()
  const [rows, setRows] = useState(null)  // null = unavailable/loading → panel hidden

  useEffect(() => {
    let alive = true
    const load = () => flowTradeApi.getShadowTrades(60)
      .then(r => { if (alive) setRows(Array.isArray(r) ? r : []) })
      .catch(() => { if (alive) setRows(null) })
    load()
    const t = setInterval(load, 30_000)
    return () => { alive = false; clearInterval(t) }
  }, [])

  if (rows === null || rows.length === 0) return null

  const closed = rows.filter(s => s.r_multiple != null)
  const netR   = closed.reduce((a, s) => a + s.r_multiple, 0)
  const openN  = rows.filter(s => s.status === 'open').length

  const fmtTime = iso => {
    const d = new Date(iso)
    const today = new Date().toDateString() === d.toDateString()
    return today
      ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }

  const th = { fontSize: 10, fontWeight: 600, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em', textAlign: 'left', padding: '6px 10px', whiteSpace: 'nowrap' }
  const td = { fontSize: 11, color: T.fgSecondary, padding: '5px 10px', whiteSpace: 'nowrap', fontFamily: 'monospace' }

  return (
    <div className="rounded-lg overflow-hidden" style={{ border: `0.5px solid ${T.borderDefault}`, background: 'rgba(255,255,255,0.02)' }}>
      <div className="flex items-baseline justify-between flex-wrap gap-2 px-4 pt-3 pb-2">
        <div>
          <span style={{ fontSize: 13, fontWeight: 500, color: T.fgPrimary }}>Shadow validation ledger</span>
          <span style={{ fontSize: 11, color: T.fgTertiary, marginLeft: 8 }}>
            hypothetical fills — these dollars are never credited to your balance; each resolution updates its strategy bucket's track record (ML Progress)
          </span>
        </div>
        <span style={{ fontSize: 11, fontFamily: 'monospace', color: T.fgTertiary }}>
          {openN > 0 && <span style={{ color: '#2dd4bf' }}>{openN} open · </span>}
          {closed.length} closed · net{' '}
          <span style={{ color: netR >= 0 ? '#2dd4bf' : '#fb7185', fontWeight: 600 }}>
            {netR >= 0 ? '+' : ''}{netR.toFixed(2)}R
          </span>
        </span>
      </div>
      <div style={{ maxHeight: 320, overflowY: 'auto', overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: `0.5px solid ${T.borderDefault}` }}>
              <th style={th}>Opened</th><th style={th}>Symbol</th><th style={th}>Setup</th>
              <th style={th}>Regime</th><th style={th}>Dir</th><th style={th}>Entry</th>
              <th style={th}>Outcome</th>
              <th style={{ ...th, textAlign: 'right' }} title="Hypothetical P&L at simulated bracket fills — never credited to the balance. Real profit-taking shows in the trade record above, Today's P&L, and the paper balance.">P&L</th>
              <th style={{ ...th, textAlign: 'right' }}>R</th>
              <th style={{ ...th, textAlign: 'right' }} title="Max favorable / adverse excursion while the shadow was open, in R units">MFE / MAE</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(s => {
              const oc = SHADOW_OUTCOME[s.status] ?? { label: s.status, color: T.fgTertiary, bg: 'transparent' }
              return (
                <tr key={s.id} style={{ borderBottom: `0.5px solid rgba(255,255,255,0.04)` }}>
                  <td style={td}>{fmtTime(s.opened_at)}</td>
                  <td style={{ ...td, fontWeight: 700, color: T.fgPrimary }}>{s.symbol}</td>
                  <td style={{ ...td, fontFamily: 'inherit' }}>{legacyLabel(s.setup_type)}</td>
                  <td style={{ ...td, fontFamily: 'inherit', color: T.fgTertiary }}>{s.regime?.replace(/_/g, ' ')}</td>
                  <td style={{ ...td, color: s.direction === 'long' ? '#2dd4bf' : '#fb7185' }}>{s.direction === 'long' ? '↑' : '↓'}</td>
                  <td style={td}>${Number(s.entry_price).toFixed(2)}</td>
                  <td style={{ ...td, fontFamily: 'inherit' }}>
                    <span className="rounded px-1.5 py-0.5" style={{ fontSize: 10, fontWeight: 600, color: oc.color, background: oc.bg }}>{oc.label}</span>
                  </td>
                  <td style={{ ...td, textAlign: 'right', color: s.pnl == null ? T.fgTertiary : s.pnl >= 0 ? '#2dd4bf' : '#fb7185' }}>
                    {s.pnl == null ? '—' : `${s.pnl >= 0 ? '+' : ''}$${s.pnl.toFixed(2)}`}
                  </td>
                  <td style={{ ...td, textAlign: 'right', color: s.r_multiple == null ? T.fgTertiary : s.r_multiple >= 0 ? '#2dd4bf' : '#fb7185', fontWeight: 600 }}>
                    {s.r_multiple == null ? '—' : `${s.r_multiple >= 0 ? '+' : ''}${s.r_multiple.toFixed(2)}R`}
                  </td>
                  <td style={{ ...td, textAlign: 'right', color: T.fgTertiary }}>
                    {s.mfe != null || s.mae != null
                      ? `${s.mfe != null ? `+${Number(s.mfe).toFixed(1)}` : '—'} / ${s.mae != null ? Number(s.mae).toFixed(1) : '—'}`
                      : '—'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function Journal() {
  const T = useT()
  const { journal } = useV2()
  const [outcomeFilter, setOutcomeFilter] = useState('all')
  const [protoFilter,   setProtoFilter]   = useState('all')
  const [viewMode,      setViewMode]      = useState('calendar') // 'table' | 'calendar'
  // Day receipt — defaults to today so the day's math is one glance away
  const [auditDate,     setAuditDate]     = useState(() => new Date().toLocaleDateString('en-CA'))

  const filtered = journal
    .filter(t => outcomeFilter === 'all' || t.outcome === outcomeFilter)
    .filter(t => protoFilter   === 'all' || t.protocol === protoFilter)

  const totalPL    = filtered.reduce((sum, t) => sum + t.pl, 0)
  const plPositive = totalPL >= 0

  if (journal.length === 0) {
    return (
      <div className="flex flex-col p-5 gap-5">
        <EmptyState
          icon={BookOpen}
          title="No closed trades yet"
          body="Your record builds as setups resolve. Every closed trade is frozen here with the original thesis and the real outcome. Meanwhile the shadow ledger below shows the validation trades the engine is running on paper."
        />
        <ShadowLedger />
      </div>
    )
  }

  return (
    <div className="flex flex-col p-5 gap-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 500, color: T.fgPrimary, marginBottom: 2 }}>Trade journal</h2>
          <p style={{ fontSize: 12, color: T.fgTertiary }}>
            {journal.length} closed trades · total P&L{' '}
            <span style={{ fontFamily: 'monospace', fontWeight: 500, color: plPositive ? T.success : T.danger }}>
              {plPositive ? '+' : ''}${totalPL.toFixed(2)}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* View toggle */}
          <div className="flex rounded-lg overflow-hidden" style={{ border: `0.5px solid ${T.borderDefault}` }}>
            <button
              onClick={() => setViewMode('table')}
              className="flex items-center gap-1.5 px-3 py-1.5 transition-colors duration-120"
              style={{ fontSize: 11, color: viewMode === 'table' ? T.fgPrimary : T.fgTertiary, background: viewMode === 'table' ? 'rgba(255,255,255,0.07)' : 'transparent' }}
            >
              <List size={11} /> Table
            </button>
            <button
              onClick={() => setViewMode('calendar')}
              className="flex items-center gap-1.5 px-3 py-1.5 transition-colors duration-120"
              style={{ fontSize: 11, color: viewMode === 'calendar' ? T.fgPrimary : T.fgTertiary, background: viewMode === 'calendar' ? 'rgba(255,255,255,0.07)' : 'transparent' }}
            >
              <CalendarDays size={11} /> Calendar
            </button>
          </div>

          {/* Filters */}
          <select
            value={outcomeFilter}
            onChange={e => setOutcomeFilter(e.target.value)}
            className="rounded-lg px-3 py-1.5 outline-none"
            style={{ fontSize: 11, color: T.fgSecondary, background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
          >
            <option value="all">All outcomes</option>
            <option value="target_hit">Target hit</option>
            <option value="stopped">Stopped</option>
            <option value="manual">Manual close</option>
          </select>
          <select
            value={protoFilter}
            onChange={e => setProtoFilter(e.target.value)}
            className="rounded-lg px-3 py-1.5 outline-none"
            style={{ fontSize: 11, color: T.fgSecondary, background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
          >
            <option value="all">All strategies</option>
            {Object.entries(LEGACY_PROTOCOL_FULL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
      </div>

      {/* Main body: Trade log / Calendar (left) + Analytics sidebar (right) */}
      <div className="flex gap-5 items-start">

        {/* Left — table or calendar */}
        <div className="flex-1 min-w-0">
          {viewMode === 'table' ? (
            <div>
              <SectionLabel>Trade log</SectionLabel>
              <div className="rounded-lg overflow-hidden" style={{ border: `0.5px solid ${T.borderDefault}` }}>
                <table className="w-full" style={{ borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ background: T.bgTertiary }}>
                      {['Symbol', 'Strategy', 'Score', 'Outcome', 'Real R', 'P&L', 'Date'].map(h => (
                        <th key={h} className="py-2 px-4 text-left" style={{ fontSize: 9, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.length > 0
                      ? filtered.map(t => <JournalRow key={t.id} trade={t} />)
                      : (
                        <tr>
                          <td colSpan={7} className="py-6 text-center" style={{ fontSize: 13, color: T.fgTertiary }}>
                            No trades match the selected filters.
                          </td>
                        </tr>
                      )
                    }
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="rounded-lg p-4" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
                <CalendarView trades={journal} onSelectDay={setAuditDate} selectedDay={auditDate} />
              </div>
              {auditDate && (
                <DayRecap trades={journal} T={T} date={auditDate} />
              )}
            </div>
          )}
        </div>

        {/* Right — Day receipt + Analytics sidebar (stacked, ~280px wide) */}
        <div className="flex flex-col gap-4" style={{ width: 280, flexShrink: 0 }}>
          {viewMode === 'calendar' && auditDate && (
            <DayReceipt date={auditDate} onClose={() => setAuditDate(null)} />
          )}
          <div>
            <SectionLabel>Analytics</SectionLabel>
            <Analytics trades={journal} date={auditDate} />
          </div>
        </div>
      </div>

      {/* Paper-only validation trades — separate from the real-trade record above */}
      <ShadowLedger />
    </div>
  )
}
