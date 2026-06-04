// src/components/moneyFlow/v2/ConceptsLibrary.jsx
//
// Money Flow v2 investing-concepts browser (the "Concepts" tab on Investments).
// Search + per-category filter chips + expandable concept cards, styled in the
// v2 language (MoneyCard + brand colors). Data comes from the shared lib so it
// stays in sync with the legacy concepts page.

import { useMemo, useState } from 'react'
import { Search, ExternalLink } from 'lucide-react'
import MoneyCard from './MoneyCard.jsx'
import { CONCEPTS, CATEGORY_COLORS, ALL_CATEGORIES } from '../../../lib/money/investConcepts.js'

function ConceptCard({ concept }) {
  const [expanded, setExpanded] = useState(false)
  const colors = CATEGORY_COLORS[concept.category] || { bg: 'rgba(255,255,255,0.08)', fg: '#94a3b8' }
  return (
    <MoneyCard>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-white">{concept.title}</h3>
          <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px]" style={{ background: colors.bg, color: colors.fg }}>
            {concept.category}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="shrink-0 text-xs font-medium text-[#5eead4] transition-colors hover:text-white"
        >
          {expanded ? 'Less' : 'More'}
        </button>
      </div>

      <p className="mt-2 text-sm leading-relaxed text-[rgba(255,255,255,0.72)]">{concept.definition}</p>

      {expanded ? (
        <div className="mt-3 flex flex-col gap-3 border-t border-[rgba(255,255,255,0.08)] pt-3">
          <div>
            <p className="meta-text mb-1 uppercase tracking-wide">Worked example</p>
            <p className="rounded-lg bg-[rgba(255,255,255,0.03)] p-3 text-xs leading-relaxed text-[rgba(255,255,255,0.72)]">{concept.example}</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <p className="mb-1 text-xs font-semibold text-[#2dd4bf]">When it applies</p>
              <p className="text-xs leading-relaxed text-[rgba(255,255,255,0.72)]">{concept.whenApplies}</p>
            </div>
            <div>
              <p className="mb-1 text-xs font-semibold text-[#c14a5c]">When it doesn&apos;t</p>
              <p className="text-xs leading-relaxed text-[rgba(255,255,255,0.72)]">{concept.whenNot}</p>
            </div>
          </div>
          <div className="rounded-lg px-3 py-2 text-xs" style={{ background: colors.bg, border: `1px solid ${colors.fg}33` }}>
            <span className="font-semibold" style={{ color: colors.fg }}>Relevant to you: </span>
            <span className="text-[rgba(255,255,255,0.72)]">{concept.relevantNote}</span>
          </div>
          <a
            href={concept.source}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-[#5eead4] transition-colors hover:text-white"
          >
            {concept.sourceName} <ExternalLink size={11} aria-hidden="true" />
          </a>
        </div>
      ) : null}
    </MoneyCard>
  )
}

export default function ConceptsLibrary() {
  const [search, setSearch] = useState('')
  const [activeCategory, setActiveCategory] = useState(null)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return CONCEPTS.filter((c) => {
      const matchesSearch =
        !q || c.title.toLowerCase().includes(q) || c.category.toLowerCase().includes(q) || c.definition.toLowerCase().includes(q)
      const matchesCategory = !activeCategory || c.category === activeCategory
      return matchesSearch && matchesCategory
    })
  }, [search, activeCategory])

  const chipBase = 'rounded-full px-3 py-1 text-xs transition-colors'
  const chipIdle = { background: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.6)', border: '1px solid rgba(255,255,255,0.08)' }

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[rgba(255,255,255,0.4)]" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search concepts — e.g. Roth, allocation, 4% rule"
          className="glass-input w-full pl-9 text-sm"
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setActiveCategory(null)}
          className={chipBase}
          style={!activeCategory ? { background: 'rgba(45,212,191,0.18)', color: '#5eead4', border: '1px solid rgba(45,212,191,0.4)' } : chipIdle}
        >
          All ({CONCEPTS.length})
        </button>
        {ALL_CATEGORIES.map((cat) => {
          const count = CONCEPTS.filter((c) => c.category === cat).length
          const colors = CATEGORY_COLORS[cat]
          const active = activeCategory === cat
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(active ? null : cat)}
              className={chipBase}
              style={active ? { background: colors.bg, color: colors.fg, border: `1px solid ${colors.fg}66` } : chipIdle}
            >
              {cat} ({count})
            </button>
          )
        })}
      </div>

      <p className="meta-text">
        {filtered.length} concept{filtered.length !== 1 ? 's' : ''}
        {activeCategory ? ` in ${activeCategory}` : ''}
        {search ? ` matching "${search}"` : ''}
      </p>

      {filtered.length === 0 ? (
        <MoneyCard>
          <p className="meta-text text-center">No concepts match your search.</p>
        </MoneyCard>
      ) : (
        <div className="space-y-3">
          {filtered.map((c) => (
            <ConceptCard key={c.id} concept={c} />
          ))}
        </div>
      )}
    </div>
  )
}
