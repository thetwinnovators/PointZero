// prototype/pointzero/routing.js — the page's address, read from the hash.
// A file opened from disk cannot change its path, so the prototype routes on
// the part after #. The build rewrites the app's few reads of
// window.location.pathname and .search to these (vite.config.js).
window.__pzPath = () => (window.location.hash.replace(/^#/, '').split('?')[0]) || '/'
window.__pzSearch = () => { const h = window.location.hash; const i = h.indexOf('?'); return i >= 0 ? h.slice(i) : '' }
