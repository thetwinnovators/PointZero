// src/pointzero/views/auth/UserMenu.jsx — your avatar at the right end of the
// global header (user, 2026-12-04). Click it for who you are signed in as,
// Settings, and Sign out, which returns you to the demo sign-in page.

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, Landmark, LogOut, Settings as SettingsIcon, ShieldCheck, X } from 'lucide-react'
import { useSession, signOut, providerOf, setSessionPhoto, isAdmin } from '../../core/session.js'
import { squarePhoto } from '../../ui/squarePhoto.js'
import { showToast } from '../../ui/toastStore.js'
import { initials } from '../../core/team.js'
import { MenuButton } from '../../design/components/Menu.jsx'

// The library menu (rollout, 2026-12-09) does the opening, closing, keys and
// focus; this file keeps the photo trigger, the header and the items.
export default function UserMenu() {
  const session = useSession()
  const navigate = useNavigate()
  // The hidden file input, kept in state so the menu item can open it.
  const [fileEl, setFileEl] = useState(null)

  async function chosen(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    try { setSessionPhoto(await squarePhoto(f)); showToast({ severity: 'success', title: 'Photo updated', durationMs: 3000 }) } catch (err) { showToast({ severity: 'error', title: 'Photo not added', body: err.message, durationMs: 4000 }) }
  }

  if (!session) return null
  const provider = providerOf(session.provider)
  const items = [
    { id: 'photo', pzId: 'shell.user.photo', label: session.photo ? 'Change photo' : 'Add a photo', icon: Camera, onSelect: () => fileEl?.click() },
    ...(session.photo ? [{ id: 'photo-remove', pzId: 'shell.user.photo.remove', label: 'Remove photo', icon: X, onSelect: () => setSessionPhoto(null) }] : []),
    ...(isAdmin(session) ? [{ id: 'admin', pzId: 'shell.user.admin', label: 'Admin portal (draft)', icon: Landmark, onSelect: () => navigate('/admin') }] : []),
    { id: 'settings', pzId: 'shell.user.settings', label: 'Settings', icon: SettingsIcon, onSelect: () => navigate('/settings') },
    { id: 'signout', pzId: 'shell.user.signout', label: 'Sign out', icon: LogOut, onSelect: () => signOut() },
  ]
  const header = (
    <div>
      <div className="flex items-center gap-3 px-3 pb-3 pt-2">
        <span aria-hidden="true" className="inline-flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-pill border-2 border-primary bg-primary-tint text-caption font-semibold text-primary">
          {session.photo ? <img src={session.photo} alt="" className="h-full w-full object-cover" draggable="false" /> : initials(session.name)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-body font-semibold text-heading">{session.name}</p>
          <p className="truncate text-caption font-normal text-ink-soft">{session.email}</p>
        </div>
      </div>
      <p className="mx-3 mb-2 flex items-center gap-1.5 border-t border-line pt-2 text-caption font-normal text-ink-soft">
        <ShieldCheck size={14} strokeWidth={2} className="text-primary" aria-hidden="true" />Signed in with {provider.label}{isAdmin(session) ? ' as admin' : ''} (demo)
      </p>
    </div>
  )

  return (
    <>
      <MenuButton pzId="shell.user.menu" label={`${session.name}: account menu`} menuLabel="Account" items={items} align="end" header={header} className="flex-shrink-0"
        trigger={(props) => (
          <button {...props} type="button" data-pz-id="shell.user" aria-label={`${session.name}: account menu`} title={`${session.name} · ${session.email}`}
            className={`inline-flex h-9 w-9 items-center justify-center overflow-hidden rounded-pill bg-primary text-caption font-semibold text-page transition-[box-shadow,transform] duration-150 ease-out-soft hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${props['aria-expanded'] ? 'ring-2 ring-focus' : ''}`}>
            {session.photo ? <img src={session.photo} alt="" className="h-full w-full object-cover" draggable="false" /> : <span aria-hidden="true">{initials(session.name)}</span>}
          </button>
        )} />
      <input ref={setFileEl} data-pz-id="shell.user.photo-input" type="file" accept="image/*" className="hidden" tabIndex={-1} aria-hidden="true" onChange={chosen} />
    </>
  )
}
