// src/views/FlowTradeV2.jsx
// Flow Trade V2 — live data wired via FlowTradeV2Provider.
import { FlowTradeV2Provider } from '../flow-trade/v2/FlowTradeV2Context.jsx'
import { ThemeProvider } from '../flow-trade/v2/ui.jsx'
import { V2Shell } from '../flow-trade/v2/V2Shell.jsx'

export default function FlowTradeV2() {
  return (
    <ThemeProvider>
      <FlowTradeV2Provider>
        <V2Shell />
      </FlowTradeV2Provider>
    </ThemeProvider>
  )
}
