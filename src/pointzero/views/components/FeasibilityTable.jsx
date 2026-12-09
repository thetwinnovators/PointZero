// src/pointzero/views/components/FeasibilityTable.jsx
import { PointIcon } from '../../design/components/Logo.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { useState, useEffect, useRef } from 'react'
import { Sparkles, RefreshCw, AlertCircle, RotateCcw, Square, LayoutGrid, Table2, Scale } from 'lucide-react'
import { streamChat } from '../../lib/llm/ollama.js'
import Button from '../../design/components/Button.jsx'
import { TextField } from '../../design/components/Field.jsx'
import { Segmented, EmptyState } from '../../design/components/Misc.jsx'
import { openAnalysis } from '../sprint/reveal.js'
import FeasibilityBoard from './FeasibilityBoard.jsx'
import { moveFactor } from './feasibilityLayout.js'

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

export default function FeasibilityTable({ factors, item, onChange, onRetry = null, retryDisabled = false }) {
  const [localFactors,    setLocalFactors]    = useState(factors || [])
  const [evaluating,      setEvaluating]      = useState(false)
  const [streamStatus,    setStreamStatus]    = useState('')   // live token preview
  const [freshIndices,    setFreshIndices]    = useState(null) // Set of row indices updated by AI
  const [evalError,       setEvalError]       = useState(null)
  const [view,            setView]            = useState('board')  // the 2×2 board, or the editable table
  const [focusRow,        setFocusRow]        = useState(null)     // a note opened from the board
  const abortRef = useRef(null)
  const tableRef = useRef(null)

  // A note selected on the board opens its row in the table, with the score ready to edit.
  useEffect(() => {
    if (view !== 'table' || focusRow == null) return
    const input = tableRef.current?.querySelectorAll('[data-pz-id="analyse.feasibility.score"]')[focusRow]
    input?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    input?.focus({ preventScroll: true })
  }, [view, focusRow])

  // New factors from the parent replace the local copy (adjusting state while
  // rendering, as React recommends, rather than in an effect).
  const [seenFactors, setSeenFactors] = useState(factors)
  if (factors !== seenFactors) {
    setSeenFactors(factors)
    if (factors) setLocalFactors(factors)
  }

  // Clear the "fresh" highlight after 3 s
  useEffect(() => {
    if (!freshIndices) return
    const id = setTimeout(() => setFreshIndices(null), 3000)
    return () => clearTimeout(id)
  }, [freshIndices])

  if (!factors || factors.length === 0) {
    return (
      // Never a dead end (user, 2026-12-08): stage 4 can be run again from here.
      <EmptyState icon={Scale} title="No feasibility factors yet"
        action={onRetry
          ? <Button pzId="analyse.feasibility.rerun" variant="agent" size="sm" icon={RotateCcw} disabled={retryDisabled} onClick={onRetry}>Run stage 4 again</Button>
          : <Button pzId="analyse.feasibility.open" variant="secondary" size="sm" onClick={openAnalysis}>Open Analysis</Button>}>
        Stage 4 of the analysis rates how hard each part is to deliver. It came back without any factors.
      </EmptyState>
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
      <div className="mb-3 flex items-center gap-3">
        <span className="text-caption font-semibold text-ink">
          Importance against feasibility
        </span>
        <Segmented
          pzId="analyse.feasibility.view"
          label="Show the matrix as"
          value={view}
          onChange={(v) => { setView(v); setFocusRow(null) }}
          options={[{ value: 'board', label: 'Board', icon: LayoutGrid }, { value: 'table', label: 'Table', icon: Table2 }]}
        />
        <div className="flex-1" />

        {evalError && (
          <div className="flex items-center gap-1.5 text-caption font-normal text-ink-soft" role="status">
            <AlertCircle size={14} strokeWidth={1.5} className="text-drop-accent" aria-hidden="true" />
            {evalError}
            <Button pzId="analyse.feasibility.dismiss-error" variant="tertiary" size="sm" onClick={() => setEvalError(null)}>
              Dismiss
            </Button>
          </div>
        )}

        {!evaluating && (
          <Button pzId="analyse.feasibility.reevaluate" variant="agent" size="sm" icon={PointIcon} onClick={handleReevaluate}>
            Reevaluate with PointZero
          </Button>
        )}
      </div>

      {evaluating && (
        <Generating label={streamStatus || 'Reevaluating the factors…'} follow={streamStatus} lines={0}
          action={<Button pzId="analyse.feasibility.stop" variant="destructive" size="sm" icon={Square} onClick={handleAbort}>Stop</Button>} />
      )}

      {view === 'board' && (
        <FeasibilityBoard
          factors={localFactors}
          onOpen={(i) => { setFocusRow(i); setView('table') }}
          onReevaluate={evaluating ? null : handleReevaluate}
          onMove={(i, values) => setLocalFactors((prev) => { const updated = moveFactor(prev, i, values); onChange?.(updated); return updated })}
        />
      )}

      {/* ── Table ──────────────────────────────────────────────────────────────── */}
      {view === 'table' && (
      <div ref={tableRef} className="overflow-x-auto">
        <table className="w-full text-caption">
          <thead>
            <tr className="border-b border-line">
              <th className="min-w-[200px] pb-2 pr-4 text-left text-caption font-semibold text-ink">Factor</th>
              <th className="w-16 px-3 pb-2 text-right text-caption font-semibold text-ink">Weight</th>
              <th className="w-24 px-3 pb-2 text-right text-caption font-semibold text-ink">Score</th>
              <th className="w-24 px-3 pb-2 text-right text-caption font-semibold text-ink">Contribution</th>
              <th className="pb-2 pl-3 text-left text-caption font-semibold text-ink">Rationale</th>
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
                  className={`border-b border-line transition-colors ${isFresh || index === focusRow ? 'bg-primary-tint' : 'hover:bg-subtle'}`}
                >
                  <td className="min-w-[200px] px-4 py-2 text-left text-caption font-medium text-ink">
                    <div className="flex items-center gap-1.5">
                      {factor.aiReevaluated && (
                        <Sparkles size={14} strokeWidth={1.5} className="text-copilot" aria-label="Reevaluated by PointZero" />
                      )}
                      {factor.name}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">{factor.weightPct}%</td>
                  <td className="px-3 py-2 text-right">
                    <div className="inline-flex items-center gap-1">
                      {isEvaluating && (
                        <RefreshCw size={14} strokeWidth={1.5} className="animate-spin text-ink" aria-hidden="true" />
                      )}
                      {!isEvaluating && factor.userScore !== null && (
                        <Button
                          pzId="analyse.feasibility.reset-score"
                          variant="tertiary"
                          size="icon"
                          icon={RotateCcw}
                          title="Reset to AI score"
                          aria-label={`Reset ${factor.name} to the PointZero score`}
                          data-pz-entity-id={factor.name}
                          onClick={() => handleReset(index)}
                        />
                      )}
                      {/* Its own border and fill say who set the score: you (teal), Agent .0 just now, or neither. */}
                      <div className="w-16">
                        <TextField
                          pzId="analyse.feasibility.score"
                          type="number"
                          min={1}
                          max={10}
                          value={effectiveScore}
                          data-pz-entity-id={factor.name}
                          aria-label={`Score for ${factor.name}, 1 to 10`}
                          onChange={(e) => handleChange(index, e.target.value)}
                          disabled={isEvaluating}
                          className={`px-1! text-center text-h3! text-heading! disabled:text-ink-muted! ${
                            factor.userScore !== null
                              ? 'border-primary! bg-primary-tint'
                              : isFresh
                                ? 'border-copilot! bg-copilot-tint'
                                : 'border-ink-muted! bg-page'
                          }`}
                        />
                      </div>
                      <span className="text-caption font-normal text-ink-soft">/10</span>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">
                    {contribution.toFixed(2)}
                  </td>
                  <td className="py-2 pl-3 text-left text-caption font-normal text-ink-soft">
                    {isEvaluating ? (
                      <span className="inline-block h-3 w-3/4 animate-pulse rounded-xs bg-subtle" />
                    ) : (
                      factor.rationale
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-line">
              <td colSpan={3} className="pb-1 pt-2 text-caption font-semibold text-ink">
                Total
              </td>
              <td className="px-3 pb-1 pt-2 text-right text-body font-semibold tabular-nums text-ink">
                {Math.round(totalScore * 10)} / 100
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      )}

      {freshIndices && freshIndices.size > 0 && !evaluating && (
        <div className="mt-3 flex items-center gap-2 rounded-md border border-copilot bg-copilot-tint px-3 py-2 text-caption font-normal text-ink-soft">
          <Sparkles size={14} strokeWidth={1.5} aria-hidden="true" />
          PointZero reevaluated {freshIndices.size} factor{freshIndices.size !== 1 ? 's' : ''}.
          Your manual overrides are unchanged. Edit any score to add your own judgement.
        </div>
      )}
    </div>
  )
}
