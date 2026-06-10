// src/flow-trade/TargetHitModal.jsx
// Celebration modal shown when a position hits its target price.
// Streams an Ollama analysis of exit vs. hold, then lets the user act
// or defer to the AI recommendation.

import { useState, useEffect, useRef, useCallback } from 'react'
import { TrendingUp, TrendingDown, Target, Sparkles, X, LogOut, Pause, Bot } from 'lucide-react'
import { flowTradeApi } from './api.js'
import { streamChat } from '../lib/llm/ollama.js'
import { OLLAMA_CONFIG } from '../lib/llm/ollamaConfig.js'

// ── Fireworks canvas ──────────────────────────────────────────────────────────

const BURST_COLORS = ['#fbbf24', '#34d399', '#a78bfa', '#f9a8d4', '#60a5fa', '#ffffff']

class Particle {
  constructor(x, y) {
    const angle = Math.random() * Math.PI * 2
    const speed = 1.8 + Math.random() * 3.5
    this.x  = x
    this.y  = y
    this.vx = Math.cos(angle) * speed
    this.vy = Math.sin(angle) * speed - 1.5
    this.alpha   = 1
    this.decay   = 0.012 + Math.random() * 0.018
    this.radius  = 2 + Math.random() * 2.5
    this.color   = BURST_COLORS[Math.floor(Math.random() * BURST_COLORS.length)]
    this.gravity = 0.055
    this.isSquare = Math.random() > 0.55
  }
  update() {
    this.x  += this.vx
    this.y  += this.vy
    this.vy += this.gravity
    this.vx *= 0.985
    this.alpha -= this.decay
  }
  draw(ctx) {
    ctx.save()
    ctx.globalAlpha = Math.max(0, this.alpha)
    ctx.fillStyle   = this.color
    if (this.isSquare) {
      ctx.fillRect(this.x - this.radius, this.y - this.radius, this.radius * 2, this.radius * 2)
    } else {
      ctx.beginPath()
      ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }
}

function Fireworks({ active }) {
  const canvasRef = useRef(null)
  const rafRef    = useRef(null)

  useEffect(() => {
    if (!active) return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')

    // Size canvas to its CSS dimensions
    const rect = canvas.getBoundingClientRect()
    canvas.width  = rect.width  || 320
    canvas.height = rect.height || 96

    const W = canvas.width
    const H = canvas.height

    const bursts = [
      { x: W * 0.18, y: H * 0.5 },
      { x: W * 0.5,  y: H * 0.2 },
      { x: W * 0.82, y: H * 0.5 },
      { x: W * 0.35, y: H * 0.7 },
      { x: W * 0.65, y: H * 0.65 },
    ]

    const particles = []
    // Stagger 3 waves with slight delays using the particle count as a seed
    bursts.forEach((b, i) => {
      const delay = i * 120  // ms between burst waves
      setTimeout(() => {
        for (let p = 0; p < 22; p++) particles.push(new Particle(b.x, b.y))
      }, delay)
    })

    function loop() {
      ctx.clearRect(0, 0, W, H)
      for (let i = particles.length - 1; i >= 0; i--) {
        particles[i].update()
        particles[i].draw(ctx)
        if (particles[i].alpha <= 0) particles.splice(i, 1)
      }
      if (particles.length > 0) {
        rafRef.current = requestAnimationFrame(loop)
      }
    }
    rafRef.current = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(rafRef.current)
    }
  }, [active])

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full pointer-events-none"
      aria-hidden="true"
    />
  )
}

// ── AI analysis ───────────────────────────────────────────────────────────────

function buildPrompt(position, signal) {
  const isLong    = (position.side ?? 'long') === 'long'
  const direction = isLong ? 'LONG' : 'SHORT'
  const entry     = parseFloat(position.avg_entry_price ?? 0).toFixed(2)
  const current   = parseFloat(position.current_price   ?? 0).toFixed(2)
  const upl       = parseFloat(position.unrealized_pl   ?? 0).toFixed(2)
  const cost      = parseFloat(position.avg_entry_price ?? 0) * Math.abs(parseFloat(position.qty ?? 1))
  const pnlPct    = cost > 0 ? (parseFloat(position.unrealized_pl ?? 0) / cost * 100).toFixed(1) : '?'
  const target    = signal?.target_level?.toFixed(2) ?? current
  const stop      = signal?.stop_level?.toFixed(2)   ?? '—'
  const rr        = signal?.risk_reward ?? '?'

  return `You are a concise trade advisor reviewing a paper trade that just hit its price target.

Trade: ${position.symbol} ${direction}
Entry: $${entry}  |  Current: $${current}  |  Target hit: $${target}
Stop: $${stop}  |  R/R: ${rr}:1
Unrealized P&L: +$${upl} (+${pnlPct}%)

Answer in exactly 3 short sentences:
1. What price action / risk exists RIGHT NOW at this target level?
2. What's the main risk of staying in vs. exiting?
3. Your recommendation: EXIT to lock in the gain, or HOLD for more upside? State which one clearly.

Be direct and specific. No preamble, no labels, no headers.`
}

// ── Main modal ────────────────────────────────────────────────────────────────

const DISMISSED_TARGET_KEY = 'ft:targetHitDismissed'

export function TargetHitModal({ position, signal, onClose, onExit }) {
  const isLong   = (position.side ?? 'long') === 'long'
  const symbol   = position.symbol
  const upl      = parseFloat(position.unrealized_pl ?? 0)
  const entry    = parseFloat(position.avg_entry_price ?? 0)
  const current  = parseFloat(position.current_price  ?? entry)
  const cost     = entry * Math.abs(parseFloat(position.qty ?? 1))
  const pnlPct   = cost > 0 ? (upl / cost) * 100 : 0

  // Analysis state
  const [analysis,          setAnalysis]          = useState('')
  const [analysing,         setAnalysing]         = useState(true)
  const [aiDone,            setAiDone]            = useState(false)
  const [analysisAvailable, setAnalysisAvailable] = useState(false)  // true only when model returned real text

  // Action state
  const [mode,       setMode]       = useState('idle')   // 'idle' | 'ai_deciding' | 'closing' | 'done'
  const [countdown,  setCountdown]  = useState(null)
  const [closing,    setClosing]    = useState(false)
  const [closeError, setCloseError] = useState(null)

  const abortRef     = useRef(null)
  const countdownRef = useRef(null)

  // ── Stream AI analysis on mount ──────────────────────────────────────────
  useEffect(() => {
    if (!OLLAMA_CONFIG.enabled) {
      setAnalysis('Ollama is not enabled — turn it on in Settings → Models to get an analysis.')
      setAnalysing(false)
      setAiDone(true)
      // analysisAvailable stays false — "Let AI decide" remains disabled
      return
    }
    let cancelled = false
    const ctrl = new AbortController()
    abortRef.current = ctrl

    async function run() {
      const messages = [
        { role: 'system', content: 'You are a concise trade advisor. Respond in plain prose only, no markdown, no lists.' },
        { role: 'user',   content: buildPrompt(position, signal) },
      ]
      let text = ''
      try {
        for await (const chunk of streamChat(messages, { signal: ctrl.signal, temperature: 0.35, num_predict: 120 })) {
          if (cancelled) break
          text += chunk
          setAnalysis(text)
        }
      } catch { /* model offline or busy — handled below */ }
      if (!cancelled) {
        if (!text) {
          setAnalysis('Analysis unavailable — check that Ollama is running.')
          // analysisAvailable stays false — disable "Let AI decide" when no real text came back
        } else {
          setAnalysisAvailable(true)
        }
        setAnalysing(false)
        setAiDone(true)
      }
    }
    run()
    return () => {
      cancelled = true
      ctrl.abort()
      clearTimeout(countdownRef.current)
    }
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  // ── Actions ──────────────────────────────────────────────────────────────

  async function handleExit() {
    setClosing(true)
    setCloseError(null)
    try {
      await flowTradeApi.closeAlpacaPosition(symbol)
      onExit?.()
      onClose?.()
    } catch (err) {
      setCloseError(err.message ?? 'Close failed — check daemon logs')
      setClosing(false)
    }
  }

  function handleHold() {
    // Mark dismissed for this session so the modal doesn't re-fire every poll
    const dismissed = new Set(JSON.parse(sessionStorage.getItem(DISMISSED_TARGET_KEY) ?? '[]'))
    dismissed.add(symbol)
    sessionStorage.setItem(DISMISSED_TARGET_KEY, JSON.stringify([...dismissed]))
    onClose?.()
  }

  function handleAiDecide() {
    if (!aiDone) return   // wait for analysis to finish
    setMode('ai_deciding')

    // Parse recommendation from the analysis text
    const lc  = analysis.toLowerCase()
    const rec = lc.includes('exit') && !lc.includes('don\'t exit') && !lc.includes('not exit')
      ? 'EXIT'
      : lc.includes('hold') ? 'HOLD' : 'EXIT'

    let remaining = 4
    setCountdown({ rec, remaining })

    function tick() {
      remaining--
      if (remaining <= 0) {
        clearTimeout(countdownRef.current)
        if (rec === 'EXIT') {
          handleExit()
        } else {
          handleHold()
        }
        return
      }
      setCountdown({ rec, remaining })
      countdownRef.current = setTimeout(tick, 1000)
    }
    countdownRef.current = setTimeout(tick, 1000)
  }

  function cancelCountdown() {
    clearTimeout(countdownRef.current)
    setMode('idle')
    setCountdown(null)
  }

  // ── Render ────────────────────────────────────────────────────────────────

  const target = signal?.target_level

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.78)', backdropFilter: 'blur(8px)' }}
    >
      <div
        className="relative w-full max-w-sm rounded-2xl border overflow-hidden"
        style={{
          background: '#0a0a10',
          borderColor: 'rgba(251,191,36,0.30)',
          boxShadow: '0 0 0 1px rgba(251,191,36,0.08), 0 32px 64px rgba(0,0,0,0.7), 0 0 60px rgba(251,191,36,0.10)',
        }}
      >
        {/* ── Fireworks area ── */}
        <div className="relative h-24 overflow-hidden" style={{ background: 'linear-gradient(180deg, rgba(251,191,36,0.07) 0%, transparent 100%)' }}>
          <Fireworks active />
          {/* Close button */}
          <button
            onClick={handleHold}
            className="absolute top-3 right-3 z-10 text-white/25 hover:text-white/60 transition-colors rounded p-0.5"
          >
            <X size={14} />
          </button>
          {/* Headline */}
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 z-10">
            <Target size={22} className="text-amber-400" />
            <p className="text-[14px] font-bold tracking-tight text-amber-300">
              Target hit!
            </p>
          </div>
        </div>

        {/* ── Position summary ── */}
        <div className="px-5 pt-4 pb-3">
          <div className="flex items-center gap-2.5 mb-3">
            <span className="text-[26px] font-bold text-white tracking-tight">{symbol}</span>
            {isLong
              ? <TrendingUp  size={17} className="text-teal-400 flex-shrink-0" />
              : <TrendingDown size={17} className="text-red-400 flex-shrink-0" />
            }
            <span className={`text-[12px] font-semibold ${isLong ? 'text-teal-400' : 'text-red-400'}`}>
              {isLong ? 'LONG' : 'SHORT'}
            </span>
            <span className="ml-auto text-[14px] font-bold text-emerald-400 numeric-display">
              +${upl.toFixed(2)}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-lg border border-white/[0.07] bg-white/[0.025] px-3 py-2.5 mb-4">
            <div>
              <div className="text-[10px] text-white/30 mb-0.5">Entry</div>
              <div className="text-[12px] font-mono text-white/65">${entry.toFixed(2)}</div>
            </div>
            <div>
              <div className="text-[10px] text-white/30 mb-0.5">Current</div>
              <div className="text-[12px] font-mono text-white/80">${current.toFixed(2)}</div>
            </div>
            <div>
              <div className="text-[10px] text-white/30 mb-0.5">Target</div>
              <div className="text-[12px] font-mono text-amber-400">${target?.toFixed(2) ?? '—'}</div>
            </div>
            <div className="col-span-3 pt-2 border-t border-white/[0.06] flex justify-between items-center">
              <span className="text-[10px] text-white/30">P&L achieved</span>
              <span className="text-[13px] font-bold text-emerald-400 numeric-display">
                +{pnlPct.toFixed(2)}%
                {signal?.risk_reward ? ` · ${signal.risk_reward}:1 R/R` : ''}
              </span>
            </div>
          </div>

          {/* ── AI analysis ── */}
          <div
            className="rounded-lg border mb-4 px-3 py-2.5 min-h-[64px]"
            style={{ background: 'rgba(168,85,247,0.06)', borderColor: 'rgba(168,85,247,0.18)' }}
          >
            <div className="flex items-center gap-1.5 mb-1.5">
              <Bot size={11} className="text-violet-400 flex-shrink-0" />
              <span className="text-[10px] uppercase tracking-wide text-violet-400/70 font-semibold">AI Analysis</span>
              {analysing && (
                <span className="ml-auto flex gap-0.5 items-end h-3">
                  <span className="w-1 bg-violet-400/50 rounded-sm animate-bounce" style={{ height: 6, animationDelay: '0ms' }} />
                  <span className="w-1 bg-violet-400/50 rounded-sm animate-bounce" style={{ height: 9, animationDelay: '120ms' }} />
                  <span className="w-1 bg-violet-400/50 rounded-sm animate-bounce" style={{ height: 6, animationDelay: '240ms' }} />
                </span>
              )}
            </div>
            <p className="text-[12px] text-white/60 leading-relaxed">
              {analysis || <span className="text-white/25 italic">Analysing position…</span>}
            </p>
          </div>

          {/* ── Error ── */}
          {closeError && (
            <div className="mb-3 rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2 text-[12px] text-red-300">
              {closeError}
            </div>
          )}

          {/* ── Countdown bar ── */}
          {countdown && (
            <div className="mb-3 flex items-center justify-between rounded-lg border border-amber-500/25 bg-amber-500/[0.07] px-3 py-2">
              <span className="text-[12px] text-amber-300">
                AI: <span className="font-bold">{countdown.rec}</span> — executing in {countdown.remaining}s
              </span>
              <button onClick={cancelCountdown} className="text-[11px] text-white/35 hover:text-white/70 transition-colors underline">
                Cancel
              </button>
            </div>
          )}

          {/* ── Actions ── */}
          <div className="flex flex-col gap-2">
            {/* Exit now */}
            <button
              onClick={handleExit}
              disabled={closing || mode === 'ai_deciding'}
              className="w-full rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-4 py-2.5 text-[13px] font-semibold text-emerald-300 hover:bg-emerald-500/20 hover:border-emerald-500/50 transition-all disabled:opacity-40 flex items-center justify-center gap-2"
            >
              <LogOut size={13} />
              {closing ? 'Closing…' : 'Exit now — lock in the gain'}
            </button>

            {/* Continue holding */}
            <button
              onClick={handleHold}
              disabled={closing || mode === 'ai_deciding'}
              className="w-full rounded-lg border border-white/[0.08] bg-white/[0.03] px-4 py-2.5 text-[13px] font-medium text-white/50 hover:text-white/75 hover:border-white/[0.14] transition-all disabled:opacity-40 flex items-center justify-center gap-2"
            >
              <Pause size={13} />
              Continue holding
            </button>

            {/* Let AI decide — disabled when Ollama is offline (no real analysis text) */}
            <button
              onClick={handleAiDecide}
              disabled={!aiDone || !analysisAvailable || closing || mode === 'ai_deciding'}
              title={
                !aiDone            ? 'Waiting for analysis to complete…' :
                !analysisAvailable ? 'Analysis unavailable — start Ollama for AI recommendations' :
                                     'Let the AI act on its recommendation'
              }
              className="w-full rounded-lg border border-violet-500/30 bg-violet-500/10 px-4 py-2.5 text-[13px] font-medium text-violet-300 hover:bg-violet-500/20 hover:border-violet-500/45 transition-all disabled:opacity-40 flex items-center justify-center gap-2"
            >
              <Sparkles size={13} />
              {mode === 'ai_deciding' ? 'Executing AI recommendation…' : 'Let AI decide'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Helper: check if a position has reached its target ────────────────────────

/**
 * Returns true when position.current_price has crossed the signal's target_level.
 * LONG: current >= target. SHORT: current <= target.
 */
export function hasHitTarget(position, signal) {
  if (!signal?.target_level) return false
  const current = parseFloat(position.current_price ?? 0)
  const target  = signal.target_level
  return position.side === 'long' ? current >= target : current <= target
}
