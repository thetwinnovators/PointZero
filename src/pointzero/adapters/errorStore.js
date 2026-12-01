// Stand-in for src/diagnostics/errorStore.js in the PointZero build.
// The real store feeds FlowAgent's diagnostics page and imports the page
// registry of every app. The runner uses it to record empty and unparsable
// stages; here those go to the console, and the stage error itself is still
// saved on the item (stageErrors), which is what the UI reads.
export function captureError({ type, message, source } = {}) {
  console.warn(`[PointZero] ${type ?? 'error'}: ${message ?? ''}${source ? ` (${source})` : ''}`)
}
