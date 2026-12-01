// src/pointzero/main.jsx — entry point. Loaded by pointzero.html; built by
// vite.pointzero.config.js.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
// The current styles; Phase 4 replaces them with the light-mode design tokens.
import './styles.css'
import PointZeroApp from './PointZeroApp.jsx'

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
