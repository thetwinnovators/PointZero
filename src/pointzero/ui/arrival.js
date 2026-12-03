// src/pointzero/ui/arrival.js — what happens when you arrive somewhere new:
// a new page, the next step of the start, or another phase of a project.
//
// The usability test of 2026-12-03 found pages opening scrolled to the
// bottom (the scroll position carried over from the step before) and focus
// left on the page body. On every arrival the page now goes to the top, focus
// moves to its heading (or the content that changed) and a screen reader hears
// where it is. Back (a history pop) keeps the browser's own scroll position.

import { useEffect, useRef } from 'react'

const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]'

/** Say `text` once through a polite live region shared by the whole app. */
export function announce(text) {
  if (typeof document === 'undefined' || !text) return
  let live = document.getElementById('pz-announcer')
  if (!live) {
    live = document.createElement('div')
    live.id = 'pz-announcer'
    live.setAttribute('role', 'status')
    live.setAttribute('aria-live', 'polite')
    live.className = 'sr-only'
    document.body.appendChild(live)
  }
  live.textContent = ''
  // Set after a tick, so the same words said twice are heard twice.
  setTimeout(() => { live.textContent = text }, 30)
}

/** Focus `el` without scrolling, making it focusable first if it is not (headings, regions). */
export function focusQuietly(el) {
  if (!el || typeof el.focus !== 'function') return false
  if (!el.matches(FOCUSABLE)) el.setAttribute('tabindex', '-1')
  el.focus({ preventScroll: true })
  return document.activeElement === el
}

/** To the top of the page, at once. */
export function toTop() {
  try { window.scrollTo({ top: 0, left: 0, behavior: 'instant' }) } catch { /* no window */ }
}

/**
 * Run an arrival when `key` changes (not on the first render): scroll to the
 * top, focus `target` and announce `message`. With `keepFocusOutside` (a ref),
 * focus still on a control outside that element (a phase tab, a header
 * button) stays where it is; focus that was lost or inside it moves.
 */
export function useArrival(key, { target, message, keepFocusOutside } = {}) {
  const seen = useRef(key)
  useEffect(() => {
    if (seen.current === key) return
    seen.current = key
    toTop()
    const active = document.activeElement
    const region = keepFocusOutside?.current
    const keep = region && active && active !== document.body && active.isConnected && !region.contains(active)
    if (!keep) focusQuietly(typeof target === 'function' ? target() : target?.current)
    if (message) announce(typeof message === 'function' ? message() : message)
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * A form that opens in place: focus its first text box (or first field) when
 * it appears, so the keyboard and a screen reader land in it, and give focus
 * back to what opened it if focus would otherwise fall to the page body.
 */
export function useFocusOnOpen() {
  const ref = useRef(null)
  useEffect(() => {
    const opener = document.activeElement
    const box = ref.current
    const field = box?.querySelector('textarea:not([disabled]), input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([disabled])')
      ?? box?.querySelector('select:not([disabled]), input:not([disabled])')
    if (field) {
      field.focus({ preventScroll: true })
      field.scrollIntoView?.({ block: 'nearest' })
    }
    return () => {
      setTimeout(() => {
        const now = document.activeElement
        if ((!now || now === document.body) && opener?.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true })
      }, 0)
    }
  }, [])
  return ref
}
