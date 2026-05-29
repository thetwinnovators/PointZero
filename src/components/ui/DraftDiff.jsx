// src/components/ui/DraftDiff.jsx
import { useMemo } from 'react'
import { diff_match_patch } from 'diff-match-patch'

const DIFF_EQUAL  =  0
const DIFF_INSERT =  1
const DIFF_DELETE = -1

function computeLineDiff(original, revised) {
  const dmp = new diff_match_patch()
  const { chars1, chars2, lineArray } = dmp.diff_linesToChars_(original, revised)
  const diffs = dmp.diff_main(chars1, chars2, false)
  dmp.diff_cleanupSemantic(diffs)
  dmp.diff_charsToLines_(diffs, lineArray)
  return diffs
}

/**
 * Build a flat list of React nodes from a diff chunk, splitting on newlines to
 * insert <br /> elements for readable line breaks.
 * Each node gets a globally-unique key via the `prefix` param.
 */
function tokenNodes(text, className, prefix) {
  const lines = text.split('\n')
  const nodes = []
  lines.forEach((line, i) => {
    nodes.push(
      <span key={`${prefix}-${i}-t`} className={className ?? 'text-white/70'}>{line}</span>
    )
    if (i < lines.length - 1) {
      nodes.push(<br key={`${prefix}-${i}-br`} />)
    }
  })
  return nodes
}

export default function DraftDiff({ original, revised }) {
  const nodes = useMemo(() => {
    if (original === revised) return null

    const diffs = computeLineDiff(original ?? '', revised ?? '')
    const result = []

    diffs.forEach((diff, idx) => {
      const [op, text] = diff
      if (op === DIFF_EQUAL) {
        result.push(...tokenNodes(text, null, `eq-${idx}`))
      } else if (op === DIFF_DELETE) {
        result.push(...tokenNodes(text, 'bg-red-500/20 text-red-300 line-through', `del-${idx}`))
      } else if (op === DIFF_INSERT) {
        result.push(...tokenNodes(text, 'bg-green-500/20 text-green-300', `ins-${idx}`))
      }
    })

    return result
  }, [original, revised])

  return (
    <div
      className="w-full px-3 py-2 rounded-lg text-[12.5px] bg-[color:var(--color-surface-inset)] border border-[color:var(--color-border-default)] leading-relaxed"
      style={{ fontFamily: 'var(--font-mono, monospace)', minHeight: '14rem' }}
    >
      {nodes === null
        ? <span className="text-white/30 italic">No changes</span>
        : nodes
      }
    </div>
  )
}
