// src/pointzero/main.jsx — entry point of the standalone PointZero app.
// Loaded by pointzero.html; built by vite.pointzero.config.js. FlowAgent's
// entry (src/main.jsx → App.jsx) is not imported anywhere in this tree.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
// Phase 2 keeps the venture views' current styles; Phase 4 replaces this with
// PointZero's own light-mode tokens.
import '../index.css'
import PointZeroApp from './PointZeroApp.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <PointZeroApp />
    </BrowserRouter>
  </StrictMode>,
)
