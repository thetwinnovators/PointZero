import { useEffect } from 'react'

/**
 * Adds/removes the `in-view` class on every `.canvas-card` inside the container
 * as cards enter/leave the viewport. Uses MutationObserver to pick up cards
 * inserted after mount (pagination, filter changes).
 *
 * Direct DOM classList manipulation — zero React re-render cost.
 */
export function useInViewCards(containerRef) {
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('in-view')
          } else {
            entry.target.classList.remove('in-view')
          }
        })
      },
      { threshold: 0, rootMargin: '50px' }
    )

    function observeCards() {
      container.querySelectorAll('.canvas-card').forEach((card) => {
        intersectionObserver.observe(card)
      })
    }

    // Observe cards already in the DOM
    observeCards()

    // Re-observe when new cards are inserted (load-more, filter changes, pagination)
    const mutationObserver = new MutationObserver(observeCards)
    mutationObserver.observe(container, { childList: true, subtree: true })

    return () => {
      intersectionObserver.disconnect()
      mutationObserver.disconnect()
    }
  }, [containerRef])
}
