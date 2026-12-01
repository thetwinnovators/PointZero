// Stand-in for src/context/RouteContextProvider.jsx in the PointZero build.
// The real hooks publish the current view to the Flow.AI chat, and are
// already no-ops without its provider; importing them, though, pulls in the
// Flow.AI registries. PointZero Copilot (Phase 5) gets its own context builder.
export function usePublishFocus() {}
export function usePublishViewState() {}
