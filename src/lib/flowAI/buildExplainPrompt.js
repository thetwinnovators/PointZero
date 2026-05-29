// src/lib/flowAI/buildExplainPrompt.js
import { FEATURES }      from './flowAgentKnowledgeBase.js'
import { PAGE_REGISTRY } from '../../diagnostics/pageRegistry.js'
import { VIEW_REGISTRY } from './viewRegistry.js'

export function buildExplainPrompt({ kind, target, routeContext }) {
  const view    = VIEW_REGISTRY.find(v => v.key === target.viewId) ?? null
  const page    = PAGE_REGISTRY.find(p => p.id === target.viewId) ?? null
  const feature = target.feature ? FEATURES.find(f => f.key === target.feature.id) ?? null : null

  if (kind === 'entity') {
    const e = target.entity
    return [
      `Explain the "${e.label ?? e.id ?? e.type}" ${e.type.replace(/-/g, ' ')}`,
      view ? `on the ${view.name} page.` : '.',
      e.summary ? `Context: ${e.summary}` : '',
      `Cover: what it represents, where its data comes from, what actions are available, and 3 useful follow-ups.`,
      `Be specific to FlowAgent — do not give generic answers.`,
    ].filter(Boolean).join(' ')
  }

  // kind === 'feature'
  const name = feature?.name ?? view?.name ?? page?.label ?? target.viewId
  return [
    `Explain the "${name}" feature in FlowAgent.`,
    `Cover: purpose, when to use it, how it connects to other FlowAgent features, and 3 concrete things I can try right now.`,
    target.feature?.regionId ? `Focus specifically on the "${target.feature.regionId}" region.` : '',
    `Be specific to FlowAgent — do not give generic answers.`,
  ].filter(Boolean).join(' ')
}
