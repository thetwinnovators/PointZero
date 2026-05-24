import { useState } from 'react'
import { CheckCircle2, XCircle, ChevronDown } from 'lucide-react'
import { validate } from '../validator'
import { runPython } from '../runtime/pyodideService'

function normalise(s) {
  return String(s ?? '').trim()
}

export default function ChallengePanel({ challenge, onPracticed, onComplete, onSkip }) {
  const [code, setCode]             = useState(challenge.starterCode ?? '')
  const [selectedOption, setSelectedOption] = useState(null)
  const [fillValue, setFillValue]   = useState('')
  const [result, setResult]         = useState(null)
  const [attempts, setAttempts]     = useState(0)
  const [hintsShown, setHintsShown] = useState(0)
  const [showSolution, setShowSolution] = useState(false)
  const [loading, setLoading]       = useState(false)

  const MAX_HINTS = challenge.hints?.length ?? 0

  async function handleRun() {
    if (loading) return
    if (attempts === 0) onPracticed()

    if (challenge.type === 'code_run') {
      setLoading(true)
      try {
        const { output, error } = await runPython(code, challenge.mocks ?? null)
        const newAttempts = attempts + 1
        if (error) {
          setResult({ passed: false, userOutput: null, error })
        } else {
          const passed = normalise(output) === normalise(challenge.expectedOutput)
          setResult({ passed, userOutput: output, error: null })
          if (newAttempts >= 3 && !passed) setShowSolution(true)
        }
        setAttempts(newAttempts)
      } finally {
        setLoading(false)
      }
      return
    }

    // multiple_choice / fill_blank
    const userInput = challenge.type === 'multiple_choice' ? selectedOption : fillValue
    const r         = validate(code, challenge, userInput)
    const newAttempts = attempts + 1
    setResult({ ...r, error: null })
    setAttempts(newAttempts)
    if (newAttempts >= 3 && !r.passed) setShowSolution(true)
  }

  if (challenge.type === 'read_only') {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm leading-relaxed" style={{ color: 'rgba(255,255,255,0.8)' }}>{challenge.prompt}</p>
        <button onClick={onComplete} className="py-2.5 rounded-lg text-sm font-semibold" style={{ background: '#0d9488', color: '#fff' }}>
          Continue →
        </button>
      </div>
    )
  }

  const canCheck = challenge.type !== 'multiple_choice' || selectedOption != null

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="text-[10px] font-semibold uppercase tracking-widest mb-1" style={{ color: 'var(--color-success)' }}>Challenge</div>
        <p className="text-sm leading-relaxed whitespace-pre-wrap" style={{ color: 'rgba(255,255,255,0.8)' }}>
          {challenge.prompt}
        </p>
      </div>

      {challenge.type === 'code_run' && (
        <textarea
          value={code}
          onChange={(e) => { setCode(e.target.value); setResult(null) }}
          spellCheck={false}
          rows={6}
          className="w-full rounded-lg p-3 text-[13px] resize-y outline-none font-mono"
          style={{ background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(255,255,255,0.09)', color: '#a5d6ff' }}
        />
      )}

      {challenge.type === 'multiple_choice' && (
        <div className="flex flex-col gap-2">
          {challenge.options?.map((opt, i) => (
            <button
              key={i}
              onClick={() => { setSelectedOption(i); setResult(null) }}
              className="text-left px-4 py-2.5 rounded-lg text-sm transition-all"
              style={{
                background: selectedOption === i ? 'rgba(13,148,136,0.2)'          : 'rgba(255,255,255,0.03)',
                border:     selectedOption === i ? '1px solid rgba(45,212,191,0.4)' : '1px solid var(--color-bg-glass-strong)',
                color:      selectedOption === i ? '#e2f8f5'                        : 'rgba(255,255,255,0.7)',
              }}
            >
              {opt}
            </button>
          ))}
        </div>
      )}

      {challenge.type === 'fill_blank' && (
        <input
          type="text"
          value={fillValue}
          onChange={(e) => { setFillValue(e.target.value); setResult(null) }}
          placeholder="Type your answer…"
          className="px-4 py-2.5 rounded-lg text-sm outline-none"
          style={{ background: 'var(--color-bg-glass)', border: '1px solid rgba(255,255,255,0.09)', color: 'rgba(255,255,255,0.85)' }}
        />
      )}

      {result && (
        <div
          className="flex items-start gap-2 px-4 py-3 rounded-lg text-sm"
          style={{
            background: result.passed ? 'rgba(13,148,136,0.12)'           : 'rgba(239,68,68,0.1)',
            border:     result.passed ? '1px solid rgba(45,212,191,0.25)' : '1px solid rgba(239,68,68,0.25)',
          }}
        >
          {result.passed
            ? <CheckCircle2 size={16} style={{ color: 'var(--color-success)', flexShrink: 0, marginTop: 1 }} />
            : <XCircle      size={16} style={{ color: 'var(--color-danger)', flexShrink: 0, marginTop: 1 }} />}
          <div className="flex flex-col gap-1 min-w-0">
            {result.passed ? (
              <span style={{ color: '#6ee7b7' }}>Correct!</span>
            ) : result.error ? (
              <>
                <span style={{ color: '#fca5a5' }}>Python error:</span>
                <pre
                  className="text-[11px] mt-1 whitespace-pre-wrap break-words font-mono"
                  style={{ color: 'var(--color-danger)', opacity: 0.85 }}
                >
                  {result.error}
                </pre>
              </>
            ) : (
              <>
                <span style={{ color: '#fca5a5' }}>Not quite.</span>
                {challenge.expectedOutput != null && result.userOutput != null && (
                  <div className="mt-1 text-xs" style={{ color: 'rgba(255,255,255,0.4)' }}>
                    Expected: <code style={{ color: '#6ee7b7' }}>{challenge.expectedOutput}</code>
                    {' · '}Got: <code style={{ color: 'var(--color-danger)' }}>{result.userOutput}</code>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {!result?.passed && (
        <button
          onClick={handleRun}
          disabled={loading || !canCheck}
          className="py-2.5 rounded-lg text-sm font-semibold disabled:opacity-40"
          style={{ background: '#0d9488', color: '#fff', cursor: loading ? 'default' : 'pointer' }}
        >
          {loading ? 'Running…' : challenge.type === 'code_run' ? 'Run' : 'Check'}
        </button>
      )}

      {result?.passed && (
        <button onClick={onComplete} className="py-2.5 rounded-lg text-sm font-semibold" style={{ background: '#0d9488', color: '#fff' }}>
          Continue →
        </button>
      )}

      {MAX_HINTS > 0 && !result?.passed && (
        <div>
          {hintsShown < MAX_HINTS && (
            <button
              onClick={() => setHintsShown((n) => n + 1)}
              className="flex items-center gap-1 text-xs"
              style={{ color: 'rgba(255,255,255,0.35)' }}
            >
              <ChevronDown size={12} /> Show hint ({hintsShown + 1} of {MAX_HINTS})
            </button>
          )}
          {challenge.hints.slice(0, hintsShown).map((hint, i) => (
            <p key={i} className="text-xs mt-1 pl-4" style={{ color: 'rgba(255,255,255,0.45)' }}>
              💡 {hint}
            </p>
          ))}
        </div>
      )}

      {showSolution && (
        <div className="rounded-lg p-4" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--color-border-subtle)' }}>
          <p className="text-[11px] font-semibold uppercase tracking-wide mb-2" style={{ color: 'rgba(255,255,255,0.3)' }}>Solution</p>
          <pre className="text-[13px] whitespace-pre-wrap font-mono" style={{ color: '#a5d6ff' }}>
            {challenge.solution}
          </pre>
        </div>
      )}

      <button onClick={onSkip} className="text-center text-xs" style={{ color: 'rgba(255,255,255,0.2)' }}>
        Skip lesson
      </button>
    </div>
  )
}
