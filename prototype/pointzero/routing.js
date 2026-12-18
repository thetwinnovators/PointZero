// prototype/pointzero/routing.js — the page's address, read from the hash.
// A file opened from disk cannot change its path, so the prototype routes on
// the part after #. The build rewrites the app's few reads of
// window.location.pathname and .search to these (build.mjs).
//
// Some viewers show the file inside an embedded frame (about:srcdoc, as
// claude.ai does), where the page may not change its own address at all: the
// browser refuses with a SecurityError. There the prototype keeps its address
// in memory instead (main.jsx), and these read that.
const fromHash = () => {
  const h = window.location.hash.replace(/^#/, '')
  const i = h.indexOf('?')
  return { pathname: (i >= 0 ? h.slice(0, i) : h) || '/', search: i >= 0 ? h.slice(i) : '' }
}

/** Whether this page may change its address the way the router does (a relative '#/...'). */
export const canChangeAddress = (() => {
  try {
    window.history.replaceState(window.history.state, '', window.location.hash || '#/')
    return true
  } catch { return false }
})()

let inMemory = null
/** Set by main.jsx while the address is kept in memory. */
export const setMemoryAddress = (loc) => { inMemory = loc }
export const startAddress = () => { const { pathname, search } = fromHash(); return pathname + search }

window.__pzPath = () => (inMemory ?? fromHash()).pathname
window.__pzSearch = () => (inMemory ?? fromHash()).search
