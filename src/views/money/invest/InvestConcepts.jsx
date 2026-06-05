import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../MoneyLayout.jsx'
import { CONCEPTS, CATEGORY_COLORS, ALL_CATEGORIES } from '../../../lib/money/investConcepts.js'

// ─── Sub-nav ──────────────────────────────────────────────────────────────────

const INVEST_SUB_NAV = [
  { label: 'Overview',     path: '/money/invest' },
  { label: 'Accounts',     path: '/money/invest/accounts' },
  { label: 'Allocation',   path: '/money/invest/allocation' },
  { label: 'Concepts',     path: '/money/invest/concepts' },
  { label: 'Calculators',  path: '/money/invest/calculators' },
  { label: 'Earnings',     path: '/money/invest/earnings' },
  { label: '401(k)',        path: '/money/invest/401k' },
]

// ─── Concept Card ─────────────────────────────────────────────────────────────

function ConceptCard({ concept }) {
  const [expanded, setExpanded] = useState(false)
  const colors = CATEGORY_COLORS[concept.category] || { bg: 'rgba(255,255,255,0.08)', fg: '#94a3b8' }

  return (
    <div
      className="rounded-xl p-5 flex flex-col gap-3 transition-all"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">
              {concept.title}
            </h3>
            <span
              className="text-[10px] px-2 py-0.5 rounded-full flex-shrink-0"
              style={{ background: colors.bg, color: colors.fg }}
            >
              {concept.category}
            </span>
          </div>
        </div>
        <button
          onClick={() => setExpanded(v => !v)}
          className="text-xs flex-shrink-0 transition-colors"
          style={{ color: '#2dd4bf' }}
        >
          {expanded ? 'Less ▲' : 'More ▼'}
        </button>
      </div>

      {/* Definition */}
      <p className="text-sm text-[color:var(--color-text-secondary)] leading-relaxed">
        {concept.definition}
      </p>

      {/* Expanded content */}
      {expanded && (
        <div className="flex flex-col gap-3 pt-1 border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
          {/* Worked example */}
          <div>
            <p className="text-xs font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-wider mb-1">
              Worked Example
            </p>
            <p className="text-xs text-[color:var(--color-text-secondary)] leading-relaxed bg-white/[0.03] rounded-lg p-3">
              {concept.example}
            </p>
          </div>

          {/* When it applies */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold mb-1" style={{ color: '#4ade80' }}>When it applies</p>
              <p className="text-xs text-[color:var(--color-text-secondary)] leading-relaxed">
                {concept.whenApplies}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold mb-1" style={{ color: '#f87171' }}>When it doesn&apos;t</p>
              <p className="text-xs text-[color:var(--color-text-secondary)] leading-relaxed">
                {concept.whenNot}
              </p>
            </div>
          </div>

          {/* Relevant to you */}
          <div
            className="rounded-lg px-3 py-2 text-xs"
            style={{ background: `${colors.bg}`, border: `1px solid ${colors.fg}33` }}
          >
            <span className="font-semibold" style={{ color: colors.fg }}>Relevant to you because: </span>
            <span className="text-[color:var(--color-text-secondary)]">{concept.relevantNote}</span>
          </div>

          {/* Source link */}
          <a
            href={concept.source}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs transition-colors"
            style={{ color: '#2dd4bf' }}
          >
            Source: {concept.sourceName} ↗
          </a>
        </div>
      )}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

function InvestSideNav({ active }) {
  const navigate = useNavigate()
  return (
    <aside className="flex-shrink-0 self-start sticky top-6" style={{ width: 148 }}>
      <p className="text-[10px] uppercase tracking-widest px-2 mb-1.5" style={{ color: 'var(--color-text-tertiary)' }}>
        Invest
      </p>
      <div className="flex flex-col gap-0.5">
        {INVEST_SUB_NAV.map(item => (
          <button
            key={item.path}
            onClick={() => navigate(item.path)}
            className="px-3 py-2 text-xs font-medium rounded-lg text-left transition-all"
            style={
              active === item.path
                ? { background: 'rgba(45,212,191,0.15)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.3)' }
                : { background: 'transparent', color: 'var(--color-text-secondary)', border: '1px solid transparent' }
            }
          >
            {item.label}
          </button>
        ))}
      </div>
    </aside>
  )
}

export default function InvestConcepts() {
  const [search, setSearch] = useState('')
  const [activeCategory, setActiveCategory] = useState(null)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return CONCEPTS.filter(c => {
      const matchesSearch = !q ||
        c.title.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.definition.toLowerCase().includes(q)
      const matchesCategory = !activeCategory || c.category === activeCategory
      return matchesSearch && matchesCategory
    })
  }, [search, activeCategory])

  return (
    <MoneyLayout activeTab="invest">
      <div className="flex gap-6">
        <InvestSideNav active="/money/invest/concepts" />
        <div className="flex-1 min-w-0">
      {/* Search + filter */}
      <div className="flex flex-col gap-3 mb-5">
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search concepts by name or category..."
          className="w-full rounded-xl px-4 py-2.5 text-sm text-[color:var(--color-text-primary)]"
          style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
        />
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setActiveCategory(null)}
            className="px-3 py-1 text-xs rounded-full transition-all"
            style={
              !activeCategory
                ? { background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }
                : { background: 'var(--color-bg-glass)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }
            }
          >
            All ({CONCEPTS.length})
          </button>
          {ALL_CATEGORIES.map(cat => {
            const count = CONCEPTS.filter(c => c.category === cat).length
            const colors = CATEGORY_COLORS[cat]
            return (
              <button
                key={cat}
                onClick={() => setActiveCategory(activeCategory === cat ? null : cat)}
                className="px-3 py-1 text-xs rounded-full transition-all"
                style={
                  activeCategory === cat
                    ? { background: colors.bg, color: colors.fg, border: `1px solid ${colors.fg}66` }
                    : { background: 'var(--color-bg-glass)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }
                }
              >
                {cat} ({count})
              </button>
            )
          })}
        </div>
      </div>

      {/* Count */}
      <p className="text-xs text-[color:var(--color-text-tertiary)] mb-4">
        {filtered.length} concept{filtered.length !== 1 ? 's' : ''}
        {search && ` matching "${search}"`}
        {activeCategory && ` in ${activeCategory}`}
      </p>

      {/* Grid */}
      {filtered.length === 0 ? (
        <div className="text-center py-12 text-sm text-[color:var(--color-text-tertiary)]">
          No concepts match your search.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map(c => (
            <ConceptCard key={c.id} concept={c} />
          ))}
        </div>
      )}
        </div>
      </div>
    </MoneyLayout>
  )
}
