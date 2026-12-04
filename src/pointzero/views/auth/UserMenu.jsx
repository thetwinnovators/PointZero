// src/pointzero/views/auth/UserMenu.jsx — your avatar at the right end of the
// global header (user, 2026-12-04). Click it for who you are signed in as,
// Settings, and Sign out, which returns you to the demo sign-in page.

import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { LogOut, Settings as SettingsIcon, ShieldCheck } from 'lucide-react'
import { useSession, signOut, providerOf } from '../../core/session.js'
import { initials } from '../../core/team.js'

const ITEM = 'flex w-full items-center gap-3 rounded-sm px-3 py-2 text-left text-body text-ink transition-colors duration-150 hover:bg-subtle focus-visible:bg-subtle focus-visible:outline-none'

export default function UserMenu() {
  const session = useSession()
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  const button = useRef(null)

  // Closes on a click outside or Escape; focus goes back to the avatar.
  useEffect(() => {
    if (!open) return undefined
    const away = (e) => { if (!box.current?.contains(e.target)) setOpen(false) }
    const key = (e) => {
      if (e.key === 'Escape') { setOpen(false); button.current?.focus() }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const items = [...box.current.querySelectorAll('[role="menuitem"]')]
        const i = items.indexOf(document.activeElement)
        items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
      }
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', key)
    box.current?.querySelector('[role="menuitem"]')?.focus()
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key) }
  }, [open])

  if (!session) return null
  const provider = providerOf(session.provider)

  return (
    <div ref={box} className="relative flex-shrink-0">
      <button ref={button} type="button" data-pz-id="shell.user" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}
        aria-label={`${session.name}: account menu`} title={`${session.name} · ${session.email}`}
        className={`inline-flex h-9 w-9 items-center justify-center rounded-pill border-2 bg-primary text-caption font-semibold text-page transition-[border-color,transform] duration-150 ease-out-soft hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${open ? 'border-focus' : 'border-page'}`}>
        <span aria-hidden="true">{initials(session.name)}</span>
      </button>
      {open && (
        <div role="menu" aria-label="Account" data-pz-id="shell.user.menu"
          className="absolute right-0 top-11 z-50 flex w-72 flex-col rounded-md border border-line bg-page p-2 shadow-raised">
          <div className="flex items-center gap-3 px-3 pb-3 pt-2">
            <span aria-hidden="true" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-pill border-2 border-primary bg-primary-tint text-caption font-semibold text-primary">{initials(session.name)}</span>
            <div className="min-w-0">
              <p className="truncate text-body font-semibold text-heading">{session.name}</p>
              <p className="truncate text-caption font-normal text-ink-soft">{session.email}</p>
            </div>
          </div>
          <p className="mx-3 mb-2 flex items-center gap-1.5 border-t border-line pt-2 text-caption font-normal text-ink-soft">
            <ShieldCheck size={14} strokeWidth={2} className="text-primary" aria-hidden="true" />Signed in with {provider.label} (demo)
          </p>
          <Link to="/settings" role="menuitem" data-pz-id="shell.user.settings" className={ITEM} onClick={() => setOpen(false)}>
            <SettingsIcon size={18} strokeWidth={1.5} className="text-ink-soft" aria-hidden="true" />Settings
          </Link>
          <button type="button" role="menuitem" data-pz-id="shell.user.signout" className={ITEM} onClick={() => { setOpen(false); signOut() }}>
            <LogOut size={18} strokeWidth={1.5} className="text-ink-soft" aria-hidden="true" />Sign out
          </button>
        </div>
      )}
    </div>
  )
}
