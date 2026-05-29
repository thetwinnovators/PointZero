// src/lib/flowAI/explainTarget.js
export function resolveExplainTarget(targetEl) {
  const entityEl  = targetEl.closest('[data-fm-entity]')
  const featureEl = targetEl.closest('[data-fm-feature]')
  const viewEl    = targetEl.closest('[data-fm-view]')

  const viewId = viewEl?.dataset.fmView ?? null

  const entity = entityEl ? {
    type:    entityEl.dataset.fmEntity ?? '',
    id:      entityEl.dataset.fmEntityId   ?? null,
    label:   entityEl.dataset.fmEntityLabel ?? null,
    summary: entityEl.dataset.fmSummary     ?? null,
  } : null

  const feature = featureEl ? {
    id:       featureEl.dataset.fmFeature,
    regionId: featureEl.dataset.fmRegion ?? null,
  } : null

  // Fallback: if no explicit feature attr, infer from viewId
  const featureFallback = (!feature && viewId)
    ? { id: viewId, regionId: null }
    : feature

  return { viewId, entity, feature: featureFallback }
}
