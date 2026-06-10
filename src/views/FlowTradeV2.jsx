// src/views/FlowTradeV2.jsx
// Route view for the Flow Trade V2 UI/UX preview.
// Lives at /flow-trade-v2. Read-only mock-data preview — no live daemon required.
// Once the design is approved this route will be migrated to replace /flow-trade.
import { V2Shell } from '../flow-trade/v2/V2Shell.jsx'

export default function FlowTradeV2() {
  return <V2Shell />
}
