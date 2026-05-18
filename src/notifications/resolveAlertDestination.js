// src/notifications/resolveAlertDestination.js

const SOURCE_ROUTES = {
  scheduler: (sourceId) => sourceId ? `/flowtask?taskId=${sourceId}` : '/flowtask',
  operator:  (sourceId) => sourceId ? `/operator?jobId=${sourceId}`  : null,
  launcher:  ()         => '/system',
  user:      ()         => null,
}

/**
 * Returns a browser route string for navigating to the context of an alert.
 * Falls back to /alerts/:id for unknown source types or missing sourceId.
 */
export function resolveAlertDestination(alert) {
  const { id, sourceType, sourceId } = alert
  const resolver = SOURCE_ROUTES[sourceType]
  if (resolver) {
    const route = resolver(sourceId)
    if (route) return route
  }
  return `/alerts/${id}`
}
