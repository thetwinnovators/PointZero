// src/pointzero/ui/safeUrl.js — which links may be rendered as links.
//
// Link targets in PointZero come from places it does not control: search
// results (evidence sources) and text the model wrote (markdown). A
// `javascript:` or `data:` target there would run on the app's origin, where
// it can read the server token (security review, 2026-12-01). Only absolute
// http(s) URLs become external links; only single-slash paths become in-app
// links ("//host" is another site). Anything else is shown as text.

/** The URL normalised, if it is absolute http(s); otherwise null. */
export function safeExternalUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    const u = new URL(value.trim())
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}

/** True for an in-app path such as "/ideas" (not "//host", not "/\\host"). */
export function isAppPath(value) {
  return typeof value === 'string' && /^\/(?![/\\])/.test(value)
}

/** The host name of a safe URL, or ''. */
export function hostOf(value) {
  const u = safeExternalUrl(value)
  return u ? new URL(u).hostname : ''
}
