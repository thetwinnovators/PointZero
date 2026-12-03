// src/pointzero/core/coverOwn.js — a card cover when no photo fits (user,
// 2026-12-03: "use the fallback option, either generate the image or allow the
// user to upload an image"). Two kinds, both kept in this browser only:
//   - an image you upload, shrunk to the cover's size before it is stored;
//   - a pattern drawn from the project's title, in the brand's teals.
// Nothing leaves this computer. Pure apart from localStorage and the canvas.

const KEY = 'pz_card_photo_own'
export const readOwn = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return v && typeof v === 'object' ? v : {} } catch { return {} } }
/** False when the browser would not store it (full, or site data blocked). */
export const writeOwn = (all) => { try { localStorage.setItem(KEY, JSON.stringify(all)); return true } catch { return false } }

// A small stable hash, so the same title always draws the same pattern.
function hash(text) {
  let h = 2166136261
  for (const ch of String(text ?? '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) }
  return h >>> 0
}
function rng(seed) {
  let a = seed || 1
  return () => { a ^= a << 13; a ^= a >>> 17; a ^= a << 5; return ((a >>> 0) % 10000) / 10000 }
}

const TEALS = ['#006E74', '#005974', '#002F35', '#BFDBDC', '#E8F6F7']

/** An SVG data URL: overlapping soft circles and a wave, placed by the title. */
export function patternCover(title, salt = 0) {
  const r = rng(hash(`${title}#${salt}`))
  const w = 640, h = 256
  const bg = r() < 0.5 ? TEALS[4] : TEALS[3]
  const shapes = []
  for (let i = 0; i < 6; i++) {
    const c = TEALS[Math.floor(r() * 3)]
    const cx = Math.round(r() * w), cy = Math.round(r() * h), rad = Math.round(40 + r() * 140)
    shapes.push(`<circle cx="${cx}" cy="${cy}" r="${rad}" fill="${c}" fill-opacity="${(0.12 + r() * 0.3).toFixed(2)}"/>`)
  }
  const y = Math.round(h * (0.45 + r() * 0.3))
  const wave = `<path d="M0 ${y} C ${w * 0.3} ${y - 70}, ${w * 0.6} ${y + 70}, ${w} ${y - 20} L ${w} ${h} L 0 ${h} Z" fill="${TEALS[0]}" fill-opacity="0.85"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice"><rect width="${w}" height="${h}" fill="${bg}"/>${shapes.join('')}${wave}</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/** A picked image file, cropped and shrunk to 800 × 320 JPEG, as a data URL. */
export function shrinkImage(file, { w = 800, h = 320 } = {}) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) { reject(new Error('That file is not an image.')); return }
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const scale = Math.max(w / img.width, h / img.height)
      const sw = w / scale, sh = h / scale
      const canvas = document.createElement('canvas')
      canvas.width = w; canvas.height = h
      canvas.getContext('2d').drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, w, h)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/jpeg', 0.8))
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('The image could not be read.')) }
    img.src = url
  })
}
