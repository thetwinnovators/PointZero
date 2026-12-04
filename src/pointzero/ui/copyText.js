// src/pointzero/ui/copyText.js — copy text to the clipboard and say so
// (user, 2026-12-04: "a way for users to copy the content on the page").

import { showToast } from './toastStore.js'

/** Controls and hidden helpers, left out of what is copied. */
const SKIP = 'button, input, textarea, select, [role="tablist"], [aria-hidden="true"], .sr-only, [data-pz-nocopy]'

/**
 * The text of an element as it reads on the page, without its buttons or
 * hidden parts, tidied (no runs of blank lines). A copy is laid out off
 * screen for a moment so line breaks between blocks are kept.
 */
export function textOf(el) {
  if (!el) return ''
  let raw
  try {
    const clone = el.cloneNode(true)
    clone.querySelectorAll(SKIP).forEach((n) => n.remove())
    Object.assign(clone.style, { position: 'fixed', left: '-100000px', top: '0', width: `${el.clientWidth || 800}px` })
    document.body.appendChild(clone)
    raw = clone.innerText ?? clone.textContent
    clone.remove()
  } catch {
    raw = el.innerText ?? el.textContent
  }
  return String(raw ?? '').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** Copies `text`; resolves true when it worked. Shows a short toast either way. */
export async function copyText(text, { title = 'Copied' } = {}) {
  const t = String(text ?? '').trim()
  if (!t) { showToast({ severity: 'info', title: 'Nothing to copy here' }); return false }
  try {
    await navigator.clipboard.writeText(t)
    showToast({ severity: 'success', title, durationMs: 2000 })
    return true
  } catch {
    showToast({ severity: 'info', title: 'The browser blocked copying', body: 'Select the text and press Ctrl+C instead.' })
    return false
  }
}
