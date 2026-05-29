import { useEffect, useState } from 'react'

/**
 * Slim top-of-viewport progress bar shown while a lazy route chunk is being
 * fetched. The bar animates via a CSS keyframe defined in index.css.
 */
export default function RouteLoadingBar() {
  const [active, setActive] = useState(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => setActive(true))
    return () => cancelAnimationFrame(id)
  }, [])
  return (
    <>
      {active && <div className="route-loading-bar" aria-hidden="true" />}
      <div className="min-h-[200px] flex items-start justify-start p-8 gap-3 opacity-30">
        <div className="w-32 h-4 rounded-md bg-white/10 animate-pulse" />
        <div className="w-20 h-4 rounded-md bg-white/10 animate-pulse [animation-delay:150ms]" />
      </div>
    </>
  )
}
