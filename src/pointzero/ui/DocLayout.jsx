// src/pointzero/ui/DocLayout.jsx — a file shown as it was written (user,
// 2026-12-09: "make this wider and main the original format"): a Word file's
// headings, lists and tables, a CSV as a table, text as it is.
//
// The Word file's HTML comes from the file, so it is never put on the page as
// HTML. It is parsed (DOMParser runs no scripts) and rebuilt as React elements
// from a short list of tags: no attributes but a table cell's span and a
// picture's data: source, no links, no styles, no scripts. Anything else keeps
// only its text.

import { createElement, Fragment } from 'react'
import { csvRows } from './csvRows.js'

const CLASS = {
  h1: 'mt-6 mb-2 text-h2 text-heading first:mt-0',
  h2: 'mt-5 mb-2 text-h3 text-heading first:mt-0',
  h3: 'mt-4 mb-1.5 text-h4 text-heading first:mt-0',
  h4: 'mt-3 mb-1 text-body font-semibold text-heading',
  h5: 'mt-3 mb-1 text-body font-semibold text-heading',
  h6: 'mt-3 mb-1 text-body font-semibold text-heading',
  p: 'my-2 text-body text-ink',
  ul: 'my-2 list-disc pl-6 text-body text-ink',
  ol: 'my-2 list-decimal pl-6 text-body text-ink',
  li: 'my-0.5 [&>p]:my-0',
  table: 'w-full border-collapse text-caption text-ink',
  thead: '', tbody: '', tfoot: '', tr: '',
  th: 'border border-line bg-tray px-3 py-1.5 text-left align-top font-semibold text-heading [&>p]:my-0 [&>p]:text-caption',
  td: 'border border-line px-3 py-1.5 align-top [&>p]:my-0 [&>p]:text-caption',
  strong: 'font-semibold', b: 'font-semibold', em: 'italic', i: 'italic', u: 'underline', s: 'line-through',
  sub: '', sup: '', br: '',
  blockquote: 'my-2 pl-4 italic text-ink-soft',
  pre: 'my-2 whitespace-pre-wrap font-data text-caption', code: 'font-data',
}
const DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript', 'svg', 'math', 'link', 'meta', 'head', 'title', 'form', 'input', 'button', 'select', 'textarea'])
const IMG = /^data:image\/(png|jpe?g|gif|webp|bmp);base64,[a-z0-9+/=\s]+$/i
const span = (v) => { const n = Number(v); return Number.isInteger(n) && n > 1 && n <= 50 ? n : undefined }

function build(node, key) {
  if (node.nodeType === 3) return node.nodeValue
  if (node.nodeType !== 1) return null
  const tag = node.tagName.toLowerCase()
  if (DROP.has(tag)) return null
  const kids = () => Array.from(node.childNodes, (c, i) => build(c, i))
  if (tag === 'img') {
    const src = node.getAttribute('src') ?? ''
    return IMG.test(src) ? <img key={key} src={src} alt={node.getAttribute('alt') ?? ''} className="my-2 inline-block max-w-full" /> : null
  }
  if (tag === 'br') return <br key={key} />
  // A table scrolls on its own when it is wider than the viewer.
  if (tag === 'table') return <div key={key} className="my-3 overflow-x-auto"><table className={CLASS.table}>{kids()}</table></div>
  if (tag === 'td' || tag === 'th') return createElement(tag, { key, className: CLASS[tag], colSpan: span(node.getAttribute('colspan')), rowSpan: span(node.getAttribute('rowspan')) }, ...kids())
  if (tag in CLASS) return createElement(tag, { key, className: CLASS[tag] || undefined }, ...kids())
  // Links, spans, divs and the rest: their text only.
  return <Fragment key={key}>{kids()}</Fragment>
}

/** React elements for a Word file's HTML, cleaned as above. */
function docElements(html) {
  if (typeof DOMParser === 'undefined') return null
  const doc = new DOMParser().parseFromString(String(html ?? ''), 'text/html')
  return Array.from(doc.body.childNodes, (c, i) => build(c, i))
}

/** The file as written: `layout` is what the server gave ({ kind: 'html' | 'text' }). */
export default function DocLayout({ layout }) {
  if (layout?.kind === 'html') return <div data-pz-role="doc-layout" className="mx-auto max-w-[80ch]">{docElements(layout.html)}</div>
  if (layout?.kind === 'text' && layout.ext === 'csv') {
    const [head = [], ...rows] = csvRows(layout.text)
    return (
      <div data-pz-role="doc-layout" className="overflow-x-auto">
        <table className={CLASS.table}>
          <thead><tr>{head.map((h, i) => <th key={i} className={CLASS.th}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={CLASS.td}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    )
  }
  if (layout?.kind === 'text') return <p data-pz-role="doc-layout" className="mx-auto max-w-[80ch] whitespace-pre-wrap text-body text-ink">{layout.text}</p>
  return null
}
