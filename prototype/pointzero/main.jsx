// prototype/pointzero/main.jsx — the single-file prototype's entry.
// The real app (src/pointzero), with its server answered inside the page.
// Order matters: the address helpers and the in-page server are in place
// before any of the app's modules run.
import { canChangeAddress, startAddress } from './routing.js'
import './fakeServer.js'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter, MemoryRouter } from 'react-router-dom'
import '../../src/pointzero/app.css'
import PointZeroApp from '../../src/pointzero/PointZeroApp.jsx'
import PrototypeNote from './PrototypeNote.jsx'
import MemoryAddress from './MemoryAddress.jsx'

const app = <><PointZeroApp /><PrototypeNote /></>

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {canChangeAddress
      ? <HashRouter>{app}</HashRouter>
      // Inside an embedded frame that refuses address changes (claude.ai's viewer): same app, address in memory.
      : <MemoryRouter initialEntries={[startAddress()]}><MemoryAddress />{app}</MemoryRouter>}
  </StrictMode>,
)
