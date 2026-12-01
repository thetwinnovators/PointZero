// src/pointzero/views/components/FeasibilityTable.jsx
import { useState, useEffect, useRef } from 'react'
import { Sparkles, RefreshCw, X } from 'lucide-react'
import { streamChat } from '../../lib/llm/ollama.js'

function scoreColor(n100) {
  if (n100 >= 75) return 'var(--color-success)'
  if (n100 >= 60) return '#a78bfa'
  if (n100 >= 45) return 'var(--color-warning)'
  return 'var(--color-danger)'
}

function extractJsonArray(text) {
  // Strip markdown fences if present
  const clean = text.replace(/```(?:json)?/gi, '').replace(/```/g, '')
  const match  = clean.match(/\[[\s\S]*?\]/)
  if (!match) return null
  try { return JSON.parse(match[0]) } catch { return null }
}

function buildReevalPrompt(item, factors) {
  const name    = item?.conceptTitle || item?.title || 'this venture'
  const problem = item?.problemStatement || ''
  const factorList = factors.map((f) =>
    `- ${f.name} (weight: ${f.weightPct}%, current score: ${f.userScore ?? f.modelScore}/10)`
  ).join('\n')

  const system = [
    'You are a startup feasibility analyst.',
    'You score feasibility factors 1–10 based on evidence, market reality, and technical constraints.',
    'Be honest and critical — do not inflate scores.',
    'Respond ONLY with a JSON array. No prose, no markdown fences.',
    'Each element: {"name":"<exact factor name>","score":<integer 1-10>,"rationale":"<one concise sentence>"}',
  ].join(' ')

  const message = [
    `Venture: "${name}"`,
    `Problem: ${problem}`,
    '',
    'Re-evaluate each feasibility factor below with a score 1–10 and a one-sentence rationale.',
    'Consider: market complexity, technical difficulty, regulatory risk, resource constraints, and competitive intensity.',
    '',
    'Factors:',
    factorList,
    '',
    'Return a JSON array only.',
  ].join('\n')

  return { system, message }
}

export default function FeasibilityTable({ factors, item, onChange }) {
  const [localFactors,    setLocalFactors]    = useState(factors || [])
  const [evaluating,      setEvaluating]      = useState(false)
  const [streamStatus,    setStreamStatus]    = useState('')   // live token preview
  const [freshIndices,    setFreshIndices]    = useState(null) // Set of row indices updated by AI
  const [evalError,       setEvalError]       = useState(null)
  const abortRef = useRef(null)

  useEffect(() => {
    if (factors) setLocalFactors(factors)
  }, [factors])

  // Clear the "fresh" highlight after 3 s
  useEffect(() => {
    if (!freshIndices) return
    const id = setTimeout(() => setFreshIndices(null), 3000)
    return () => clearTimeout(id)
  }, [freshIndices])

  if (!factors || factors.length === 0) {
    return (
      <div className="text-center text-white/40 py-8">
        No feasibility factors loaded.
      </div>
    )
  }

  // ── Manual edits ─────────────────────────────────────────────────────────────

  const handleChange = (index, rawValue) => {
    const val = Math.min(10, Math.max(1, parseInt(rawValue, 10) || 1))
    setLocalFactors(prev => {
      const updated = prev.map((f, i) => i === index ? { ...f, userScore: val } : f)
      onChange?.(updated)
      return updated
    })
  }

  const handleReset = (index) => {
    setLocalFactors(prev => {
      const updated = prev.map((f, i) => i === index ? { ...f, userScore: null } : f)
      onChange?.(updated)
      return updated
    })
  }

  // ── AI reevaluation ──────────────────────────────────────────────────────────

  async function handleReevaluate() {
    if (evaluating) return
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current  = ctrl
    setEvaluating(true)
    setStreamStatus('Thinking…')
    setEvalError(null)

    const { system, message } = buildReevalPrompt(item, localFactors)
    const messages = [
      { role: 'system', content: system  },
      { role: 'user',   content: message },
    ]

    let accumulated = ''
    try {
      for await (const chunk of streamChat(messages, { signal: ctrl.signal })) {
        if (ctrl.signal.aborted) break
        accumulated += chunk
        // Show last 60 chars of streamed tokens so user sees activity
        setStreamStatus(accumulated.slice(-60).replace(/\n/g, ' '))
      }

      // Parse JSON result
      const parsed = extractJsonArray(accumulated)
      if (!parsed || !Array.isArray(parsed) || parsed.length === 0) {
        setEvalError('Could not parse AI response. Try again or check that a model is running.')
        return
      }

      // Apply matched scores + rationale; keep userScore overrides intact
      const changed = new Set()
      setLocalFactors(prev => {
        const updated = prev.map((f, i) => {
          const match = parsed.find((p) =>
            typeof p.name === 'string' &&
            p.name.toLowerCase().replace(/\s+/g, '') === f.name.toLowerCase().replace(/\s+/g, '')
          )
          if (!match) return f
          const newScore = Math.min(10, Math.max(1, Math.round(Number(match.score) || f.modelScore)))
          changed.add(i)
          return {
            ...f,
            modelScore: newScore,
            rationale:  typeof match.rationale === 'string' && match.rationale.trim()
              ? match.rationale.trim()
              : f.rationale,
            aiReevaluated: true,
          }
        })
        onChange?.(updated)
        return updated
      })
      setFreshIndices(changed)
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setEvalError(err?.message ?? 'AI evaluation failed.')
      }
    } finally {
      setEvaluating(false)
      setStreamStatus('')
      abortRef.current = null
    }
  }

  function handleAbort() {
    abortRef.current?.abort()
  }

  // ── Score totals ─────────────────────────────────────────────────────────────

  const totalScore = localFactors.reduce((sum, f) => {
    const eff = f.userScore ?? f.modelScore
    return sum + (f.weightPct / 100) * eff
  }, 0)

  return (
    <div>
      {/* ── Header row ─────────────────────────────────────────────────────────── */}
      <div className="flex items-center gap-3 mb-3">
        <span className="text-[11px] text-white/30 uppercase tracking-wider">
          Feasibility Matrix
        </span>
        <div className="flex-1" />

        {evalError && (
          <div className="flex items-center gap-1.5 text-[11px] text-rose-400/80">
            <X size={10} />
            {evalError}
            <button onClick={() => setEvalError(null)} className="text-rose-400/50 hover:text-rose-300 transition-colors ml-1">✕</button>
          </div>
        )}

        {evaluating ? (
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-teal-400/60 truncate max-w-[260px] font-mono tabular-nums">
              {streamStatus}
            </span>
            <button
              onClick={handleAbort}
              className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold transition-colors"
              style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', color: 'rgba(252,165,165,0.85)' }}
            >
              Stop
            </button>
          </div>
        ) : (
          <button
            onClick={handleReevaluate}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-transform hover:-translate-y-[1px] active:translate-y-0"
            style={{
              background: 'linear-gradient(135deg, rgba(20,184,166,0.18) 0%, rgba(99,102,241,0.18) 100%)',
              border:     '1px solid rgba(45,212,191,0.3)',
              color:      'rgba(94,234,212,0.9)',
              boxShadow:  '0 2px 8px rgba(20,184,166,0.1)',
            }}
          >
            <Sparkles size={10} />
            Reevaluate with PointZero
          </button>
        )}
      </div>

      {/* ── Table ──────────────────────────────────────────────────────────────── */}
      <div className="overflow-x-auto">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="border-b border-white/10">
              <th className="text-left text-[10px] uppercase tracking-wider text-white/30 pb-2 pr-4 min-w-[200px]">Factor</th>
              <th className="text-right text-[10px] uppercase tracking-wider text-white/30 pb-2 px-3 w-16">Weight</th>
              <th className="text-right text-[10px] uppercase tracking-wider text-white/30 pb-2 px-3 w-20">Score</th>
              <th className="text-right text-[10px] uppercase tracking-wider text-white/30 pb-2 px-3 w-24">Contribution</th>
              <th className="text-left text-[10px] uppercase tracking-wider text-white/30 pb-2 pl-3">Rationale</th>
            </tr>
          </thead>
          <tbody>
            {localFactors.map((factor, index) => {
              const effectiveScore = factor.userScore ?? factor.modelScore
              const contribution   = (factor.weightPct / 100) * effectiveScore
              const isFresh        = freshIndices?.has(index)
              const isEvaluating   = evaluating

              return (
                <tr
                  key={index}
                  className="border-b border-white/5 hover:bg-white/[0.02] transition-colors"
                  style={{
                    background: isFresh ? 'rgba(20,184,166,0.06)' : undefined,
                    transition: 'background 0.6s ease',
                  }}
                >
                  <td className="text-left px-4 py-2 text-white/80 font-medium min-w-[200px]">
                    <div className="flex items-center gap-1.5">
                      {factor.aiReevaluated && (
                        <span
                          title="AI reevaluated"
                          style={{ color: 'rgba(45,212,191,0.6)', fontSize: 10 }}
                        >
                          ✦
                        </span>
                      )}
                      {factor.name}
                    </div>
                  </td>
                  <td className="text-right px-3 py-2 tabular-nums text-white/60">{factor.weightPct}%</td>
                  <td className="text-right px-3 py-2">
                    <div className="inline-flex items-center gap-1">
                      {isEvaluating && (
                        <RefreshCw size={8} className="text-teal-400/40 animate-spin" />
                      )}
                      {!isEvaluating && factor.userScore !== null && (
                        <button
                          onClick={() => handleReset(index)}
                          title="Reset to AI score"
                          className="text-white/20 hover:text-white/60 text-[10px] transition-colors"
                        >
                          ↺
                        </button>
                      )}
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={effectiveScore}
                        onChange={(e) => handleChange(index, e.target.value)}
                        disabled={isEvaluating}
                        className={`w-16 text-center rounded px-1 py-1 text-[18px] font-semibold outline-none transition-colors disabled:opacity-50
                          ${isFresh && factor.userScore === null
                            ? 'bg-teal-500/20 border border-teal-500/40 text-teal-300'
                            : factor.userScore !== null
                              ? 'bg-indigo-500/20 border border-indigo-500/40 text-indigo-300'
                              : 'bg-white/[0.05] border border-white/10 text-white/70'
                          }
                        `}
                      />
                      <span className="text-white/20 text-[10px]">/10</span>
                    </div>
                  </td>
                  <td className="text-right px-3 py-2 tabular-nums text-white/65">
                    {contribution.toFixed(2)}
                  </td>
                  <td
                    className="text-left pl-3 py-2 text-[11px] leading-relaxed transition-colors"
                    style={{ color: isFresh ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.4)' }}
                  >
                    {isEvaluating ? (
                      <span className="inline-block w-3/4 h-3 rounded animate-pulse bg-white/10" />
                    ) : (
                      factor.rationale
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-white/15">
              <td colSpan={3} className="pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-white/40">
                Total
              </td>
              <td
                className="text-right pt-2 pb-1 px-3 font-bold tabular-nums"
                style={{ color: scoreColor(totalScore * 10) }}
              >
                {Math.round(totalScore * 10)} / 100
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      {freshIndices && freshIndices.size > 0 && !evaluating && (
        <div
          className="mt-3 flex items-center gap-2 text-[11px] rounded-lg px-3 py-2"
          style={{ background: 'rgba(20,184,166,0.08)', border: '1px solid rgba(45,212,191,0.2)', color: 'rgba(94,234,212,0.75)' }}
        >
          <Sparkles size={10} />
          PointZero reevaluated {freshIndices.size} factor{freshIndices.size !== 1 ? 's' : ''}.
          Your manual overrides are unchanged. Edit any score to add your own judgement.
        </div>
      )}
    </div>
  )
}
