// prototype/pointzero/main.jsx — the single-file prototype's entry.
// The real app (src/pointzero), with its server answered inside the page.
// Order matters: the address helpers and the in-page server are in place
// before any of the app's modules run.
import './routing.js'
import './fakeServer.js'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import '../../src/pointzero/app.css'
import PointZeroApp from '../../src/pointzero/PointZeroApp.jsx'
import PrototypeNote from './PrototypeNote.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <HashRouter>
      <PointZeroApp />
      <PrototypeNote />
    </HashRouter>
  </StrictMode>,
)
