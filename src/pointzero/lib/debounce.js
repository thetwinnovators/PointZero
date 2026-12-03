// src/pointzero/lib/debounce.js
// Returns a debounced version of fn that delays invocation until after `ms`
// milliseconds have elapsed since the last call. `cancel()` drops a waiting
// call; `flush()` runs it now (and returns its result); `pending()` says
// whether one is waiting.

export function debounce(fn, ms) {
  let timerId = null
  let lastArgs = null
  function debounced(...args) {
    if (timerId !== null) clearTimeout(timerId)
    lastArgs = args
    timerId = setTimeout(() => {
      timerId = null
      const a = lastArgs
      lastArgs = null
      fn(...a)
    }, ms)
  }
  debounced.cancel = () => {
    if (timerId !== null) { clearTimeout(timerId); timerId = null }
    lastArgs = null
  }
  debounced.flush = () => {
    if (timerId === null) return undefined
    clearTimeout(timerId)
    timerId = null
    const a = lastArgs
    lastArgs = null
    return fn(...a)
  }
  debounced.pending = () => timerId !== null
  return debounced
}
