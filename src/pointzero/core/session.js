// src/pointzero/core/session.js — a demo sign-in (user, 2026-12-04: "a creative
// demo SSO login"). Nothing is checked and nothing leaves this computer: the
// identity providers are acted out on the sign-in page, and the session is a
// note in this browser that says who is signed in and with which provider.

import { useSyncExternalStore } from 'react'

/** You, the project author (see core/team.js OWNER). example.com reaches nobody. */
export const DEMO_USER = { name: 'Mat K.', email: 'mat.k@example.com', title: 'Project author' }

/** The providers on the sign-in page, acted out; no logos, no real redirects. */
export const PROVIDERS = [
  { id: 'okta', label: 'Okta', host: 'example.okta.com' },
  { id: 'entra', label: 'Microsoft Entra ID', host: 'login.example.com' },
  { id: 'google', label: 'Google Workspace', host: 'accounts.example.com' },
  { id: 'saml', label: 'Company SAML', host: 'sso.example.com' },
]
/**
 * The role you sign in as (demo only, user 2026-12-09: "allow me to switch roles here (admin role)
 * to view the draft of the admin portal"). Nothing is enforced: the admin portal is a draft to look at.
 */
export const ROLES = [
  { value: 'member', label: 'Member' },
  { value: 'admin', label: 'Admin' },
]
export const isAdmin = (session) => session?.role === 'admin'

export const providerOf = (id) => PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0]

/** The provider a work email's domain points to: the demo sends every domain to Okta, unless it names another. */
export function providerForEmail(email) {
  const domain = String(email ?? '').split('@')[1]?.toLowerCase() ?? ''
  if (!domain || !domain.includes('.')) return null
  if (/(outlook|microsoft|live|hotmail)\./.test(domain)) return providerOf('entra')
  if (/(gmail|google)\./.test(domain)) return providerOf('google')
  return providerOf('okta')
}

const KEY = 'pz_session'
const listeners = new Set()
const emit = () => { for (const fn of listeners) fn() }

// Tests run signed in unless they sign out, so the rest of the app is tested as before.
const SIGNED_IN_BY_DEFAULT = import.meta.env?.MODE === 'test'

function read() {
  try {
    const raw = globalThis.localStorage?.getItem(KEY)
    if (raw === 'signed-out') return null
    if (raw) {
      const s = JSON.parse(raw)
      // One demo account: its name always comes from DEMO_USER, so a session saved before a
      // rename shows the new name (user, 2026-12-18: "Swap Chech A. to Mat K.").
      if (s && s.name) return { ...s, name: DEMO_USER.name, email: s.email === 'chech.a@example.com' ? DEMO_USER.email : s.email }
    }
  } catch { /* unreadable: treated as signed out */ }
  return SIGNED_IN_BY_DEFAULT ? { ...DEMO_USER, provider: 'okta', since: null } : null
}

let current = read()

export const getSession = () => current

// Your photo outlives signing out, so it is there when you sign in again.
const PHOTO_KEY = 'pz_session_photo'
function lastPhoto() { try { return globalThis.localStorage?.getItem(PHOTO_KEY) || null } catch { return null } }

/** Signs in as the demo user through a provider. */
export function signIn(providerId, email = DEMO_USER.email, role = 'member') {
  current = { ...DEMO_USER, email: email || DEMO_USER.email, provider: providerOf(providerId).id, role: role === 'admin' ? 'admin' : 'member', since: new Date().toISOString(), ...(lastPhoto() ? { photo: lastPhoto() } : {}) }
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(current)) } catch { /* private mode: this visit only */ }
  emit()
  return current
}

/** Your photo (a small data: URL), or none: kept with the session in this browser. */
const withoutPhoto = (o) => { const out = { ...o }; delete out.photo; return out }

export function setSessionPhoto(photo) {
  if (!current) return
  current = photo ? { ...current, photo } : withoutPhoto(current)
  try { if (photo) globalThis.localStorage?.setItem(PHOTO_KEY, photo); else globalThis.localStorage?.removeItem(PHOTO_KEY) } catch { /* private mode */ }
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(current)) } catch { /* private mode */ }
  emit()
}

export function signOut() {
  current = null
  try { globalThis.localStorage?.setItem(KEY, 'signed-out') } catch { /* private mode */ }
  emit()
}

export function subscribeSession(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export const useSession = () => useSyncExternalStore(subscribeSession, getSession, getSession)
