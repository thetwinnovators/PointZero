// src/components/ui/PageProgressBar.jsx
// Top-of-page progress bar. Eases 0→85% while `loading` is true (asymptotic),
// snaps to 100% and fades when loading flips false. Glass/teal brand match.
import { useEffect, useRef, useState } from 'react'

export function PageProgressBar({ loading, color = 'var(--color-topic)' }) {
  const [pct, setPct]   = useState(0)
  const [show, setShow] = useState(false)
  const raf = useRef(0)

  useEffect(() => {
    if (loading) {
      setShow(true)
      setPct(0)
      const start = performance.now()
      const tick = (now) => {
        const t = (now - start) / 1000
        // Asymptote to 85%: 1 - e^-0.6t
        setPct(85 * (1 - Math.exp(-0.6 * t)))
        raf.current = requestAnimationFrame(tick)
      }
      raf.current = requestAnimationFrame(tick)
      return () => cancelAnimationFrame(raf.current)
    }
    // loading → false: finish and fade
    setPct(100)
    const t = setTimeout(() => setShow(false), 320)
    return () => clearTimeout(t)
  }, [loading])

  if (!show) return null
  return (
    <div
      aria-hidden="true"
      style={{
        position: 'absolute', top: 0, left: 0, right: 0, height: 2, zIndex: 50,
        background: 'rgba(255,255,255,0.04)',
        opacity: pct === 100 ? 0 : 1,
        transition: 'opacity 280ms ease',
      }}
    >
      <div style={{
        height: '100%', width: `${pct}%`,
        background: `linear-gradient(90deg, transparent, ${color}, ${color})`,
        boxShadow: `0 0 10px ${color}66`,
        transition: 'width 180ms ease',
      }} />
    </div>
  )
}
