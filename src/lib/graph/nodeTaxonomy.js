// Tier describes where each node type sits in the data-flow hierarchy:
//
// `scale` is the radius multiplier for a node of that type. An organising node
// is drawn larger than the things organised under it, so the shape of the graph
// reads as a hierarchy before any label is available: a Topic anchors, a
// Document is a leaf. The numbers are a judgement, not a measurement, and they
// are here rather than in the renderer so there is one place to change them.
//   structure  → the organising layer (what is tracked)
//   entity     → real-world actors that produce or are associated with content
//   content    → consumed artefacts that flow into the graph
//   intelligence → derived knowledge that FlowAgent generates over time
export const NODE_TYPES = [
  { id: 'topic',         label: 'Topic',        color: '#d946ef', tier: 'structure', scale: 1.45 },
  { id: 'concept',       label: 'Concept',      color: '#94a3b8', tier: 'structure', scale: 1.25 },
  { id: 'tag',           label: 'Tag',          color: '#64748b', tier: 'structure', scale: 0.95 },
  { id: 'creator',       label: 'Creator',      color: '#14b8a6', tier: 'entity', scale: 1.20 },
  { id: 'company',       label: 'Company',      color: '#3b82f6', tier: 'entity', scale: 1.20 },
  { id: 'video',         label: 'Video',        color: '#ec4899', tier: 'content', scale: 1.00 },
  { id: 'article',       label: 'Article',      color: '#6366f1', tier: 'content', scale: 1.00 },
  { id: 'social_post',   label: 'Social Post',  color: '#8b5cf6', tier: 'content', scale: 0.80 },
  { id: 'document',      label: 'Document',     color: '#22d3ee', tier: 'content', scale: 0.78 },
  { id: 'tool',          label: 'Tool',         color: '#06b6d4', tier: 'content', scale: 1.00 },
  { id: 'memory',        label: 'Memory',       color: '#a855f7', tier: 'intelligence', scale: 1.15 },
  { id: 'signal',        label: 'Signal',       color: '#f43f5e', tier: 'intelligence', scale: 1.00 },
  { id: 'learning_path', label: 'Learning',     color: '#10b981', tier: 'intelligence', scale: 1.10 },
]

export const TIERS = [
  { id: 'structure',    label: 'Structure',    description: 'What is tracked'          },
  { id: 'entity',       label: 'Entities',     description: 'Who produces content'     },
  { id: 'content',      label: 'Content',      description: 'What flows into the graph' },
  { id: 'intelligence', label: 'Intelligence', description: 'What FlowAgent derives'     },
]

const BY_ID = Object.fromEntries(NODE_TYPES.map((t) => [t.id, t]))
const FALLBACK = { id: 'unknown', label: 'Unknown', color: '#94a3b8', scale: 1 }

/**
 * A node nothing connects to.
 *
 * Drawn in slate and smaller, because an orphan is a fact about the data rather
 * than a kind of node: something was ingested and never related to anything. In
 * the type colour it looks like a Topic nobody has opened; in this one it looks
 * like what it is, and a cluster of them is visible at a glance.
 *
 * ── Why the scale is 0.85 and not 0.62 ──────────────────────────────────────
 *
 * It was 0.62, and on the live graph that turned out to be a statement rather
 * than a shade: 456 of 509 nodes have no edges, so nine nodes in ten shrank at
 * once and the graph read as mostly empty. Unconnected is worth showing and is
 * not worth making a node nearly disappear over — at this size the colour still
 * separates them at a glance while they keep their place in the field.
 */
export const ORPHAN_RGB = [51, 65, 85]
export const ORPHAN_SCALE = 0.85

/** How long a newly-ingested node stays lit before settling to its type
 *  colour. Long enough to notice on a glance away, short enough not to read as
 *  a permanent state. */
export const FLASH_MS = 800

/** Blend two rgb triples. `t` of 0 is `a`, 1 is `b`. */
export function lerpRgb(a, b, t) {
  const k = t < 0 ? 0 : t > 1 ? 1 : t
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ]
}

/** The radius multiplier for a type. Unknown types sit at 1. */
export function scaleFor(typeId) {
  return (BY_ID[typeId] || FALLBACK).scale ?? 1
}

export function getTypeMeta(id) {
  return BY_ID[id] || FALLBACK
}

function hexToRgb(hex) {
  const m = hex.replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i)
  if (!m) return [148, 163, 184]
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)]
}

export const RGB = Object.fromEntries(NODE_TYPES.map((t) => [t.id, hexToRgb(t.color)]))
