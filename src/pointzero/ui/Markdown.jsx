import { useState, useRef, useEffect, memo, useMemo, Fragment } from 'react'
import { Link } from 'react-router-dom'
import { Copy, Check, ExternalLink } from 'lucide-react'
import { Highlight, themes } from 'prism-react-renderer'
import { safeExternalUrl, isAppPath } from './safeUrl.js'

const lightTheme = themes.github

// ─── Block parser ────────────────────────────────────────────────────────────

/**
 * Split markdown content into a flat list of block objects.
 * Exported so it can be unit-tested independently.
 *
 * Block shapes:
 *   { type: 'heading',   level: 1|2|3…, text: string }
 *   { type: 'list',      ordered: boolean, items: string[] }
 *   { type: 'code',      lang: string, code: string }
 *   { type: 'paragraph', text: string }
 */
function parseBlocks(content) {
  if (!content) return []
  const blocks = []
  const lines = content.replace(/\r\n?/g, '\n').split('\n')
  let i = 0

  while (i < lines.length) {
    const line = lines[i]

    // Code fence — read until closing ``` or end of content
    if (/^```/.test(line)) {
      const lang = line.replace(/^```/, '').trim().toLowerCase()
      const buf = []
      i++
      while (i < lines.length && !/^```/.test(lines[i])) {
        buf.push(lines[i])
        i++
      }
      if (i < lines.length) i++ // skip closing fence if present
      blocks.push({ type: 'code', lang, code: buf.join('\n') })
      continue
    }

    // ATX heading  #  ##  ###  …
    const h = line.match(/^(#{1,6})\s+(.+)$/)
    if (h) {
      blocks.push({ type: 'heading', level: h[1].length, text: h[2].trim() })
      i++
      continue
    }

    // List — consecutive lines starting with -  *  +  or  N.
    if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line)
      const itemText = line.replace(/^\s*([-*+]|\d+\.)\s+/, '')

      // Numbered item whose entire content is **Bold text** or **Bold text:**
      // → treat as a section heading rather than a list item
      if (ordered && /^\*\*[^*]+\*\*:?\s*$/.test(itemText)) {
        const headingText = itemText.replace(/^\*\*/, '').replace(/\*\*:?\s*$/, '')
        blocks.push({ type: 'heading', level: 3, text: headingText, fromList: true })
        i++
        continue
      }

      const items = []
      while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i])) {
        // Stop if list marker type switches (ordered ↔ unordered)
        const lineOrdered = /^\s*\d+\./.test(lines[i])
        if (lineOrdered !== ordered) break
        items.push(lines[i].replace(/^\s*([-*+]|\d+\.)\s+/, ''))
        i++
        // A loose list (blank lines between items) is still one list, so it
        // numbers 1, 2, 3 rather than 1, 1, 1 (user, 2026-12-07). Not across a
        // numbered bold-only line, which is a heading (above).
        let j = i
        while (j < lines.length && !lines[j].trim()) j++
        if (j > i && j < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[j])
          && /^\s*\d+\./.test(lines[j]) === ordered
          && !(ordered && /^\*\*[^*]+\*\*:?\s*$/.test(lines[j].replace(/^\s*\d+\.\s+/, '')))) i = j
      }
      blocks.push({ type: 'list', ordered, items })
      continue
    }

    // Blank line — ignored
    if (!line.trim()) {
      i++
      continue
    }

    // Markdown table — header row with pipes + separator row of dashes/colons
    if (/\|/.test(line) && lines[i + 1] && /^\s*\|?[\s:|-]+\|[\s:|-]+/.test(lines[i + 1])) {
      const splitRow = (r) =>
        r.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim())
      const headers = splitRow(line)
      let j = i + 2 // skip separator
      const rows = []
      while (j < lines.length && /\|/.test(lines[j])) {
        rows.push(splitRow(lines[j]))
        j++
      }
      blocks.push({ type: 'table', headers, rows })
      i = j
      continue
    }

    // Paragraph — gather consecutive non-blank, non-block-start lines
    const buf = [line]
    i++
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6}\s|```|\s*([-*]|\d+\.)\s)/.test(lines[i])
    ) {
      buf.push(lines[i])
      i++
    }
    blocks.push({ type: 'paragraph', text: buf.join(' ') })
  }

  return blocks
}

// ─── Inline renderer ─────────────────────────────────────────────────────────

// Matches (in order): markdown link, bare external URL, bare internal PointZero
// path, inline code, bold (**), italic (* or _).
const INLINE_RE = /\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>"')\]]+)|(\/(?:topics|documents|discover|memory|chat|education|search)(?:\/[A-Za-z0-9_-]+)?|\/topic\/[A-Za-z0-9_-]+)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*|_([^_]+)_/g

function renderInlineText(text) {
  if (!text) return null
  const parts = []
  let last = 0
  let key = 0
  // Reset lastIndex each call — the regex is module-level so we clone flags
  const re = new RegExp(INLINE_RE.source, 'g')

  for (const m of String(text).matchAll(re)) {
    if (m.index > last) parts.push(text.slice(last, m.index))

    if (m[1] != null) {
      // [label](href)
      const label = m[1], href = m[2]
      const external = safeExternalUrl(href)
      if (isAppPath(href)) {
        parts.push(
          <Link key={key++} to={href} onClick={(e) => e.stopPropagation()}
            data-pz-id="content.markdown.link" className="text-primary underline underline-offset-2 hover:text-primary-hover">
            {label}
          </Link>
        )
      } else if (!external) {
        // javascript:, data:, //host and other non-web targets: text, never a link.
        parts.push(label)
      } else {
        const k = key++
        parts.push(
          <Fragment key={k}>
            <a href={external} target="_blank" rel="noopener noreferrer"
              data-pz-id="content.markdown.link" className="text-primary underline underline-offset-2 hover:text-primary-hover">
              {label}
            </a>
          </Fragment>
        )
      }
    } else if (m[3] != null) {
      // Bare external URL
      const k = key++
      const external = safeExternalUrl(m[3])
      parts.push(external ? (
        <Fragment key={k}>
          <a href={external} target="_blank" rel="noopener noreferrer"
            data-pz-id="content.markdown.link" className="break-all text-primary underline underline-offset-2 hover:text-primary-hover">
            {m[3]}
          </a>
        </Fragment>
      ) : m[3])
    } else if (m[4] != null) {
      // Bare internal PointZero path
      parts.push(
        <Link key={key++} to={m[4]} onClick={(e) => e.stopPropagation()}
          data-pz-id="content.markdown.link" className="break-all text-primary underline underline-offset-2 hover:text-primary-hover">
          {m[4]}
        </Link>
      )
    } else if (m[5] != null) {
      parts.push(
        <code key={key++} className="rounded-xs border border-line bg-subtle px-1.5 py-0.5 text-caption font-normal text-ink-soft [overflow-wrap:anywhere]">{m[5]}</code>
      )
    } else if (m[6] != null) {
      parts.push(<strong key={key++} className="font-semibold text-ink">{m[6]}</strong>)
    } else if (m[7] != null || m[8] != null) {
      parts.push(<em key={key++}>{m[7] ?? m[8]}</em>)
    }

    last = m.index + m[0].length
  }

  if (last < text.length) parts.push(text.slice(last))
  return parts.length ? parts : text
}

// ─── CodeBlock sub-component ─────────────────────────────────────────────────

// Languages where the Preview button is shown (browser can execute these).
const PREVIEW_LANGS = new Set(['html', ''])

function CodeBlock({ lang, code }) {
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef(null)
  const showPreview = PREVIEW_LANGS.has(lang)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code)
    } catch {
      try {
        const el = document.createElement('textarea')
        el.value = code
        el.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0'
        document.body.appendChild(el)
        el.focus()
        el.select()
        document.execCommand('copy')
        document.body.removeChild(el)
      } catch { /* truly blocked — feedback still shows */ }
    }
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    setCopied(true)
    copyTimerRef.current = setTimeout(() => setCopied(false), 2000)
  }

  function handlePreview() {
    const html = [
      '<!DOCTYPE html><html><head>',
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width,initial-scale=1">',
      '<style>body{margin:0;font-family:"Hanken Grotesk Variable","Hanken Grotesk",sans-serif}</style>',
      `</head><body>${code}</body></html>`,
    ].join('')
    const blob = new Blob([html], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    window.open(url, '_blank')
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  return (
    <div className="mb-4 overflow-hidden rounded-md border border-line bg-subtle">
      {/* Toolbar */}
      <div className="flex items-center justify-between border-b border-line bg-page px-4 py-2">
        <span className="font-data text-caption font-normal text-ink-soft">{lang || 'code'}</span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleCopy}
            data-pz-id="content.markdown.copy-code"
            className="flex items-center gap-1 text-caption font-normal text-ink-soft hover:text-primary"
          >
            {copied ? <Check size={12} strokeWidth={1.5} /> : <Copy size={12} strokeWidth={1.5} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          {showPreview && (
            <button
              type="button"
              onClick={handlePreview}
              data-pz-id="content.markdown.preview-code"
              className="flex items-center gap-1 text-caption font-normal text-ink-soft hover:text-primary"
            >
              <ExternalLink size={12} strokeWidth={1.5} />
              Preview
            </button>
          )}
        </div>
      </div>
      {/* Code body — syntax highlighted */}
      <Highlight
        theme={lightTheme}
        code={code}
        language={lang || 'text'}
      >
        {({ tokens, getLineProps, getTokenProps }) => (
          <pre
            className="m-0 max-h-[640px] overflow-y-auto whitespace-pre-wrap break-words px-4 py-3 font-data text-body font-normal"
            style={{ background: 'transparent' }}
          >
            {tokens.map((line, i) => (
              <div key={i} {...getLineProps({ line })}>
                {line.map((token, key) => (
                  <span key={key} {...getTokenProps({ token })} />
                ))}
              </div>
            ))}
          </pre>
        )}
      </Highlight>
    </div>
  )
}

// ─── ChatMessage (default export) ────────────────────────────────────────────

/**
 * A generated document laid out like a presentation (user, 2026-12-06): the
 * first heading is the title, the shallowest heading level after it the
 * section headers (teal, large, each set apart by a rule), anything deeper a
 * subheader (medium), and the body 16 px at 80%. Lone "---" lines are dropped:
 * the section rules already part the text.
 */
function DocumentView({ blocks }) {
  const heads = blocks.filter((b) => b.type === 'heading')
  const titleAt = blocks.findIndex((b) => b.type === 'heading')
  const rest = heads.slice(1).filter((b) => !b.fromList)
  const top = rest.length ? Math.min(...rest.map((b) => b.level)) : 99
  let sections = 0
  const body = 'max-w-[90ch] text-body text-ink/80'
  return (
    <div className="flex flex-col gap-3 font-normal">
      {blocks.map((block, idx) => {
        if (block.type === 'paragraph' && /^[-*_]{3,}$/.test(block.text.trim())) return null
        switch (block.type) {
          case 'code':
            return <CodeBlock key={idx} lang={block.lang} code={block.code} />
          case 'heading': {
            if (idx === titleAt) return <h2 key={idx} className="mb-2 text-h1 text-heading">{renderInlineText(block.text)}</h2>
            if (!block.fromList && block.level <= top) {
              const first = sections++ === 0
              return <h3 key={idx} className={`text-h2 text-title ${first ? 'mt-2' : 'mt-6 border-t border-line pt-8'}`}>{renderInlineText(block.text)}</h3>
            }
            return <h4 key={idx} className="mt-3 text-lead text-heading">{renderInlineText(block.text)}</h4>
          }
          case 'list': {
            const Tag = block.ordered ? 'ol' : 'ul'
            return (
              <Tag key={idx} className={`${body} ${block.ordered ? 'list-decimal' : 'list-disc'} space-y-2 pl-5 marker:text-ink-soft`}>
                {block.items.map((item, i) => <li key={i}>{renderInlineText(item)}</li>)}
              </Tag>
            )
          }
          case 'table':
            return (
              <div key={idx} className="my-2 overflow-x-auto rounded-md border border-line">
                <table className="w-full text-body text-ink/80">
                  <thead className="bg-subtle">
                    <tr>{block.headers.map((h, hi) => <th key={hi} className="px-3 py-2 text-left font-semibold text-heading">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, ri) => (
                      <tr key={ri} className="border-t border-line">
                        {row.map((cell, ci) => <td key={ci} className="px-3 py-2 font-normal">{renderInlineText(cell)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          default:
            return <p key={idx} className={body}>{renderInlineText(block.text)}</p>
        }
      })}
    </div>
  )
}

const ChatMessage = memo(function ChatMessage({ content, document = false }) {
  const blocks = useMemo(() => parseBlocks(content), [content])
  if (document) return <DocumentView blocks={blocks} />

  return (
    <div className="text-body font-normal text-ink">
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'code':
            return <CodeBlock key={idx} lang={block.lang} code={block.code} />

          case 'heading':
            return block.level === 1
              ? <h2 key={idx} className="mb-2 mt-5 text-h2 font-semibold text-heading first:mt-0">{renderInlineText(block.text)}</h2>
              : <h3 key={idx} className="mb-2 mt-5 text-h3 font-semibold text-heading first:mt-0">{renderInlineText(block.text)}</h3>

          case 'list':
            return block.ordered
              ? (
                <ol key={idx} className="mb-4 max-w-[80ch] list-decimal space-y-3 pl-5 text-body text-ink">
                  {block.items.map((item, i) => <li key={i}>{renderInlineText(item)}</li>)}
                </ol>
              )
              : (
                <ul key={idx} className="mb-4 max-w-[80ch] list-disc space-y-3 pl-5 text-body text-ink">
                  {block.items.map((item, i) => <li key={i}>{renderInlineText(item)}</li>)}
                </ul>
              )

          case 'table':
            return (
              <div key={idx} className="my-3 overflow-x-auto rounded-md border border-line">
                <table className="w-full text-body text-ink">
                  <thead className="bg-subtle">
                    <tr>
                      {block.headers.map((h, hi) => (
                        <th key={hi} className="px-3 py-2 text-left font-semibold text-ink">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, ri) => (
                      <tr key={ri} className="border-t border-line">
                        {row.map((cell, ci) => (
                          <td key={ci} className="px-3 py-2 font-normal text-ink">{renderInlineText(cell)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )

          default: // paragraph
            return <p key={idx} className="mb-4 max-w-[80ch] text-body text-ink last:mb-0">{renderInlineText(block.text)}</p>
        }
      })}
    </div>
  )
}, (prev, next) => prev.content === next.content && prev.document === next.document)

export default ChatMessage
