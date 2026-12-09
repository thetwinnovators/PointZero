// src/pointzero/ui/GlobalSearch.jsx — the search in the top bar (user,
// 2026-12-03). Finds your projects as you type (core/globalSearch.js) and
// offers the same words in Help. A combobox: arrow keys move through the
// results, Enter opens one, Esc closes the list. Nothing leaves this computer.

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, FolderOpen, CircleHelp, X } from 'lucide-react'
import Button from '../design/components/Button.jsx'
import { loadItems } from '../core/storage.js'
import { searchProjects } from '../core/globalSearch.js'

export default function GlobalSearch() {
  const navigate = useNavigate()
  const id = useId()
  const listId = `${id}-list`
  const box = useRef(null)
  const input = useRef(null)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState(null)
  const [active, setActive] = useState(0)

  // Read the projects when the field is used, so new ones are found.
  const refresh = () => { loadItems().then(setItems).catch(() => setItems([])) }

  const query = q.trim()
  const projects = useMemo(() => (query ? searchProjects(items, query) : []), [items, query])
  const options = query
    ? [...projects.map((p) => ({ key: p.id, kind: 'project', label: p.title, note: p.client ? 'Client project' : 'Project', to: `/sprints/${p.id}` })),
      { key: 'help', kind: 'help', label: `Search Help for “${query}”`, to: `/help?q=${encodeURIComponent(query)}` }]
    : []
  const shown = open && options.length > 0

  useEffect(() => {
    if (!open) return undefined
    const away = (e) => { if (!box.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])

  function go(option) {
    if (!option) return
    setOpen(false)
    setQ('')
    input.current?.blur()
    navigate(option.to)
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, options.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); if (shown) go(options[active]) }
    else if (e.key === 'Escape') { if (shown) { e.preventDefault(); setOpen(false) } else if (q) { e.preventDefault(); setQ('') } }
  }

  return (
    <div ref={box} className="relative">
      <Search size={16} strokeWidth={1.5} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-page" />
      <input
        ref={input}
        type="search"
        data-pz-id="shell.search"
        role="combobox"
        aria-label="Search projects and help"
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown ? `${id}-opt-${active}` : undefined}
        placeholder="Search projects and help"
        autoComplete="off"
        value={q}
        onChange={(e) => { setQ(e.target.value); setActive(0); setOpen(true) }}
        onFocus={() => { refresh(); setOpen(true) }}
        onKeyDown={onKeyDown}
        className={`h-10 cursor-pointer rounded-xs border border-transparent bg-bar-control pl-10 pr-3 text-body transition-[width,border-color] duration-200 ease-out-soft hover:border-page/40 focus:w-72 focus:cursor-text focus:text-page focus:placeholder:text-page/60 ${q ? 'w-72 text-page' : 'w-10 text-transparent placeholder:text-transparent'} focus-visible:border-focus focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus [&::-webkit-search-cancel-button]:hidden`}
      />
      {shown && (
        <div className="absolute right-0 top-full z-40 mt-1 w-[min(440px,90vw)] overflow-hidden rounded-xs border border-line bg-page py-1 shadow-raised">
        {/* No match: say so, with a way out (user, 2026-12-09: no dead ends); Help is still offered below. */}
        {projects.length === 0 && (
          <div className="flex items-center justify-between gap-2 px-3 py-1">
            <p className="text-caption text-ink-soft">No projects match.</p>
            <Button pzId="shell.search.clear" variant="tertiary" size="sm" icon={X} onPointerDown={(e) => e.preventDefault()}
              onClick={() => { setQ(''); setActive(0); input.current?.focus() }}>Clear search</Button>
          </div>
        )}
        <ul id={listId} role="listbox" aria-label="Search results">
          {options.map((o, i) => (
            <li key={o.key} id={`${id}-opt-${i}`} role="option" aria-selected={i === active}
              data-pz-id="shell.search.result" data-pz-entity-id={o.kind}
              onPointerDown={(e) => e.preventDefault()}
              onPointerEnter={() => setActive(i)}
              onClick={() => go(o)}
              className={`flex cursor-pointer items-center gap-2.5 px-3 py-2 text-body text-ink ${i === active ? 'bg-primary-tint' : ''} ${o.kind === 'help' ? 'border-t border-line' : ''}`}>
              {o.kind === 'project'
                ? <FolderOpen size={16} strokeWidth={1.5} aria-hidden="true" className="flex-shrink-0 text-primary" />
                : <CircleHelp size={16} strokeWidth={1.5} aria-hidden="true" className="flex-shrink-0 text-primary" />}
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
              {o.note && <span className="flex-shrink-0 text-caption text-ink-soft">{o.note}</span>}
            </li>
          ))}
        </ul>
        </div>
      )}
    </div>
  )
}
