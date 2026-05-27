import { useState, useEffect } from 'react'

function scoreColor(n100) {
  // n100 is 0-100 scale (total * 10)
  if (n100 >= 75) return 'var(--color-success)'
  if (n100 >= 60) return '#a78bfa'
  if (n100 >= 45) return 'var(--color-warning)'
  return 'var(--color-danger)'
}

export default function FeasibilityTable({ factors, onChange }) {
  const [localFactors, setLocalFactors] = useState(factors || [])

  // Sync localFactors when factors prop changes
  useEffect(() => {
    if (factors) {
      setLocalFactors(factors)
    }
  }, [factors])

  if (!factors || factors.length === 0) {
    return (
      <div className="text-center text-white/40 py-8">
        No feasibility factors loaded.
      </div>
    )
  }

  const handleChange = (index, rawValue) => {
    const val = Math.min(10, Math.max(1, parseInt(rawValue, 10) || 1))
    setLocalFactors(prev => {
      const updated = prev.map((f, i) =>
        i === index ? { ...f, userScore: val } : f
      )
      onChange?.(updated)
      return updated
    })
  }

  const handleReset = (index) => {
    setLocalFactors(prev => {
      const updated = prev.map((f, i) =>
        i === index ? { ...f, userScore: null } : f
      )
      onChange?.(updated)
      return updated
    })
  }

  // Compute total contribution
  const totalScore = localFactors.reduce((sum, factor) => {
    const effectiveScore = factor.userScore ?? factor.modelScore
    return sum + (factor.weightPct / 100) * effectiveScore
  }, 0)

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[12px]">
        <thead>
          <tr className="border-b border-white/10">
            <th className="text-left text-[10px] uppercase tracking-wider text-white/30 pb-2 pr-4 min-w-[200px]">
              Factor
            </th>
            <th className="text-right text-[10px] uppercase tracking-wider text-white/30 pb-2 px-3 w-16">
              Weight
            </th>
            <th className="text-right text-[10px] uppercase tracking-wider text-white/30 pb-2 px-3 w-20">
              Score
            </th>
            <th className="text-right text-[10px] uppercase tracking-wider text-white/30 pb-2 px-3 w-24">
              Contribution
            </th>
            <th className="text-left text-[10px] uppercase tracking-wider text-white/30 pb-2 pl-3">
              Rationale
            </th>
          </tr>
        </thead>
        <tbody>
          {localFactors.map((factor, index) => {
            const effectiveScore = factor.userScore ?? factor.modelScore
            const contribution = (factor.weightPct / 100) * effectiveScore

            return (
              <tr key={index} className="border-b border-white/5 hover:bg-white/[0.02]">
                <td className="text-left px-4 py-2 text-white/80 font-medium min-w-[200px]">
                  {factor.name}
                </td>
                <td className="text-right px-3 py-2 tabular-nums text-white/60">
                  {factor.weightPct}%
                </td>
                <td className="text-right px-3 py-2">
                  <div className="inline-flex items-center gap-1">
                    {factor.userScore !== null && (
                      <button
                        onClick={() => handleReset(index)}
                        title="Reset to AI score"
                        className="text-white/20 hover:text-white/60 text-[9px] transition-colors"
                      >
                        ↺
                      </button>
                    )}
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={factor.userScore ?? factor.modelScore}
                      onChange={(e) => handleChange(index, e.target.value)}
                      className={`w-16 text-center rounded px-1 py-1 text-[18px] font-semibold outline-none transition-colors
                        ${
                          factor.userScore !== null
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
                <td className="text-left pl-3 py-2 text-[11px] text-white/40 leading-relaxed">
                  {factor.rationale}
                </td>
              </tr>
            )
          })}
        </tbody>
        <tfoot>
          <tr className="border-t border-white/15">
            <td
              colSpan={3}
              className="pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-white/40"
            >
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
  )
}
