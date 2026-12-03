// scripts/pointzero/fontFallbacks.mjs — two typefaces only (typeface
// correction, 2026-12-02).
//
// Tailwind's base styles read var(--default-font-family, <a system stack>) and
// var(--default-mono-font-family, <a monospace stack>). design/tokens.css
// always sets both (Hanken Grotesk), so the fallback lists are never used.
// vite.pointzero.config.js takes them out of the built CSS so it names no
// other font; check-design.mjs checks the bundle.

/** The CSS with those two fallback lists removed. */
export function dropFontFallbacks(css) {
  return css.replace(/var\(\s*(--default-(?:mono-)?font-family)\s*,[^;}]*?\)(?=\s*[;}])/g, 'var($1)')
}
