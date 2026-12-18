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
import { registerScenarios } from '../../src/pointzero/core/copilot/scenarios.js'
import { SCENARIOS } from './scenarios.js'
import RECORDING from './data/recording.json'

// The sample requests come with files and evidence that .0 uploads as it works.
// You type a rough draft and .0 improves it (user, 2026-12-18): both wordings are
// the same sample. The improved one is the model's recorded answer to that draft.
const improved = (draft) => RECORDING.find((r) => /^Rewrite this problem statement/.test(r.sys) && r.text.includes(draft))?.chunks.join('').trim()
registerScenarios(SCENARIOS.map((s) => ({ ...s, also: [s.draft, improved(s.draft)].filter(Boolean) })))

const app = <><PointZeroApp /><PrototypeNote /></>

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {canChangeAddress
      ? <HashRouter>{app}</HashRouter>
      // Inside an embedded frame that refuses address changes (claude.ai's viewer): same app, address in memory.
      : <MemoryRouter initialEntries={[startAddress()]}><MemoryAddress />{app}</MemoryRouter>}
  </StrictMode>,
)
