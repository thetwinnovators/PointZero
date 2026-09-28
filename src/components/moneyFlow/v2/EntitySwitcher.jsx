// src/components/moneyFlow/v2/EntitySwitcher.jsx
//
// Workspace switcher for Money Flow — toggle between dashboards (Personal,
// Business, …) and set up a new one. Lives in the shell nav. "Add dashboard"
// launches the business setup onboarding, which creates + activates the entity
// on finish. The menu portals to <body> so it escapes the nav's clipping.

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { ChevronDown, Check, Plus, Building2, Pencil, Trash2, X } from 'lucide-react'
import { useEntities, setActiveEntity, renameEntity, removeEntity } from '../../../lib/money/entities.js'

export default function EntitySwitcher() {
  const navigate = useNavigate()
  const { list, activeId } = useEntities()
  const active = list.find((e) => e.id === activeId) || list[0]
  const [open, setOpen] = useState(false)
  const [rect, setRect] = useState(null)
  const [editingId, setEditingId] = useState(null)
  const [draftName, setDraftName] = useState('')
  const triggerRef = useRef(null)
  const menuRef = useRef(null)

  const close = () => {
    setOpen(false)
    setEditingId(null)
    setDraftName('')
  }
  const startRename = (e) => {
    setEditingId(e.id)
    setDraftName(e.name)
  }
  const cancelRename = () => {
    setEditingId(null)
    setDraftName('')
  }
  const saveRename = () => {
    if (editingId) renameEntity(editingId, draftName)
    setEditingId(null)
    setDraftName('')
  }

  useEffect(() => {
    if (!open) return undefined
    const r = triggerRef.current?.getBoundingClientRect()
    if (r) setRect({ left: r.left, top: r.bottom + 6, width: Math.max(224, r.width) })
    const onDoc = (e) => {
      if (triggerRef.current?.contains(e.target)) return
      if (menuRef.current?.contains(e.target)) return
      close()
    }
    const onKey = (e) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="flex shrink-0 items-center self-center">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-lg border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.04)] px-2.5 py-1.5 text-sm text-white transition-colors hover:border-[rgba(255,255,255,0.2)]"
      >
        <Building2 size={14} className="text-[#c084fc]" />
        <span className="max-w-[120px] truncate font-medium">{active?.name}</span>
        <ChevronDown size={14} className={`text-[rgba(255,255,255,0.5)] transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && rect
        ? createPortal(
            <div
              ref={menuRef}
              role="listbox"
              style={{ position: 'fixed', left: rect.left, top: rect.top, width: rect.width, zIndex: 60 }}
              className="rounded-lg border border-[rgba(255,255,255,0.12)] bg-[#0b0d18] py-1 shadow-xl"
            >
              <p className="px-3 pb-1 pt-1.5 text-[10px] uppercase tracking-wider text-[rgba(255,255,255,0.4)]">Dashboards</p>
              {list.map((e) => {
                const isActive = e.id === activeId
                if (editingId === e.id) {
                  return (
                    <div key={e.id} className="flex items-center gap-1 px-2 py-1.5">
                      <input
                        autoFocus
                        value={draftName}
                        onChange={(ev) => setDraftName(ev.target.value)}
                        onKeyDown={(ev) => {
                          if (ev.key === 'Enter') {
                            ev.stopPropagation()
                            saveRename()
                          }
                          if (ev.key === 'Escape') {
                            ev.stopPropagation()
                            cancelRename()
                          }
                        }}
                        className="glass-input min-w-0 flex-1 text-sm"
                      />
                      <button type="button" onClick={saveRename} aria-label="Save name" className="shrink-0 rounded p-1 text-[#5eead4] transition-colors hover:text-white">
                        <Check size={14} />
                      </button>
                      <button type="button" onClick={cancelRename} aria-label="Cancel rename" className="shrink-0 rounded p-1 text-[rgba(255,255,255,0.4)] transition-colors hover:text-white">
                        <X size={14} />
                      </button>
                    </div>
                  )
                }
                return (
                  <div key={e.id} className="group flex items-center gap-0.5 px-1">
                    <button aria-label="Confirm"
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onClick={() => {
                        setActiveEntity(e.id)
                        close()
                      }}
                      className={`flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-sm transition-colors ${
                        isActive ? 'text-[#5eead4]' : 'text-[rgba(255,255,255,0.82)] hover:bg-[rgba(255,255,255,0.06)]'
                      }`}
                    >
                      <span className="truncate">{e.name}</span>
                      {isActive ? <Check size={14} className="shrink-0" /> : null}
                    </button>
                    <button
                      type="button"
                      onClick={() => startRename(e)}
                      aria-label={`Rename ${e.name}`}
                      className="shrink-0 rounded p-1 text-[rgba(255,255,255,0.35)] opacity-0 transition-all hover:text-white group-hover:opacity-100"
                    >
                      <Pencil size={13} />
                    </button>
                    {list.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => removeEntity(e.id)}
                        aria-label={`Delete ${e.name}`}
                        className="shrink-0 rounded p-1 text-[rgba(255,255,255,0.35)] opacity-0 transition-all hover:text-[#f87171] group-hover:opacity-100"
                      >
                        <Trash2 size={13} />
                      </button>
                    ) : null}
                  </div>
                )
              })}
              <div className="my-1 border-t border-[rgba(255,255,255,0.08)]" />
              <button
                type="button"
                onClick={() => {
                  navigate('/money-flow/onboarding/business')
                  close()
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[#c084fc] transition-colors hover:bg-[rgba(255,255,255,0.06)]"
              >
                <Plus size={14} /> Add dashboard
              </button>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
