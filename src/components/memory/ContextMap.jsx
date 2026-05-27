// src/components/memory/ContextMap.jsx
// Sitemap-style tree showing how Flow AI assembles its context from persistent storage.
// All counts are live — they reflect your current store state in real time.
import React from 'react'
import {
  Brain, Pin, Layers, BookOpen, Tag, Bookmark, Link as LinkIcon,
  FileText, Search, StickyNote, Cpu, Zap, EyeOff,
} from 'lucide-react'

// ── Primitives ────────────────────────────────────────────────────────────────

const VLine = ({ height = 28 }) => (
  <div style={{ width: 1, height, background: 'rgba(255,255,255,0.07)', flexShrink: 0 }} />
)

// ── Root node ─────────────────────────────────────────────────────────────────

function RootNode({ totalItems }) {
  return (
    <div
      className="inline-flex items-center gap-4 px-6 py-4 rounded-2xl"
      style={{
        background: 'linear-gradient(135deg, rgba(99,102,241,0.1) 0%, rgba(139,92,246,0.1) 100%)',
        border: '1px solid rgba(99,102,241,0.28)',
        boxShadow: '0 4px 32px rgba(99,102,241,0.1), inset 0 1px 0 rgba(255,255,255,0.05)',
      }}
    >
      <div
        className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
        style={{ background: 'rgba(99,102,241,0.2)', border: '1px solid rgba(99,102,241,0.3)' }}
      >
        <Brain size={19} className="text-indigo-300" />
      </div>
      <div>
        <div className="text-[14px] font-bold text-white/90 tracking-tight">Flow AI</div>
        <div className="text-[11px] text-white/35 leading-snug">
          {totalItems} persistent context item{totalItems !== 1 ? 's' : ''} — updates live
        </div>
      </div>
      <div className="ml-6 flex items-center gap-2 flex-wrap">
        {[
          { label: 'Identity', bg: 'rgba(245,158,11,0.1)',  border: 'rgba(245,158,11,0.22)', color: 'rgba(245,158,11,0.85)' },
          { label: 'Working',  bg: 'rgba(20,184,166,0.1)',  border: 'rgba(20,184,166,0.22)', color: 'rgba(20,184,166,0.85)' },
          { label: 'Knowledge',bg: 'rgba(99,102,241,0.1)', border: 'rgba(99,102,241,0.28)', color: 'rgba(165,180,252,0.85)' },
          { label: 'Signals',  bg: 'rgba(139,92,246,0.1)', border: 'rgba(139,92,246,0.25)', color: 'rgba(196,181,253,0.85)' },
        ].map(({ label, bg, border, color }) => (
          <span
            key={label}
            className="text-[9px] uppercase tracking-wider font-semibold px-2 py-1 rounded-md"
            style={{ background: bg, border: `1px solid ${border}`, color }}
          >
            {label}
          </span>
        ))}
      </div>
    </div>
  )
}

// ── Branch node ───────────────────────────────────────────────────────────────

function BranchNode({ icon: Icon, label, sublabel, meta, color }) {
  return (
    <div
      className="flex flex-col items-center gap-2 px-4 py-3 rounded-xl text-center w-full"
      style={{
        background: 'rgba(10,10,15,0.9)',
        border: `1px solid ${color}28`,
        boxShadow: `inset 0 1px 0 ${color}12`,
      }}
    >
      <div
        className="w-8 h-8 rounded-lg flex items-center justify-center"
        style={{ background: `${color}18` }}
      >
        <Icon size={14} style={{ color }} />
      </div>
      <div className="text-[12px] font-semibold text-white/85 leading-tight">{label}</div>
      {sublabel && (
        <div className="text-[9px] text-white/28 uppercase tracking-wider leading-tight">{sublabel}</div>
      )}
      {meta != null && (
        <div className="text-[11px] font-bold" style={{ color }}>{meta}</div>
      )}
    </div>
  )
}

// ── Leaf stat chip ────────────────────────────────────────────────────────────

function LeafChip({ label, count, color, icon: Icon }) {
  return (
    <div
      className="flex flex-col items-center gap-1 px-3 py-3 rounded-xl text-center"
      style={{
        background: `${color}09`,
        border: `1px solid ${color}1e`,
        minWidth: 76,
      }}
    >
      {Icon && <Icon size={10} style={{ color, opacity: 0.6 }} />}
      <div className="text-[20px] font-bold tabular-nums leading-none" style={{ color }}>{count}</div>
      <div className="text-[8.5px] text-white/30 uppercase tracking-wide leading-tight mt-0.5">{label}</div>
    </div>
  )
}

// ── Identity memory slot ──────────────────────────────────────────────────────

function IdentitySlot({ entry, index }) {
  const filled = !!entry
  return (
    <div
      className="rounded-lg p-2 flex flex-col gap-1"
      style={{
        width: 74,
        minHeight: 58,
        background: filled ? 'rgba(245,158,11,0.06)' : 'rgba(255,255,255,0.018)',
        border: `1px solid ${filled ? 'rgba(245,158,11,0.18)' : 'rgba(255,255,255,0.04)'}`,
      }}
    >
      {filled ? (
        <>
          <Pin size={7} style={{ color: 'rgba(245,158,11,0.75)', flexShrink: 0 }} />
          <span className="text-[8px] leading-tight text-white/38 line-clamp-3">
            {entry.content?.slice(0, 42)}{entry.content?.length > 42 ? '…' : ''}
          </span>
        </>
      ) : (
        <div className="flex-1 flex items-center justify-center">
          <span className="text-[9px] text-white/10">{index + 1}</span>
        </div>
      )}
    </div>
  )
}

// ── Leaf row with horizontal T-connector ──────────────────────────────────────

function LeafRow({ children, connectorWidth = '78%' }) {
  const arr = React.Children.toArray(children)
  return (
    <div className="flex flex-col items-center w-full">
      <VLine height={16} />
      {arr.length > 1 && (
        <div style={{ width: connectorWidth, height: 1, background: 'rgba(255,255,255,0.07)' }} />
      )}
      <div className="flex items-start justify-center gap-2 flex-wrap">
        {arr.map((child, i) => (
          <div key={i} className="flex flex-col items-center">
            <VLine height={arr.length > 1 ? 12 : 0} />
            {child}
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Context health / status strip ─────────────────────────────────────────────

function HealthTip({ active, label, tip, color }) {
  return (
    <div
      className="rounded-xl p-4 flex items-start gap-3"
      style={{
        background: active ? `${color}07` : 'rgba(255,255,255,0.02)',
        border: `1px solid ${active ? `${color}1e` : 'rgba(255,255,255,0.05)'}`,
      }}
    >
      <div
        className="w-2 h-2 rounded-full flex-shrink-0 mt-1.5"
        style={{ background: active ? color : 'rgba(255,255,255,0.1)' }}
      />
      <div>
        <div className="text-[11px] font-semibold text-white/60 mb-0.5">{label}</div>
        <div className="text-[10px] text-white/30 leading-snug">{tip}</div>
      </div>
    </div>
  )
}

// ── Ephemeral info row ────────────────────────────────────────────────────────

function EphemeralNote({ icon: Icon, label, note }) {
  return (
    <div className="flex items-start gap-3 py-3 px-4 rounded-xl"
      style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.04)' }}
    >
      <EyeOff size={12} className="text-white/15 flex-shrink-0 mt-0.5" />
      <div>
        <div className="text-[11px] font-semibold text-white/35">{label}</div>
        <div className="text-[10px] text-white/20 leading-snug mt-0.5">{note}</div>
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
  const slots = Array.from({ length: 8 }, (_, i) => identityMemory[i] ?? null)

  const catCounts = {
    topic_rule:     workingMemory.filter((m) => m.category === 'topic_rule').length,
    source_pref:    workingMemory.filter((m) => m.category === 'source_pref').length,
    research_focus: workingMemory.filter((m) => m.category === 'research_focus').length,
    personal_stack: workingMemory.filter((m) => m.category === 'personal_stack').length,
  }

  const knowledgeTotal = followedTotal + savedCount + addedCount + documentCount
  // Persistent items that contribute to context
  const totalItems = identityMemory.length + workingMemory.length + knowledgeTotal

  const AMBER  = 'rgba(245,158,11,0.9)'
  const TEAL   = 'rgba(20,184,166,0.9)'
  const VIOLET = 'rgba(139,92,246,0.9)'
  const INDIGO = 'rgba(99,102,241,0.9)'

  return (
    <div className="py-4 select-none max-w-4xl mx-auto">

      {/* ── Root ─────────────────────────────────────────────────────────── */}
      <div className="flex justify-center">
        <RootNode totalItems={totalItems} />
      </div>

      <div className="flex justify-center">
        <VLine height={28} />
      </div>

      {/* ── Branch row ───────────────────────────────────────────────────── */}
      <div className="relative grid grid-cols-4 gap-4">
        {/* Horizontal connector spanning col-1-center → col-4-center */}
        <div
          className="absolute pointer-events-none"
          style={{
            top: 0,
            left: 'calc(100% / 8)',
            right: 'calc(100% / 8)',
            height: 1,
            background: 'rgba(255,255,255,0.07)',
          }}
        />

        {/* ── Col 1: Identity Memory ──────────────────────────────────── */}
        <div className="flex flex-col items-center">
          <VLine height={28} />
          <BranchNode
            icon={Pin}
            label="Identity Memory"
            sublabel="Always in context"
            meta={`${identityMemory.length} / 8 pinned`}
            color={AMBER}
          />
          <VLine height={18} />
          <div className="grid grid-cols-4 gap-1">
            {slots.map((s, i) => <IdentitySlot key={i} entry={s} index={i} />)}
          </div>
          <div className="mt-2 text-[9px] uppercase tracking-widest text-white/15">
            {identityMemory.length === 0 ? 'no slots filled' : `${identityMemory.length} of 8 filled`}
          </div>
        </div>

        {/* ── Col 2: Working Memory ───────────────────────────────────── */}
        <div className="flex flex-col items-center">
          <VLine height={28} />
          <BranchNode
            icon={Layers}
            label="Working Memory"
            sublabel="Rules & preferences"
            meta={`${workingMemory.length} ${workingMemory.length === 1 ? 'entry' : 'entries'}`}
            color={TEAL}
          />
          <LeafRow connectorWidth="88%">
            <LeafChip label="Topic rules"    count={catCounts.topic_rule}     color={INDIGO} />
            <LeafChip label="Source prefs"   count={catCounts.source_pref}    color={TEAL}   />
            <LeafChip label="Research"       count={catCounts.research_focus} color={AMBER}  />
            <LeafChip label="Personal stack" count={catCounts.personal_stack} color={VIOLET} />
          </LeafRow>
        </div>

        {/* ── Col 3: Knowledge Base ───────────────────────────────────── */}
        <div className="flex flex-col items-center">
          <VLine height={28} />
          <BranchNode
            icon={BookOpen}
            label="Knowledge Base"
            sublabel="Topics, docs & saves"
            meta={`${knowledgeTotal} ${knowledgeTotal === 1 ? 'source' : 'sources'}`}
            color={INDIGO}
          />
          <LeafRow connectorWidth="84%">
            <LeafChip label="Topics"     count={followedTotal}   color={INDIGO}  icon={Tag}      />
            <LeafChip label="Saved"      count={savedCount}      color={TEAL}    icon={Bookmark} />
            <LeafChip label="Documents"  count={documentCount}   color={VIOLET}  icon={FileText} />
            <LeafChip label="Added URLs" count={addedCount}      color={AMBER}   icon={LinkIcon} />
          </LeafRow>
        </div>

        {/* ── Col 4: Behavioural Signals ──────────────────────────────── */}
        <div className="flex flex-col items-center">
          <VLine height={28} />
          <BranchNode
            icon={Zap}
            label="Behaviour Signals"
            sublabel="Logged, not injected"
            meta={`${searchCount + noteCount} signals`}
            color={VIOLET}
          />
          <LeafRow connectorWidth="72%">
            <LeafChip label="Searches"   count={searchCount}  color={VIOLET}  icon={Search}     />
            <LeafChip label="Notes"      count={noteCount}    color={TEAL}    icon={StickyNote} />
          </LeafRow>
        </div>

      </div>

      {/* ── Context health strip ─────────────────────────────────────────── */}
      <div className="mt-10 pt-8 grid grid-cols-4 gap-3" style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
        <HealthTip
          active={identityMemory.length > 0}
          label="Identity layer"
          color={AMBER}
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
          tip={
            knowledgeTotal >= 5
              ? `${knowledgeTotal} items — topics, documents, saves, and URLs all in scope.`
              : 'Follow topics, save articles, or paste documents to enrich Flow AI\'s knowledge.'
          }
        />
        <HealthTip
          active={searchCount >= 5}
          label="Behaviour signals"
          color={VIOLET}
          tip={
            searchCount >= 5
              ? `${searchCount} search queries logged — used to tune ranking and suggestions.`
              : 'Your search history and notes are logged to improve search ranking over time.'
          }
        />
      </div>

      {/* ── What's NOT in context (ephemeral) ───────────────────────────── */}
      <div className="mt-6">
        <div className="text-[9px] uppercase tracking-widest text-white/18 mb-3 flex items-center gap-2">
          <EyeOff size={9} className="text-white/15" />
          Not included — ephemeral, never stored
        </div>
        <div className="grid grid-cols-3 gap-3">
          <EphemeralNote
            label="Web search results"
            note="Live results from SearXNG and Jina are shown in-app but not persisted. Only your search query text is logged."
          />
          <EphemeralNote
            label="Document content bodies"
            note="Only document metadata is indexed. Full text is stored locally but not injected into AI context automatically (Phase 2)."
          />
          <EphemeralNote
            label="Live API / feed data"
            note="Article bodies, video descriptions, and social signals are fetched on demand and never cached as context."
          />
        </div>
      </div>

      {/* ── Legend ───────────────────────────────────────────────────────── */}
      <div className="mt-5 flex items-center justify-center">
        <div className="flex items-center gap-1.5">
          <Cpu size={10} className="text-white/18" />
          <span className="text-[10px] text-white/18">
            Priority order: Identity → Working Memory → Knowledge Base · Signals inform ranking only
          </span>
        </div>
      </div>

    </div>
  )
}
