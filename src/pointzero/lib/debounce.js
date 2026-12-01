// src/pointzero/lib/debounce.js
// Returns a debounced version of fn that delays invocation until after `ms`
// milliseconds have elapsed since the last call.

export function debounce(fn, ms) {
  let timerId = null
  function debounced(...args) {
    if (timerId !== null) clearTimeout(timerId)
    timerId = setTimeout(() => {
      timerId = null
      fn(...args)
    }, ms)
  }
  debounced.cancel = () => {
    if (timerId !== null) { clearTimeout(timerId); timerId = null }
  }
  return debounced
}
