// Stand-in for src/opportunity-radar/storage/radarStorage.ts in the PointZero
// build. Opportunity Radar is a FlowAgent app; in FlowAgent its signals ride
// along to Idea Scout. PointZero's scout works from PointZero's own sprints
// (decision D4), so there are no radar signals to send.
export function loadSignals() { return [] }
export function loadClusters() { return [] }
