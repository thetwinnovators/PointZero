// src/components/memory/ContextMap.jsx
// Isometric AI context map — Flow AI sphere at centre, 6 knowledge-source nodes
// orbit it. Animated floating sphere + glow, flowing dashed connection lines.
import React, { useState } from 'react'
import {
  Pin, BookOpen, Cpu, EyeOff, Zap,
  Globe, Package, Bot, X,
} from 'lucide-react'

// ── Keyframe CSS (injected once per page) ─────────────────────────────────────

const ANIM_CSS = `
@keyframes cm-float {
  0%,100% { transform: translateY(0px);   }
  50%      { transform: translateY(-9px);  }
}
@keyframes cm-pulse {
  0%,100% { opacity: .38; transform: translate(-50%,-50%) scale(1);    }
  50%      { opacity: .72; transform: translate(-50%,-50%) scale(1.12); }
}
@keyframes cm-flow0 { from{stroke-dashoffset:28} to{stroke-dashoffset:0} }
@keyframes cm-flow1 { from{stroke-dashoffset:28} to{stroke-dashoffset:0} }
@keyframes cm-flow2 { from{stroke-dashoffset:28} to{stroke-dashoffset:0} }
@keyframes cm-flow3 { from{stroke-dashoffset:28} to{stroke-dashoffset:0} }
@keyframes cm-flow4 { from{stroke-dashoffset:28} to{stroke-dashoffset:0} }
@keyframes cm-flow5 { from{stroke-dashoffset:28} to{stroke-dashoffset:0} }
`

// ── Diagram coordinate system ─────────────────────────────────────────────────
// SVG viewBox = 1000 × 520. Container paddingTop = 52% (aspect 1000/520).
// Node positions (px, py) are given as % of container → vb coords (vx, vy).

const VBW = 1000, VBH = 520
const SPH_PCT = { cx: 50, cy: 50 }                      // sphere centre as %
const SX = (SPH_PCT.cx / 100) * VBW   // 500
const SY = (SPH_PCT.cy / 100) * VBH   // 218.4

// Six source nodes — 3 left, 3 right, sphere centre.
// py rows: 18 (upper) · 50 (mid, same height as sphere) · 82 (lower)
const RAW_NODES = [
  {
    id:    'llm',
    px: 86, py: 18,
    color: '#8b5cf6',
    icon:  Cpu,
    label: 'LLM Knowledge',
    sub:   'Ollama · Local models',
    desc:  'Base reasoning and generation from locally-run Ollama models (Llama 3, Mistral, etc.). Powers every AI response regardless of other context sources.',
    badgeFn: () => 'Always active',
  },
  {
    id:    'search',
    px: 86, py: 50,
    color: '#06b6d4',
    icon:  Globe,
    label: 'Web Search',
    sub:   'SearXNG · Jina Reader',
    desc:  'Live search via SearXNG aggregator and Jina content reader. Results surface in: Discover feed, Search view, and Signals. Saved articles land in Knowledge Base → Saves. Topics found here can be followed via Discover. The "research a topic" Flow AI command runs a full web search → Jina extraction → Ollama summarisation pipeline and saves the result directly to Documents.',
    badgeFn: () => 'On demand',
  },
  {
    id:    'signals',
    px: 86, py: 82,
    color: '#a78bfa',
    icon:  Zap,
    label: 'Behaviour Log',
    sub:   'Searches · Notes · Views',
    desc:  'Signal types logged: search queries, article saves & dismissals, topic follows & unfollows, document views, note entries, URL additions, and topic browsing patterns. Used for interest-graph inference and search ranking — never injected into AI prompts.',
    badgeFn: (p) => `${p.searchCount + p.noteCount} signals`,
  },
  {
    id:    'knowledge',
    px: 14, py: 82,
    color: '#10b981',
    icon:  BookOpen,
    label: 'Knowledge Base',
    sub:   'Topics · Docs · Saves · URLs',
    desc:  'Source types: followed topics, saved articles, uploaded documents (PDF · text · markdown), manually added URLs, and pinned research notes. Ranked by recency and relevance — highest-scoring sources are pulled into AI context when relevant.',
    badgeFn: (p) => `${p.followedTotal + p.savedCount + p.addedCount + p.documentCount} sources`,
  },
  {
    id:    'memory',
    px: 14, py: 50,
    color: '#f59e0b',
    icon:  Pin,
    label: 'User Identity',
    sub:   'Pinned prefs · Working rules',
    desc:  'Entry types: pinned facts (always injected), topic interest rules, preferred source domains, avoided sources, personal tech stack, tone & response style prefs, and working context notes. Managed in the Working Memory panel.',
    badgeFn: (p) => `${p.identityMemory.length + p.workingMemory.length} entries`,
  },
  {
    id:    'tools',
    px: 14, py: 18,
    color: '#64748b',
    icon:  Package,
    label: 'Tool Agents',
    sub:   'Docker · Code · APIs',
    desc:  'Planned tools: code execution sandbox, local file reader/writer, shell runner, GitHub API, Notion API, calendar & email hooks, web scraper, image analyser, and custom HTTP connectors. Ships in Operator Phase 3 alongside the Goal Interpreter.',
    badgeFn: () => 'Phase 3',
    muted: true,
  },
]

// Derive SVG viewBox coordinates from % positions
const NODES = RAW_NODES.map((n) => ({
  ...n,
  vx: (n.px / 100) * VBW,
  vy: (n.py / 100) * VBH,
}))

// ── Source node card ──────────────────────────────────────────────────────────

function SourceNode({ node, p, onOpen }) {
  const [hov, setHov] = useState(false)
  const Icon  = node.icon
  const badge = node.badgeFn(p)
  const { color: col, muted } = node

  return (
    <div
      style={{
        position: 'absolute',
        left: `${node.px}%`,
        top:  `${node.py}%`,
        transform: hov
          ? 'translate(-50%,-50%) translateY(-4px)'
          : 'translate(-50%,-50%)',
        width: 152,
        background:  muted ? 'rgba(255,255,255,0.025)' : `${col}12`,
        border:      `1px solid ${muted ? 'rgba(255,255,255,0.07)' : col + '2e'}`,
        borderRadius: 12,
        padding: '10px 13px',
        cursor: 'pointer',
        transition: 'transform 0.22s ease, box-shadow 0.22s ease',
        boxShadow: hov && !muted ? `0 10px 32px ${col}22, 0 0 0 1px ${col}18` : 'none',
        userSelect: 'none',
        zIndex: hov ? 20 : 2,
      }}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
      onClick={() => onOpen(node, badge)}
    >
      {/* Icon + label */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 5 }}>
        <div style={{
          width: 28, height: 28, borderRadius: 8, flexShrink: 0,
          background: muted ? 'rgba(255,255,255,0.04)' : `${col}1a`,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <Icon size={13} style={{ color: muted ? 'rgba(255,255,255,0.22)' : col }} />
        </div>
        <div style={{
          fontSize: 11, fontWeight: 700, lineHeight: 1.25,
          color: muted ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.88)',
        }}>
          {node.label}
        </div>
      </div>

      {/* Sub-label */}
      <div style={{
        fontSize: 9, lineHeight: 1.45, marginBottom: 7,
        color: muted ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.38)',
      }}>
        {node.sub}
      </div>

      {/* Badge */}
      <span style={{
        display: 'inline-block', fontSize: 8, padding: '2px 7px',
        borderRadius: 5, fontWeight: 600,
        background: muted ? 'rgba(255,255,255,0.04)' : `${col}16`,
        color:      muted ? 'rgba(255,255,255,0.22)' : col,
        border:     `1px solid ${muted ? 'rgba(255,255,255,0.07)' : col + '2a'}`,
      }}>
        {badge}
      </span>
    </div>
  )
}

// ── Animated centre sphere ────────────────────────────────────────────────────

function CenterSphere({ totalItems }) {
  return (
    <div style={{
      position: 'absolute',
      left: `${SPH_PCT.cx}%`,
      top:  `${SPH_PCT.cy}%`,
      transform: 'translate(-50%, -50%)',
      zIndex: 10,
    }}>
      {/* Outer pulse ring (does NOT float) */}
      <div style={{
        position: 'absolute',
        left: '50%', top: '50%',
        width: 168, height: 168,
        borderRadius: '50%',
        background: 'radial-gradient(circle, rgba(99,102,241,0.16) 0%, transparent 65%)',
        animation: 'cm-pulse 3.6s ease-in-out infinite',
      }} />

      {/* Layout group — label above, sphere below */}
      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>

        {/* Label above sphere */}
        <div style={{ textAlign: 'center', marginBottom: 10, whiteSpace: 'nowrap', pointerEvents: 'none' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'rgba(255,255,255,0.84)', letterSpacing: '0.01em' }}>
            Flow AI
          </div>
          {/* "N context items" read as though all N reach the model. They
              cannot: retrieval takes the top 5 documents per query and the
              model runs at a 4096-token window, so the pool and what is
              actually sent are different numbers and both belong here. */}
          <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.3)', marginTop: 2 }}>
            {totalItems} available · top 5 retrieved per question
          </div>
        </div>

        {/* Sphere wrapper — shadow and body stay paired so shadow centers on sphere */}
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {/* Oval shadow — fixed, does NOT float */}
          <div style={{
            position: 'absolute',
            left: '50%', top: '50%',
            transform: 'translate(-50%, -30%)',
            width: 134, height: 62,
            borderRadius: '50%',
            background: 'radial-gradient(ellipse, rgba(99,102,241,0.18) 0%, rgba(99,102,241,0.07) 55%, transparent 80%)',
            boxShadow: '0 0 28px rgba(99,102,241,0.35), 0 0 56px rgba(99,102,241,0.12)',
            pointerEvents: 'none',
          }} />

          {/* Sphere body — floats independently */}
          <div style={{
            width: 78, height: 78,
            borderRadius: '50%',
            background: 'radial-gradient(circle at 34% 34%, rgba(167,139,250,0.97), rgba(99,102,241,0.86), rgba(59,130,246,0.48))',
            boxShadow: '0 0 0 1px rgba(139,92,246,0.5), 0 2px 20px rgba(99,102,241,0.4), inset 0 1px 0 rgba(255,255,255,0.35)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            position: 'relative', zIndex: 1,
            animation: 'cm-float 4s ease-in-out infinite',
          }}>
            <Bot size={26} style={{ color: 'white', opacity: 0.92, filter: 'drop-shadow(0 0 5px rgba(255,255,255,0.45))' }} />
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Connection line ───────────────────────────────────────────────────────────

function ConnLine({ node, index }) {
  const { vx, vy, color, muted } = node
  const dur = (2.2 + (index * 0.35)).toFixed(2)

  // Offset endpoints so lines stop at card edge and sphere edge, not their centres
  const dx = SX - vx, dy = SY - vy
  const dist = Math.sqrt(dx * dx + dy * dy)
  const nx = dx / dist, ny = dy / dist
  const x0 = vx + nx * 90,  y0 = vy + ny * 90   // card edge
  const x1 = SX - nx * 54,  y1 = SY - ny * 54   // sphere edge

  const cpx = (x0 + x1) / 2 + nx * dist * 0.04
  const cpy = (y0 + y1) / 2 + ny * dist * 0.04
  const d   = `M ${x0} ${y0} Q ${cpx} ${cpy} ${x1} ${y1}`

  return (
    <g>
      {/* Glow under-layer */}
      <path d={d} fill="none"
        stroke={muted ? 'rgba(255,255,255,0.04)' : color}
        strokeWidth={5}
        strokeOpacity={muted ? 0.04 : 0.14}
      />
      {/* Animated dashed flow line */}
      <path d={d} fill="none"
        stroke={muted ? 'rgba(255,255,255,0.08)' : color}
        strokeWidth={1.6}
        strokeOpacity={muted ? 0.08 : 0.52}
        strokeDasharray="7 4"
        style={{
          animation: muted ? 'none' : `cm-flow${index % 6} ${dur}s linear infinite`,
        }}
      />
      {/* Terminal dot at card edge */}
      {!muted && (
        <circle cx={x0} cy={y0} r={2.8} fill={color} fillOpacity={0.45} />
      )}
    </g>
  )
}

// ── Node detail modal ────────────────────────────────────────────────────────

function NodeModal({ node, badge, onClose }) {
  if (!node) return null
  const Icon = node.icon
  const { color: col, muted } = node
  const c = muted ? 'rgba(255,255,255,0.4)' : col

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        background: 'rgba(0,0,0,0.65)',
        backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: 420, maxWidth: '90vw',
          background: 'rgba(10,11,22,0.97)',
          border: `1px solid ${muted ? 'rgba(255,255,255,0.09)' : col + '35'}`,
          borderRadius: 18,
          padding: '28px 28px 24px',
          boxShadow: `0 24px 64px rgba(0,0,0,0.7), 0 0 0 1px ${muted ? 'rgba(255,255,255,0.04)' : col + '18'}`,
          position: 'relative',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Close */}
        <button
          onClick={onClose}
          style={{
            position: 'absolute', top: 14, right: 14,
            background: 'rgba(255,255,255,0.06)', border: 'none',
            borderRadius: 8, width: 28, height: 28,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'pointer', color: 'rgba(255,255,255,0.4)',
          }}
        >
          <X size={13} />
        </button>

        {/* Icon + title */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16 }}>
          <div style={{
            width: 46, height: 46, borderRadius: 13, flexShrink: 0,
            background: muted ? 'rgba(255,255,255,0.05)' : `${col}1a`,
            border: `1px solid ${muted ? 'rgba(255,255,255,0.08)' : col + '30'}`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <Icon size={20} style={{ color: c }} />
          </div>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'rgba(255,255,255,0.92)', lineHeight: 1.2 }}>
              {node.label}
            </div>
            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)', marginTop: 3 }}>
              {node.sub}
            </div>
          </div>
        </div>

        {/* Description */}
        <p style={{
          fontSize: 13, lineHeight: 1.65,
          color: 'rgba(255,255,255,0.62)',
          marginBottom: 18,
        }}>
          {node.desc}
        </p>

        {/* Badge */}
        <span style={{
          display: 'inline-block', fontSize: 11, padding: '4px 12px',
          borderRadius: 7, fontWeight: 600,
          background: muted ? 'rgba(255,255,255,0.05)' : `${col}18`,
          color: c,
          border: `1px solid ${muted ? 'rgba(255,255,255,0.08)' : col + '30'}`,
        }}>
          {badge}
        </span>
      </div>
    </div>
  )
}

// ── Health tip ────────────────────────────────────────────────────────────────

function HealthTip({ active, label, tip, color, pill }) {
  return (
    <div
      className="rounded-xl p-4 flex items-start gap-3"
      style={{
        background: active ? `${color}08` : 'rgba(255,255,255,0.02)',
        border: `1px solid ${active ? `${color}20` : 'rgba(255,255,255,0.05)'}`,
      }}
    >
      <div className="w-2 h-2 rounded-full flex-shrink-0 mt-1.5"
        style={{ background: active ? color : 'rgba(255,255,255,0.1)' }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
          <div className="text-[12px] font-semibold text-white/62">{label}</div>
          {pill && (
            <span style={{
              fontSize: 9, padding: '1px 7px', borderRadius: 999,
              background: `${pill.color}10`,
              border: `1px solid ${pill.color}30`,
              color: pill.color,
              letterSpacing: '0.02em',
              flexShrink: 0,
            }}>{pill.label}</span>
          )}
        </div>
        <div className="text-[11px] text-white/32 leading-snug">{tip}</div>
      </div>
    </div>
  )
}

// ── Ephemeral note ────────────────────────────────────────────────────────────

function EphemeralNote({ label, note }) {
  return (
    <div className="flex items-start gap-3 py-3.5 px-4 rounded-xl"
      style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)' }}
    >
      <EyeOff size={12} className="text-white/18 flex-shrink-0 mt-0.5" />
      <div>
        <div className="text-[12px] font-semibold text-white/38 mb-0.5">{label}</div>
        <div className="text-[11px] text-white/22 leading-snug">{note}</div>
      </div>
    </div>
  )
}

// ── Main export ───────────────────────────────────────────────────────────────

export default function ContextMap({
  identityMemory = [],
  workingMemory  = [],
  followedTotal  = 0,
  savedCount     = 0,
  addedCount     = 0,
  documentCount  = 0,
  searchCount    = 0,
  noteCount      = 0,
}) {
  const [activeNode, setActiveNode] = useState(null)
  const [activeBadge, setActiveBadge] = useState('')

  const knowledgeTotal = followedTotal + savedCount + addedCount + documentCount
  const totalItems     = identityMemory.length + workingMemory.length + knowledgeTotal

  const p = { identityMemory, workingMemory, followedTotal, savedCount, addedCount, documentCount, searchCount, noteCount, knowledgeTotal }

  const AMBER  = 'rgba(245,158,11,0.9)'
  const TEAL   = 'rgba(20,184,166,0.9)'
  const VIOLET = 'rgba(139,92,246,0.9)'
  const INDIGO = 'rgba(99,102,241,0.9)'

  return (
    <div className="py-4 select-none">
      <style>{ANIM_CSS}</style>
      <NodeModal node={activeNode} badge={activeBadge} onClose={() => setActiveNode(null)} />

      {/* ── Diagram + Stats side-by-side ─────────────────────────────────────── */}
      <div style={{ display: 'flex', gap: 28, alignItems: 'flex-start' }}>

        {/* Diagram — takes ~65% of the row */}
        <div style={{ flex: '0 0 65%', minWidth: 0 }}>
          {/* paddingTop=52% → aspect ratio 1000:520 matches SVG viewBox */}
          <div style={{ position: 'relative', paddingTop: '52%', width: '100%' }}>
            <div style={{ position: 'absolute', inset: 0 }}>

              {/* Background SVG — dot grid + connection lines */}
              <svg
                viewBox={`0 0 ${VBW} ${VBH}`}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
                preserveAspectRatio="xMidYMid meet"
              >
                {/* Subtle dot-grid for the isometric floor feel */}
                <defs>
                  <pattern id="cm-dotgrid" x="0" y="0" width="48" height="48" patternUnits="userSpaceOnUse">
                    <circle cx="24" cy="24" r="1.1" fill="rgba(255,255,255,0.04)" />
                  </pattern>
                  {/* Radial fade mask so grid fades at edges */}
                  <radialGradient id="cm-fade" cx="50%" cy="50%" r="50%">
                    <stop offset="0%"   stopColor="white" stopOpacity="0.9" />
                    <stop offset="75%"  stopColor="white" stopOpacity="0.3" />
                    <stop offset="100%" stopColor="white" stopOpacity="0"   />
                  </radialGradient>
                  <mask id="cm-fade-mask">
                    <rect width={VBW} height={VBH} fill="url(#cm-fade)" />
                  </mask>
                </defs>
                <rect width={VBW} height={VBH} fill="url(#cm-dotgrid)" mask="url(#cm-fade-mask)" />

                {/* Soft glow ring behind sphere — offset matches shadow translate(-50%,-30%) */}
                <ellipse cx={SX} cy={SY + 16} rx={90} ry={55}
                  fill="rgba(99,102,241,0.07)" />
                <ellipse cx={SX} cy={SY + 16} rx={140} ry={82}
                  fill="rgba(99,102,241,0.04)" />

                {/* Connection lines — rendered below nodes */}
                {NODES.map((n, i) => (
                  <ConnLine key={n.id} node={n} index={i} />
                ))}
              </svg>

              {/* Source node HTML cards */}
              {NODES.map((n) => (
                <SourceNode key={n.id} node={n} p={p}
                  onOpen={(node, badge) => { setActiveNode(node); setActiveBadge(badge) }}
                />
              ))}

              {/* Animated centre sphere */}
              <CenterSphere totalItems={totalItems} />

            </div>
          </div>
        </div>

        {/* Context health strip — stacked vertically on the right */}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 6 }}>
          <HealthTip
            active={identityMemory.length > 0}
            label="Identity layer"
            color={AMBER}
            pill={{ label: 'You', color: '#f59e0b' }}
            tip={
              identityMemory.length > 0
                ? `${identityMemory.length} pinned ${identityMemory.length === 1 ? 'entry is' : 'entries are'} always sent to Flow AI.`
                : 'Pin memory entries to permanently anchor your preferences in every conversation.'
            }
          />
          <HealthTip
            active={workingMemory.length >= 3}
            label="Working memory"
            color={TEAL}
            pill={{ label: 'Model', color: '#8b5cf6' }}
            tip={
              workingMemory.length >= 3
                ? `${workingMemory.length} rules covering your preferences and research focus.`
                : 'Add source preferences, topic rules, or research entries to improve AI quality.'
            }
          />
          <HealthTip
            active={knowledgeTotal >= 5}
            label="Knowledge base"
            color={INDIGO}
            pill={{ label: 'Web', color: '#06b6d4' }}
            tip={
              knowledgeTotal >= 5
                ? `${knowledgeTotal} items — topics, documents, saves, and URLs all in scope.`
                : "Follow topics, save articles, or paste documents to enrich Flow AI's knowledge."
            }
          />
          <HealthTip
            active={searchCount >= 5}
            label="Behaviour signals"
            color={VIOLET}
            pill={{ label: 'Derived', color: '#a78bfa' }}
            tip={
              searchCount >= 5
                ? `${searchCount} search queries logged — used to tune ranking and suggestions.`
                : 'Your search history and notes are logged to improve search ranking over time.'
            }
          />
        </div>

      </div>{/* end side-by-side row */}

      {/* ── What's NOT in context ─────────────────────────────────────────────── */}
      <div className="mt-6">
        <div className="text-[10px] uppercase tracking-widest text-white/20 mb-3 flex items-center gap-2">
          <EyeOff size={10} className="text-white/18" />
          Not included — ephemeral, never stored
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <EphemeralNote
            label="Live web search results"
            note="Results from SearXNG and Jina are shown in-app but never persisted. Only your search query text is logged as a behaviour signal."
          />
          <EphemeralNote
            label="Document content bodies"
            note="Document metadata is indexed; full-text retrieval into chat context is Phase 2. Exception: research summaries generated by the 'research a topic' command are saved as plain-text documents and are immediately in scope."
          />
          <EphemeralNote
            label="Live feed & API data"
            note="Article bodies, video descriptions, and social signals are fetched on demand and never cached as persistent context."
          />
        </div>
      </div>

      <div className="mt-6 flex items-center justify-center gap-1.5">
        <Cpu size={10} className="text-white/20" />
        <span className="text-[10.5px] text-white/22">
          Data flows inward to Flow AI · Priority: Identity → Knowledge → Web → Tools → Model · Hover any node for details
        </span>
      </div>
    </div>
  )
}
