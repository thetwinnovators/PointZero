// Stand-in for src/venture-intel/IntelligenceTab.jsx in the PointZero build.
// Venture Intel is a separate FlowAgent subsystem with its own daemon service
// and database; PointZero leaves it out (decision D3) and hides the tab
// (src/venture-flow/edition.js). This only keeps the import resolvable.
export default function IntelligenceTab() { return null }
