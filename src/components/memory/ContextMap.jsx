// src/components/memory/ContextMap.jsx
// Horizontal sitemap-style tree — root on the left, branches extend right.
import React from 'react'
import {
  Brain, Pin, Layers, BookOpen, Tag, Bookmark, Link as LinkIcon,
  FileText, Search, StickyNote, Cpu, EyeOff, Zap,
} from 'lucide-react'

// ── Horizontal connector ──────────────────────────────────────────────────────

const HLine = ({ width = 28 }) => (
  <div style={{ width, height: 1, flexShrink: 0, background: 'rgba(255,255,255,0.07)' }} />
)

// ── Root node ─────────────────────────────────────────────────────────────────

function RootNode({ totalItems }) {
  return (
    <div
      className="flex flex-col items-center gap-3 px-5 py-5 rounded-2xl flex-shrink-0"
      style={{
        width: 152,
        background: 'linear-gradient(135deg, rgba(99,102,241,0.1) 0%, rgba(139,92,246,0.1) 100%)',
        border: '1px solid rgba(99,102,241,0.28)',
        boxShadow: '0 4px 28px rgba(99,102,241,0.1), inset 0 1px 0 rgba(255,255,255,0.05)',
      }}
    >
      <div
        className="w-11 h-11 rounded-xl flex items-center justify-center"
        style={{ background: 'rgba(99,102,241,0.2)', border: '1px solid rgba(99,102,241,0.3)' }}
      >
        <Brain size={20} className="text-indigo-300" />
      </div>
      <div className="text-center">
        <div className="text-[13px] font-bold text-white/90 tracking-tight">Flow AI</div>
        <div className="text-[10px] text-white/28 leading-snug mt-0.5">{totalItems} context items</div>
        <div className="text-[9px] text-white/18 mt-0.5">updates live</div>
      </div>
    </div>
  )
}

// ── Branch node ───────────────────────────────────────────────────────────────

function BranchNode({ icon: Icon, label, sublabel, meta, color }) {
  return (
    <div
      className="flex flex-col gap-1.5 px-3 py-3 rounded-xl flex-shrink-0"
      style={{
        width: 152,
        background: 'rgba(10,10,15,0.9)',
        border: `1px solid ${color}28`,
        boxShadow: `inset 0 1px 0 ${color}12`,
      }}
    >
      <div className="flex items-center gap-2">
        <div
          className="w-6 h-6 rounded-md flex items-center justify-center flex-shrink-0"
          style={{ background: `${color}18` }}
        >
          <Icon size={12} style={{ color }} />
        </div>
        <div className="text-[11px] font-semibold text-white/82 leading-tight">{label}</div>
      </div>
      {sublabel && (
        <div className="text-[8.5px] text-white/25 uppercase tracking-wider">{sublabel}</div>
      )}
      {meta != null && (
        <div className="text-[10px] font-bold" style={{ color }}>{meta}</div>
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
      <div className="text-[8.5px] text-white/28 uppercase tracking-wide leading-tight mt-0.5">{label}</div>
    </div>
  )
}

// ── Identity memory slot ──────────────────────────────────────────────────────

function IdentitySlot({ entry, index }) {
  const filled = !!entry
  return (
    <div
      className="rounded-lg p-1.5 flex flex-col gap-1"
      style={{
        width: 70,
        minHeight: 54,
        background: filled ? 'rgba(245,158,11,0.06)' : 'rgba(255,255,255,0.018)',
        border: `1px solid ${filled ? 'rgba(245,158,11,0.18)' : 'rgba(255,255,255,0.04)'}`,
      }}
    >
      {filled ? (
        <>
          <Pin size={7} style={{ color: 'rgba(245,158,11,0.75)', flexShrink: 0 }} />
          <span className="text-[8px] leading-tight text-white/38 line-clamp-3">
            {entry.content?.slice(0, 38)}{entry.content?.length > 38 ? '…' : ''}
          </span>
        </>
      ) : (
        <div className="flex-1 flex items-center justify-center">
          <span className="text-[8px] text-white/10">{index + 1}</span>
        </div>
      )}
    </div>
  )
}

// ── One horizontal branch row ─────────────────────────────────────────────────
// Layout: [H-stub from spine] [branch card] [H-connector] [leaf area]

function BranchRow({ branchNode, leaves, first = false, last = false }) {
  return (
    <div
      className="flex items-center gap-0"
      style={{ paddingTop: first ? 24 : 20, paddingBottom: last ? 24 : 20 }}
    >
      <HLine width={28} />
      {branchNode}
      <HLine width={24} />
      {leaves}
    </div>
  )
}

// ── Health tip ────────────────────────────────────────────────────────────────

function HealthTip({ active, label, tip, color }) {
  return (
    <div
      className="rounded-xl p-4 flex items-start gap-3"
      style={{
        background: active ? `${color}07` : 'rgba(255,255,255,0.02)',
        border: `1px solid ${active ? `${color}1e` : 'rgba(255,255,255,0.05)'}`,
      }}
    >
      <div className="w-2 h-2 rounded-full flex-shrink-0 mt-1.5"
        style={{ background: active ? color : 'rgba(255,255,255,0.1)' }} />
      <div>
        <div className="text-[11px] font-semibold text-white/58 mb-0.5">{label}</div>
        <div className="text-[10px] text-white/28 leading-snug">{tip}</div>
      </div>
    </div>
  )
}

// ── Ephemeral note ────────────────────────────────────────────────────────────

function EphemeralNote({ label, note }) {
  return (
    <div className="flex items-start gap-3 py-3 px-4 rounded-xl"
      style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.04)' }}
    >
      <EyeOff size={11} className="text-white/15 flex-shrink-0 mt-0.5" />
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
  const totalItems = identityMemory.length + workingMemory.length + knowledgeTotal

  const AMBER  = 'rgba(245,158,11,0.9)'
  const TEAL   = 'rgba(20,184,166,0.9)'
  const VIOLET = 'rgba(139,92,246,0.9)'
  const INDIGO = 'rgba(99,102,241,0.9)'

  return (
    <div className="py-4 select-none mx-auto" style={{ maxWidth: 960 }}>

      {/* ── Horizontal tree ───────────────────────────────────────────── */}
      <div className="flex items-stretch">

        {/* Root — vertically centered within the branch column's height */}
        <div className="self-center flex-shrink-0">
          <RootNode totalItems={totalItems} />
        </div>

        {/* H-connector root → spine */}
        <div className="self-center flex-shrink-0"
          style={{ width: 40, height: 1, background: 'rgba(255,255,255,0.07)' }} />

        {/* Branch column — left border is the vertical spine */}
        <div className="flex-1 min-w-0" style={{ borderLeft: '1px solid rgba(255,255,255,0.07)' }}>

          {/* ── Identity Memory ──────────────────────────────────────── */}
          <BranchRow
            first
            branchNode={
              <BranchNode
                icon={Pin}
                label="Identity Memory"
                sublabel="Always in context"
                meta={`${identityMemory.length} / 8 pinned`}
                color={AMBER}
              />
            }
            leaves={
              <div className="flex flex-col gap-1.5">
                <div className="flex gap-1.5">
                  {slots.slice(0, 4).map((s, i) => <IdentitySlot key={i} entry={s} index={i} />)}
                </div>
                <div className="flex gap-1.5">
                  {slots.slice(4).map((s, i) => <IdentitySlot key={i + 4} entry={s} index={i + 4} />)}
                </div>
                <div className="text-[9px] uppercase tracking-widest text-white/15 pl-0.5">
                  {identityMemory.length} of 8 slots filled
                </div>
              </div>
            }
          />

          {/* ── Working Memory ───────────────────────────────────────── */}
          <BranchRow
            branchNode={
              <BranchNode
                icon={Layers}
                label="Working Memory"
                sublabel="Rules & preferences"
                meta={`${workingMemory.length} ${workingMemory.length === 1 ? 'entry' : 'entries'}`}
                color={TEAL}
              />
            }
            leaves={
              <div className="flex gap-2 flex-wrap">
                <LeafChip label="Topic rules"    count={catCounts.topic_rule}     color={INDIGO} />
                <LeafChip label="Source prefs"   count={catCounts.source_pref}    color={TEAL}   />
                <LeafChip label="Research"       count={catCounts.research_focus} color={AMBER}  />
                <LeafChip label="Personal stack" count={catCounts.personal_stack} color={VIOLET} />
              </div>
            }
          />

          {/* ── Knowledge Base ───────────────────────────────────────── */}
          <BranchRow
            branchNode={
              <BranchNode
                icon={BookOpen}
                label="Knowledge Base"
                sublabel="Topics, docs & saves"
                meta={`${knowledgeTotal} ${knowledgeTotal === 1 ? 'source' : 'sources'}`}
                color={INDIGO}
              />
            }
            leaves={
              <div className="flex gap-2 flex-wrap">
                <LeafChip label="Topics"     count={followedTotal} color={INDIGO}  icon={Tag}      />
                <LeafChip label="Saved"      count={savedCount}    color={TEAL}    icon={Bookmark} />
                <LeafChip label="Documents"  count={documentCount} color={VIOLET}  icon={FileText} />
                <LeafChip label="Added URLs" count={addedCount}    color={AMBER}   icon={LinkIcon} />
              </div>
            }
          />

          {/* ── Behaviour Signals ────────────────────────────────────── */}
          <BranchRow
            last
            branchNode={
              <BranchNode
                icon={Zap}
                label="Behaviour Signals"
                sublabel="Logged, not injected"
                meta={`${searchCount + noteCount} signals`}
                color={VIOLET}
              />
            }
            leaves={
              <div className="flex gap-2 flex-wrap">
                <LeafChip label="Searches" count={searchCount} color={VIOLET} icon={Search}     />
                <LeafChip label="Notes"    count={noteCount}   color={TEAL}   icon={StickyNote} />
              </div>
            }
          />

        </div>
      </div>

      {/* ── Context health strip ─────────────────────────────────────────── */}
      <div className="mt-10 pt-8 grid grid-cols-4 gap-3"
        style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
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
              : "Follow topics, save articles, or paste documents to enrich Flow AI's knowledge."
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

      {/* ── What's NOT in context ────────────────────────────────────────── */}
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
