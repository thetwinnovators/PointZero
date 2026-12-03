// src/pointzero/views/search/GlobalSearch.jsx — the search in the header.
//
// Find a project, a page or a help topic from anywhere. A combobox with a
// list of results in groups (WAI-ARIA combobox pattern): / or Ctrl+/ moves
// here, the arrow keys move through the results, Enter opens one, Esc closes
// the list and then clears the field. Projects are read from storage when the
// field is focused; everything is matched in the browser
// (core/globalSearch.js), so nothing you type is sent anywhere.

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Search } from 'lucide-react'
import { loadItems } from '../../core/storage.js'
import { manifest } from '../../manifest/index.js'
import { searchEverything, projectIdAt } from '../../core/globalSearch.js'
import { isSearchShortcut } from '../../core/copilot/shortcuts.js'
import { showMe } from '../copilot/guideStore.js'

const KIND_LABEL = { project: 'Project', page: 'Page', control: 'Control', term: 'Term', rule: 'Rule' }

export default function GlobalSearch() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const inputRef = useRef(null)
  const listRef = useRef(null)
  const baseId = useId()
  const listId = `${baseId}-list`
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [rawActive, setActive] = useState(-1)
  const [items, setItems] = useState([])

  const projectId = projectIdAt(pathname)
  const { groups, flat } = useMemo(
    () => searchEverything({ query: q, items, manifest, projectId }),
    [q, items, projectId],
  )
  const typed = q.trim().length > 0
  // With a query and nothing found, the one option left is to look in Help.
  const fallback = typed && flat.length === 0 ? { key: 'help-search', kind: 'help', title: `Search Help for “${q.trim()}”`, to: `/help?q=${encodeURIComponent(q.trim())}` } : null
  const options = fallback ? [fallback] : flat
  const showList = open && (options.length > 0 || typed)
  const optionId = (i) => `${baseId}-opt-${i}`
  const active = rawActive < options.length ? rawActive : -1

  // Fresh projects each time the field gains focus: a rename elsewhere shows at once.
  const refresh = useCallback(() => { loadItems().then(setItems).catch(() => {}) }, [])

  // / (outside a field) or Ctrl+/ moves to the search from anywhere.
  useEffect(() => {
    const onKey = (e) => {
      if (!isSearchShortcut(e)) return
      e.preventDefault()
      inputRef.current?.focus()
      inputRef.current?.select()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // The active result stays in view.
  useEffect(() => {
    if (active < 0) return
    document.getElementById(optionId(active))?.scrollIntoView?.({ block: 'nearest' })
  }, [active]) // eslint-disable-line react-hooks/exhaustive-deps

  function choose(r) {
    if (!r) return
    setOpen(false)
    setQ('')
    inputRef.current?.blur()
    if (r.anchor) showMe(r.anchor)        // Show me walks to the page and points at the control
    else navigate(r.to)
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) { setOpen(true); return }
      if (options.length) setActive((active + 1) % options.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) { setOpen(true); return }
      if (options.length) setActive(active <= 0 ? options.length - 1 : active - 1)
    } else if (e.key === 'Enter') {
      if (!showList) return
      e.preventDefault()
      choose(options[active >= 0 ? active : 0])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (showList) setOpen(false)
      else if (q) setQ('')
      else inputRef.current?.blur()
    } else if (e.key === 'Tab') {
      setOpen(false)
    }
  }

  let n = -1
  const renderOption = (r) => {
    n += 1
    const i = n
    const selected = i === active
    return (
      <li
        key={r.key}
        id={optionId(i)}
        role="option"
        aria-selected={selected}
        data-pz-id="shell.search.result"
        data-pz-entity-id={r.key}
        onMouseDown={(e) => e.preventDefault()}  // keep focus in the field
        onMouseMove={() => { if (!selected) setActive(i) }}
        onClick={() => choose(r)}
        className={`flex cursor-pointer flex-col gap-0.5 rounded-sm px-3 py-2 ${selected ? 'bg-primary-tint' : ''}`}
      >
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">{r.title}</span>
          {r.kind !== 'help' && <span className="flex-shrink-0 text-caption font-normal text-ink">{KIND_LABEL[r.kind]}</span>}
        </span>
        {r.detail && <span className="line-clamp-2 text-caption font-normal text-ink">{r.detail}</span>}
      </li>
    )
  }

  const count = fallback ? 0 : flat.length
  const status = !open ? '' : typed ? (count ? `${count} result${count === 1 ? '' : 's'}` : 'No matches') : ''

  return (
    <div className="relative min-w-0 flex-1 lg:max-w-[22rem]" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <label htmlFor={`${baseId}-input`} className="sr-only">Search projects and help</label>
      <Search size={16} strokeWidth={1.5} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-page" />
      <input
        ref={inputRef}
        id={`${baseId}-input`}
        type="search"
        role="combobox"
        data-pz-id="shell.search"
        autoComplete="off"
        spellCheck={false}
        placeholder="Search projects and help"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? optionId(active) : undefined}
        aria-keyshortcuts="/ Control+/ Meta+/"
        value={q}
        onChange={(e) => { setQ(e.target.value); setActive(e.target.value.trim() ? 0 : -1); setOpen(true) }}
        onFocus={() => { refresh(); setOpen(true) }}
        onClick={() => setOpen(true)}
        onKeyDown={onKeyDown}
        className="h-9 w-full min-w-[8rem] rounded-md border border-ink-muted bg-ink pl-8 pr-8 text-body text-page placeholder:text-ink-muted focus:border-focus focus:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {!q && <kbd aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded-sm border border-ink-muted px-1.5 text-caption font-normal text-page sm:inline">/</kbd>}
      <div role="status" className="sr-only">{status}</div>
      {showList && (
        <div className="absolute left-0 top-full z-40 mt-1 max-h-[min(70vh,32rem)] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-md border border-line bg-page p-1.5 text-ink shadow-raised">
          <ul ref={listRef} id={listId} role="listbox" aria-label="Search results" className="flex flex-col">
            {fallback ? (
              <>
                <li role="presentation" className="px-3 pb-1 pt-2 text-caption font-normal text-ink">No projects, pages or help topics match.</li>
                {renderOption(fallback)}
              </>
            ) : groups.map((g) => (
              <li key={g.id} role="presentation">
                <ul role="group" aria-labelledby={`${baseId}-g-${g.id}`} className="flex flex-col">
                  <li role="presentation" id={`${baseId}-g-${g.id}`} className="px-3 pb-1 pt-2 text-caption font-medium uppercase tracking-wide text-primary">{g.label}</li>
                  {g.results.map(renderOption)}
                </ul>
              </li>
            ))}
          </ul>
          {!typed && (
            <p className="border-t border-line px-3 pb-1 pt-2 text-caption font-normal text-ink">Type to search your projects, the pages of the app and Help. Press / or Ctrl+/ to come back here.</p>
          )}
        </div>
      )}
    </div>
  )
}
