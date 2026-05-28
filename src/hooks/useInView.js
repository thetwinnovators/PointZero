// src/hooks/useInView.js
// IntersectionObserver hook. Returns [ref, inView]. Latches to `true` once
// visible so we don't tear down a streaming LLM call when the user scrolls away.
import { useEffect, useRef, useState } from 'react'

export function useInView({ rootMargin = '200px 0px', threshold = 0, once = true } = {}) {
  const ref = useRef(null)
  const [inView, setInView] = useState(false)

  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') {
      setInView(true) // SSR / unsupported → assume visible
      return
    }
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true)
          if (once) obs.disconnect()
        } else if (!once) {
          setInView(false)
        }
      },
      { rootMargin, threshold },
    )
    obs.observe(ref.current)
    return () => obs.disconnect()
  }, [rootMargin, threshold, once])

  return [ref, inView]
}
