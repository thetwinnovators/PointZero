// Stand-in for src/components/chat/VtBadge.jsx in the PointZero build.
//
// The real badge shows a VirusTotal scan next to links in chat markdown. It
// reads and writes the global FlowAgent store, and importing that store starts
// its sync loops (state push/pull, a 10 s poll, knowledge refresh). PointZero
// renders the same markdown without the badge.
export function VtBadge() { return null }
export default VtBadge
