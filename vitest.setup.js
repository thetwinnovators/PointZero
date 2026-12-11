import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup, configure } from '@testing-library/react'

// The whole suite runs in parallel; under load a lazily loaded page can take
// longer than Testing Library's 1 s default to appear. 3 s keeps findBy and
// waitFor honest without failing on a busy machine.
configure({ asyncUtilTimeout: 3000 })

// jsdom has no layout, so window.scrollTo only logs "Not implemented". Pages
// scroll to the top on arrival (PointZero, 2026-12-03); tests spy on it.
if (typeof window !== 'undefined') window.scrollTo = () => {}

afterEach(() => {
  cleanup()
})
// jsdom has no ResizeObserver; charts that size themselves (Recharts'
// ResponsiveContainer) need one to render in tests. A no-op stand-in.
if (typeof window !== 'undefined' && !('ResizeObserver' in window)) {
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  globalThis.ResizeObserver = window.ResizeObserver
}
