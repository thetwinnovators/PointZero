// src/pointzero/views/proposal/proposalStyle.js — the client proposal's look,
// one stylesheet for the preview in the modal and for the PDF, so the PDF
// is the preview (user, 2026-12-07). A slide is a 1280 × 720 canvas; the
// preview scales it, the PDF prints it on a 16:9 page.
//
// Colours are the app's tokens, read when the sheet is made, and your
// company's accent from Settings (user, 2026-12-07: "make sure that the
// proposal used the branding"). Nothing is written out as a literal here.

const TOKENS = ['title', 'heading', 'ink', 'ink-soft', 'line', 'subtle', 'page', 'primary', 'primary-tint']

/** The token values now in force, from the page. */
export function readTokens(doc = typeof document !== 'undefined' ? document : null) {
  const out = {}
  if (!doc) return out
  const cs = getComputedStyle(doc.documentElement)
  for (const t of TOKENS) out[t] = cs.getPropertyValue(`--color-${t}`).trim()
  return out
}

const SAFE_COLOUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$|^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$|^oklch\([\d.%\s/]+\)$/i
const safe = (v, fallback) => (SAFE_COLOUR.test(String(v ?? '').trim()) ? String(v).trim() : fallback)

/**
 * The stylesheet, scoped under `.pzp`. `accent` is the company colour; with
 * none, the app's title teal. `print` adds the page rules for the PDF.
 */
export function proposalCss({ tokens = {}, accent = '', print = false } = {}) {
  const t = (k) => safe(tokens[k], `var(--color-${k})`)
  const a = safe(accent, t('title'))
  return `
.pzp { --a: ${a}; --h: ${t('heading')}; --i: ${t('ink')}; --s: ${t('ink-soft')}; --l: ${t('line')}; --sub: ${t('subtle')}; --pg: ${t('page')};
  --a-tint: color-mix(in srgb, var(--a) 8%, var(--pg)); --a-deep: color-mix(in srgb, var(--a) 45%, var(--h));
  --on-dark: color-mix(in srgb, var(--pg) 82%, transparent); --on-dark-soft: color-mix(in srgb, var(--pg) 66%, transparent); --rule-dark: color-mix(in srgb, var(--pg) 18%, transparent);
  font-family: 'Hanken Grotesk', 'Public Sans', 'Segoe UI', Arial, sans-serif; color: var(--h); }
/* The look of the project report's PDF (user, 2026-12-07): a full-bleed
   gradient cover with a dark details band, then white pages with a running
   header, a numbered title, hairline rules and square corners. */
.pzp *, .pzp *::before, .pzp *::after { box-sizing: border-box; }
.pzp .slide { position: relative; width: 1280px; height: 720px; overflow: hidden; background: var(--pg); padding: 76px 84px 84px; display: flex; flex-direction: column; gap: 24px; font-size: 20px; line-height: 1.55; }
.pzp .runhead { position: absolute; left: 84px; right: 84px; top: 30px; display: flex; justify-content: space-between; gap: 24px; font-size: 14px; letter-spacing: .18em; text-transform: uppercase; color: var(--s); white-space: nowrap; overflow: hidden; }
.pzp .sec { display: flex; align-items: baseline; gap: 16px; }
.pzp .sec-n { font-size: 18px; font-weight: 600; color: var(--s); letter-spacing: .04em; font-variant-numeric: tabular-nums; }
.pzp h2 { margin: 0; font-family: 'Public Sans', 'Hanken Grotesk', sans-serif; font-size: 40px; line-height: 1.15; font-weight: 600; color: var(--h); max-width: 28ch; letter-spacing: -0.025em; }
.pzp p { margin: 0; max-width: 64ch; }
.pzp .eyebrow, .pzp .kicker { font-size: 14px; font-weight: 600; letter-spacing: .26em; text-transform: uppercase; color: var(--s); }
.pzp .muted { color: var(--s); font-size: 16px; }
.pzp .small { font-size: 15px; }
.pzp .lead { font-size: 21px; color: var(--i); }
.pzp .foot { position: absolute; left: 84px; right: 84px; bottom: 28px; display: flex; align-items: center; gap: 20px; font-size: 14px; color: var(--s); }
.pzp .foot .grow { flex: 1; }
.pzp .foot img { height: 18px; width: auto; }
.pzp .cover { padding: 56px 84px 0; color: var(--pg); background: var(--a-deep); background-image: linear-gradient(120deg, var(--a) 0%, var(--a-deep) 100%); gap: 0; }
.pzp .brandline { display: flex; align-items: center; gap: 14px; padding-bottom: 18px; border-bottom: 1px solid var(--rule-dark); }
.pzp .brandline img { height: 34px; width: auto; max-width: 200px; object-fit: contain; background: var(--pg); padding: 4px 8px; }
.pzp .brandline .name { font-family: 'Public Sans', sans-serif; font-size: 22px; font-weight: 600; color: var(--pg); }
.pzp .brandline .sub { margin-left: auto; font-size: 14px; letter-spacing: .16em; text-transform: uppercase; color: var(--on-dark-soft); }
.pzp .cover .kicker { color: var(--on-dark); margin: 64px 0 18px; }
.pzp .cover h2 { color: var(--pg); font-size: 56px; line-height: 1.06; max-width: 18ch; }
/* A long cover title steps down so it stays on the slide (user, 2026-12-09: it ran off the bottom). */
.pzp .cover h2.fit-m { font-size: 44px; line-height: 1.08; max-width: 24ch; }
.pzp .cover h2.fit-l { font-size: 36px; line-height: 1.1; max-width: 28ch; }
.pzp .cover h2.fit-xl { font-size: 30px; line-height: 1.12; max-width: 30ch; }
.pzp .cover .lead { color: var(--on-dark); max-width: 46ch; margin-top: 20px; font-size: 20px; }
.pzp .figure { position: absolute; top: 150px; right: 84px; width: 300px; border: 1px solid var(--rule-dark); padding: 22px; }
.pzp .figure .k { font-size: 14px; letter-spacing: .2em; text-transform: uppercase; color: var(--on-dark-soft); font-weight: 600; }
.pzp .figure .v { font-family: 'Public Sans', sans-serif; font-size: 40px; font-weight: 600; line-height: 1.1; margin-top: 8px; color: var(--pg); letter-spacing: -.02em; }
.pzp .figure .s { font-size: 15px; color: var(--on-dark); margin-top: 6px; }
.pzp .meta { position: absolute; left: 0; right: 0; bottom: 0; margin: 0; padding: 26px 84px 32px; background: var(--h); display: grid; grid-template-columns: repeat(4, 1fr); }
.pzp .meta > div { border-left: 1px solid var(--rule-dark); padding: 0 16px; }
.pzp .meta > div:first-child { border-left: 0; padding-left: 0; }
.pzp .meta dt { font-size: 14px; letter-spacing: .18em; text-transform: uppercase; color: var(--on-dark-soft); font-weight: 600; }
.pzp .meta dd { margin: 6px 0 0; font-size: 17px; color: var(--pg); }
.pzp .callout { border-top: 1px solid var(--h); border-bottom: 1px solid var(--l); padding: 16px 0; font-size: 21px; color: var(--h); max-width: 62ch; }
.pzp blockquote { margin: 0; font-family: 'Public Sans', sans-serif; font-size: 28px; line-height: 1.35; color: var(--h); max-width: 42ch; padding-top: 16px; border-top: 1px solid var(--h); }
.pzp blockquote cite { display: block; margin-top: 10px; font-size: 15px; font-style: normal; color: var(--s); letter-spacing: .12em; text-transform: uppercase; }
.pzp .row { display: grid; gap: 28px; grid-auto-flow: column; grid-auto-columns: 1fr; }
.pzp .card { border-top: 1px solid var(--h); padding-top: 14px; display: flex; flex-direction: column; gap: 6px; font-size: 17px; min-width: 0; }
.pzp .card b { font-family: 'Public Sans', sans-serif; font-size: 20px; color: var(--h); font-weight: 600; }
.pzp .num { font-size: 16px; font-weight: 600; color: var(--a); letter-spacing: .04em; font-variant-numeric: tabular-nums; }
.pzp ul.ticks { list-style: none; margin: 0; padding: 0; display: grid; gap: 0; }
.pzp ul.ticks li { padding: 8px 0 8px 26px; position: relative; font-size: 18px; border-bottom: 1px solid var(--l); }
.pzp ul.ticks li::before { content: ''; position: absolute; left: 2px; top: 17px; width: 10px; height: 6px; border-left: 2px solid var(--a); border-bottom: 2px solid var(--a); transform: rotate(-45deg); }
.pzp .box { border-top: 1px solid var(--h); padding: 12px 0 0; font-size: 17px; }
.pzp .box h3, .pzp h3 { margin: 0 0 6px; font-size: 14px; font-weight: 600; letter-spacing: .18em; text-transform: uppercase; color: var(--s); }
.pzp table { border-collapse: collapse; width: 100%; font-size: 17px; }
.pzp th { text-align: left; font-weight: 600; color: var(--s); font-size: 14px; letter-spacing: .18em; text-transform: uppercase; padding: 8px 12px 8px 0; border-bottom: 1px solid var(--h); }
.pzp td { padding: 10px 12px 10px 0; border-bottom: 1px solid var(--l); vertical-align: top; color: var(--h); }
.pzp .slide.tight { gap: 16px; }
.pzp .tl { display: grid; column-gap: 4px; row-gap: 6px; align-items: center; }
.pzp .tl-wk { font-size: 14px; color: var(--s); border-bottom: 1px solid var(--h); padding-bottom: 6px; white-space: nowrap; overflow: hidden; }
.pzp .tl-wk b { display: block; font-size: 14px; font-weight: 600; color: var(--h); }
.pzp .tl-name { font-size: 17px; font-weight: 600; color: var(--h); padding-right: 12px; }
.pzp .tl-bar { position: relative; height: 30px; display: flex; align-items: center; padding: 0 28px 0 12px; background: var(--a-tint); border: 1px solid var(--a); font-size: 15px; color: var(--h); white-space: nowrap; overflow: hidden; }
.pzp .tl-ms { position: absolute; right: 8px; top: 8px; width: 12px; height: 12px; background: var(--a); transform: rotate(45deg); }
.pzp .tl-key { display: flex; align-items: center; gap: 8px; font-size: 14px; color: var(--s); align-self: end; padding-bottom: 6px; }
.pzp .tl-key i { width: 10px; height: 10px; background: var(--a); transform: rotate(45deg); }
.pzp .tasks { display: grid; grid-template-columns: 1fr 1fr; column-gap: 32px; }
.pzp .tasks li { font-size: 15px; line-height: 1.5; padding-top: 6px; padding-bottom: 0; margin-bottom: 6px; max-height: calc(3em + 6px); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; border-bottom: 0; }
.pzp .tasks li::before { top: 14px; }
.pzp .options { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 20px; }
.pzp .option { border: 1px solid var(--l); border-top: 1px solid var(--h); padding: 18px 20px; display: flex; flex-direction: column; gap: 6px; font-size: 16px; }
.pzp .option.rec { border: 1px solid var(--a); background: var(--a-tint); }
.pzp .option .price { font-family: 'Public Sans', sans-serif; font-size: 34px; font-weight: 600; color: var(--h); letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
.pzp .option .tag { align-self: flex-start; font-size: 14px; font-weight: 600; letter-spacing: .18em; text-transform: uppercase; color: var(--a); border: 1px solid var(--a); padding: 1px 8px; }
.pzp .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; margin-top: auto; }
.pzp .sign div { border-top: 1px solid var(--h); padding-top: 8px; font-size: 15px; color: var(--s); }
.pzp .sign b { color: var(--h); display: block; font-size: 17px; }
.pzp .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; }
.pzp .ed { cursor: text; outline: 2px dashed transparent; outline-offset: 4px; transition: outline-color 150ms; }
.pzp .ed:hover, .pzp .ed:focus-visible { outline-color: var(--a); }
.pzp .cover .ed:hover, .pzp .cover .ed:focus-visible { outline-color: var(--pg); }
.pzp .ed-input { font: inherit; color: var(--h); width: 100%; resize: none; border: 2px solid var(--a); padding: 2px 6px; background: var(--pg); line-height: inherit; }
${print ? `
@page { size: 338.67mm 190.5mm; margin: 0; }
html, body { margin: 0; padding: 0; background: var(--pg); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.pzp .slide { break-after: page; page-break-after: always; }
.pzp .slide:last-child { break-after: auto; page-break-after: auto; }
` : ''}`
}
