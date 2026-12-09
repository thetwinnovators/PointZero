// src/pointzero/main.jsx — entry point. Loaded by pointzero.html; built by
// vite.pointzero.config.js.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
// Design tokens, the light-only base, and the temporary legacy container.
import './app.css'
import PointZeroApp from './PointZeroApp.jsx'

// A new build replaces the code files, so a page opened before it asks for
// files that are gone and goes blank on the next link (user, 2026-12-09).
// Reload once to pick up the new build; at most once a minute, so a file that
// is missing for another reason shows its error instead of reloading forever.
const RELOADED = 'pz_reloaded_for_build'
window.addEventListener('vite:preloadError', (event) => {
  try {
    const last = Number(sessionStorage.getItem(RELOADED) ?? 0)
    if (Date.now() - last < 60_000) return
    sessionStorage.setItem(RELOADED, String(Date.now()))
  } catch { return }
  event.preventDefault()
  window.location.reload()
})

// Before anything reads browser storage: carry values over from the key names
// the previous release used. Loaded as its own chunk (storageMigration-*.js)
// because it is the one piece of the bundle that has to contain those names;
// the retired-name scan allows that chunk and nothing else.
async function start() {
  try {
    const { migrateStorageKeys } = await import('./lib/storageMigration.js')
    migrateStorageKeys()
  } catch { /* the app runs on defaults if storage cannot be read */ }

  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <BrowserRouter>
        <PointZeroApp />
      </BrowserRouter>
    </StrictMode>,
  )
}
start()
