// src/pointzero/design/components/Generating.jsx — what the screen shows while
// the AI is generating (user, 2026-12-02): "always scroll down to where the AI
// generation is happening and show a progress animation".
//
// <Generating> is placed where the new content will appear. When it appears
// it scrolls itself into view; while `follow` changes (streamed text growing)
// it keeps itself in view, until the person scrolls, swipes or uses the
// keyboard to move away, so it never fights them. It shows a sweeping
// progress bar, the step in words, how long it has taken, an optional Stop,
// and (with `lines`) shimmering placeholder lines for the content to come.
// With reduced motion the bar stays still and scrolling jumps.

import { useEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Skeleton } from './Misc.jsx'

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Keep `ref` in view: once at start, then whenever `dep` changes, until the person moves the page themself. */
function useFollowGeneration(ref, active, dep) {
  const left = useRef(false)
  useEffect(() => {
    if (!active) return undefined
    left.current = false
    const away = (e) => {
      // Keys that only type into a field are not "moving away".
      if (e.type === 'keydown' && !['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) return
      if (e.type === 'keydown' && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName ?? '')) return
      left.current = true
    }
    window.addEventListener('wheel', away, { passive: true })
    window.addEventListener('touchmove', away, { passive: true })
    window.addEventListener('keydown', away)
    return () => {
      window.removeEventListener('wheel', away)
      window.removeEventListener('touchmove', away)
      window.removeEventListener('keydown', away)
    }
  }, [active])
  useEffect(() => {
    const el = ref.current
    if (!active || !el || left.current || typeof el.scrollIntoView !== 'function') return
    const r = el.getBoundingClientRect?.()
    // Already fully on screen (below the sticky header): leave the page where it is.
    if (r && r.top >= 120 && r.bottom <= window.innerHeight - 16) return
    el.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'nearest' })
  }, [active, dep]) // eslint-disable-line react-hooks/exhaustive-deps
}

function Elapsed({ since }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const s = Math.max(0, Math.round((now - since) / 1000))
  return <span className="font-data">{s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`}</span>
}

/**
 * `label` says what is happening ("Drafting hypotheses from Define…");
 * `follow` is anything that changes as content arrives; `lines` the number of
 * placeholder lines (0 when the content itself is already streaming in);
 * `action` an optional Stop button; `since` when it started, if before this showed.
 */
export function Generating({ label, follow = null, lines = 3, action = null, since = null, className = '' }) {
  const ref = useRef(null)
  const [mounted] = useState(() => Date.now())
  useFollowGeneration(ref, true, follow)
  return (
    <div ref={ref} role="status" aria-live="polite" data-pz-generating=""
      className={`flex scroll-mb-6 scroll-mt-[calc(var(--pz-sprint-top,56px)+16px)] flex-col gap-3 rounded-md border border-copilot bg-copilot-tint p-4 shadow-card ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles size={16} strokeWidth={1.5} className="text-copilot" aria-hidden="true" />
        <span className="text-body text-ink">{label}</span>
        <span className="ml-auto flex items-center gap-2 text-caption font-normal text-ink-soft">
          <span>Elapsed <Elapsed since={since ? new Date(since).getTime() || mounted : mounted} /></span>
          {action}
        </span>
      </div>
      <div className="h-1 overflow-hidden rounded-xs bg-line" aria-hidden="true">
        <div className="pz-progress-bar h-full rounded-xs bg-primary" />
      </div>
      {lines > 0 && (
        <div className="flex flex-col gap-2" aria-hidden="true">
          {Array.from({ length: lines }, (_, i) => <Skeleton key={i} className={`h-3 ${['w-full', 'w-11/12', 'w-3/4', 'w-5/6'][i % 4]}`} />)}
        </div>
      )}
    </div>
  )
}
