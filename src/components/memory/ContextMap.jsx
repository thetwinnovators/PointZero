// src/components/memory/ContextMap.jsx
// Horizontal sitemap-style tree — root on the left, branches extend right.
import React from 'react'
import {
  Bot, Pin, Layers, BookOpen, Tag, Bookmark, Link as LinkIcon,
  FileText, Search, StickyNote, Cpu, EyeOff, Zap,
} from 'lucide-react'

// ── Tooltip ───────────────────────────────────────────────────────────────────
// Wraps any child; shows a floating description above on hover.

function Tooltip({ text, children }) {
  const [show, setShow] = React.useState(false)
  if (!text) return children
  return (
    <div
      className="relative"
      onMouseEnter={() => setShow(true)}
      onMouseLeave={() => setShow(false)}
    >
      {children}
      {show && (
        <div
          className="absolute z-50 pointer-events-none"
          style={{
            bottom: 'calc(100% + 8px)',
            left: '50%',
            transform: 'translateX(-50%)',
            width: 220,
            background: 'rgba(12,12,18,0.97)',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: 10,
            padding: '8px 12px',
            fontSize: 11,
            color: 'rgba(255,255,255,0.72)',
            lineHeight: 1.5,
            backdropFilter: 'blur(12px)',
            boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
          }}
        >
          {text}
        </div>
      )}
    </div>
  )
}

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
        width: 160,
        background: 'linear-gradient(135deg, rgba(99,102,241,0.12) 0%, rgba(139,92,246,0.12) 100%)',
        border: '1px solid rgba(99,102,241,0.3)',
        boxShadow: '0 4px 28px rgba(99,102,241,0.12), inset 0 1px 0 rgba(255,255,255,0.06)',
      }}
    >
      <div
        className="w-12 h-12 rounded-xl flex items-center justify-center"
        style={{ background: 'rgba(99,102,241,0.22)', border: '1px solid rgba(99,102,241,0.35)' }}
      >
        <Bot size={22} className="text-indigo-300" />
      </div>
      <div className="text-center">
        <div className="text-[14px] font-bold text-white/92 tracking-tight">Flow AI</div>
        <div className="text-[11px] text-white/40 leading-snug mt-1">{totalItems} context items</div>
        <div className="text-[10px] text-white/22 mt-0.5">updates live</div>
      </div>
    </div>
  )
}

// ── Branch node ───────────────────────────────────────────────────────────────

function BranchNode({ icon: Icon, label, sublabel, meta, color }) {
  return (
    <div
      className="flex flex-col gap-2 px-3 py-3 rounded-xl flex-shrink-0"
      style={{
        width: 160,
        background: 'rgba(10,10,15,0.9)',
        border: `1px solid ${color}2e`,
        boxShadow: `inset 0 1px 0 ${color}14`,
      }}
    >
      <div className="flex items-center gap-2">
        <div
          className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0"
          style={{ background: `${color}1a` }}
        >
          <Icon size={13} style={{ color }} />
        </div>
        <div className="text-[12px] font-semibold text-white/85 leading-tight">{label}</div>
      </div>
      {sublabel && (
        <div className="text-[9.5px] text-white/28 uppercase tracking-wider">{sublabel}</div>
      )}
      {meta != null && (
        <div className="text-[11px] font-bold" style={{ color }}>{meta}</div>
      )}
    </div>
  )
}

// ── Leaf stat chip — with hover tooltip ───────────────────────────────────────

function LeafChip({ label, count, color, icon: Icon, description }) {
  return (
    <Tooltip text={description}>
      <div
        className="flex flex-col items-center gap-1.5 px-3.5 py-3.5 rounded-xl text-center cursor-default transition-all duration-150 hover:scale-[1.04]"
        style={{
          background: `${color}0b`,
          border: `1px solid ${color}22`,
          minWidth: 84,
        }}
      >
        {Icon && <Icon size={11} style={{ color, opacity: 0.65 }} />}
        <div className="text-[22px] font-bold tabular-nums leading-none" style={{ color }}>{count}</div>
        <div className="text-[10px] text-white/38 uppercase tracking-wide leading-tight">{label}</div>
      </div>
    </Tooltip>
  )
}

// ── Identity memory slot — with hover tooltip ─────────────────────────────────

function IdentitySlot({ entry, index }) {
  const filled = !!entry
  const AMBER = 'rgba(245,158,11,0.75)'

  return (
    <Tooltip text={filled
      ? `Pinned memory: "${entry.content?.slice(0, 120)}${entry.content?.length > 120 ? '…' : ''}" — always sent to Flow AI in every conversation.`
      : `Empty slot ${index + 1} of 8 — pin a memory entry to fill it.`
    }>
      <div
        className="rounded-lg p-2 flex flex-col gap-1 cursor-default transition-all duration-150 hover:scale-[1.03]"
        style={{
          width: 76,
          minHeight: 58,
          background: filled ? 'rgba(245,158,11,0.07)' : 'rgba(255,255,255,0.02)',
          border: `1px solid ${filled ? 'rgba(245,158,11,0.2)' : 'rgba(255,255,255,0.05)'}`,
        }}
      >
        {filled ? (
          <>
            <Pin size={8} style={{ color: AMBER, flexShrink: 0 }} />
            <span className="text-[9px] leading-tight text-white/45 line-clamp-3">
              {entry.content?.slice(0, 40)}{entry.content?.length > 40 ? '…' : ''}
            </span>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center">
            <span className="text-[9px] text-white/12">{index + 1}</span>
          </div>
        )}
      </div>
    </Tooltip>
  )
}

// ── One branch row ────────────────────────────────────────────────────────────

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
        background: active ? `${color}08` : 'rgba(255,255,255,0.02)',
        border: `1px solid ${active ? `${color}20` : 'rgba(255,255,255,0.05)'}`,
      }}
    >
      <div className="w-2 h-2 rounded-full flex-shrink-0 mt-1.5"
        style={{ background: active ? color : 'rgba(255,255,255,0.1)' }} />
      <div>
        <div className="text-[12px] font-semibold text-white/62 mb-0.5">{label}</div>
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
    <div className="py-4 select-none mx-auto" style={{ maxWidth: 980 }}>

      {/* ── Color key ─────────────────────────────────────────────────── */}
      <div className="flex items-center gap-5 mb-6 pl-1">
        {[
          { color: AMBER,  label: 'Identity Memory'   },
          { color: TEAL,   label: 'Working Memory'    },
          { color: INDIGO, label: 'Knowledge Base'    },
          { color: VIOLET, label: 'Behaviour Signals' },
        ].map(({ color, label }) => (
          <div key={label} className="flex items-center gap-1.5">
            <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: color }} />
            <span className="text-[11px] text-white/45">{label}</span>
          </div>
        ))}
      </div>

      {/* ── Horizontal tree ───────────────────────────────────────────── */}
      <div className="flex items-stretch">

        {/* Root — self-centered against the branch column height */}
        <div className="self-center flex-shrink-0">
          <RootNode totalItems={totalItems} />
        </div>

        {/* Connector root → spine */}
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
              <div className="flex flex-col gap-2">
                <div className="flex gap-1.5">
                  {slots.slice(0, 4).map((s, i) => (
                    <IdentitySlot key={i} entry={s} index={i} />
                  ))}
                </div>
                <div className="flex gap-1.5">
                  {slots.slice(4).map((s, i) => (
                    <IdentitySlot key={i + 4} entry={s} index={i + 4} />
                  ))}
                </div>
                <div className="text-[9.5px] uppercase tracking-widest text-white/18 pl-0.5">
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
              <div className="flex gap-2.5 flex-wrap">
                <LeafChip
                  label="Topic rules" count={catCounts.topic_rule} color={TEAL}
                  description="Rules that tell Flow AI which topics to prioritise, track, or ignore in your feed and search results."
                />
                <LeafChip
                  label="Source prefs" count={catCounts.source_pref} color={TEAL}
                  description="Sites and publishers you've told Flow AI to favour or avoid when surfacing content."
                />
                <LeafChip
                  label="Research" count={catCounts.research_focus} color={TEAL}
                  description="Active research questions and investigations Flow AI stays aware of across all sessions."
                />
                <LeafChip
                  label="Personal stack" count={catCounts.personal_stack} color={TEAL}
                  description="Your tools, languages, and frameworks. Helps Flow AI give relevant technical recommendations."
                />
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
              <div className="flex gap-2.5 flex-wrap">
                <LeafChip
                  label="Topics" count={followedTotal} color={INDIGO} icon={Tag}
                  description="Topics you follow. Flow AI uses these to filter, rank, and personalise everything it surfaces for you."
                />
                <LeafChip
                  label="Saved" count={savedCount} color={INDIGO} icon={Bookmark}
                  description="Articles, videos, and content you've bookmarked. Referenced when Flow AI looks for related material."
                />
                <LeafChip
                  label="Documents" count={documentCount} color={INDIGO} icon={FileText}
                  description="PDFs and notes you've added to your knowledge base. Searchable and available as AI context (full injection in Phase 2)."
                />
                <LeafChip
                  label="Added URLs" count={addedCount} color={INDIGO} icon={LinkIcon}
                  description="Specific pages you've manually curated as reference material, with optional topic labels and relevance notes."
                />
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
              <div className="flex gap-2.5 flex-wrap">
                <LeafChip
                  label="Searches" count={searchCount} color={VIOLET} icon={Search}
                  description="Your past search queries, logged with intent classification. Used to tune content ranking and surface smarter suggestions over time."
                />
                <LeafChip
                  label="Notes" count={noteCount} color={VIOLET} icon={StickyNote}
                  description="Takeaways you've captured while reading. Refines your interest graph and helps Flow AI infer what matters to you."
                />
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
        <div className="text-[10px] uppercase tracking-widest text-white/20 mb-3 flex items-center gap-2">
          <EyeOff size={10} className="text-white/18" />
          Not included — ephemeral, never stored
        </div>
        <div className="grid grid-cols-3 gap-3">
          <EphemeralNote
            label="Web search results"
            note="Live results from SearXNG and Jina are shown in-app but never persisted. Only your search query text is logged as a behaviour signal."
          />
          <EphemeralNote
            label="Document content bodies"
            note="Only document metadata is indexed right now. Full-text injection into AI context is coming in Phase 2 alongside Ollama summarisation."
          />
          <EphemeralNote
            label="Live API / feed data"
            note="Article bodies, video descriptions, and social signals are fetched on demand and never cached as persistent context."
          />
        </div>
      </div>

      {/* ── Legend ───────────────────────────────────────────────────────── */}
      <div className="mt-6 flex items-center justify-center gap-1.5">
        <Cpu size={10} className="text-white/20" />
        <span className="text-[10.5px] text-white/22">
          Priority order: Identity → Working Memory → Knowledge Base · Signals inform ranking only · Hover metrics for details
        </span>
      </div>

    </div>
  )
}
