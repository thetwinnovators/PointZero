// src/pointzero/ui/chat/ReplyBody.jsx — an Agent .0 reply as the person reads
// it (chat formatting, phase 4). The text goes through replyMarkdown.js and
// comes out as React elements only: no HTML string is ever set, so markup in a
// reply shows as text. While a reply streams, finished blocks keep their
// rendering (memo on each block's own source) and only the last one updates.
//
// Type and spacing follow the approved style guide: headings relative to the
// reply (h3, h4, h5; never h1 or h2), prose capped at 56ch, tables in a
// labelled scroll region with tabular figures, code in Hanken Grotesk with
// tabular figures (user, 2026-12-09: option C), no syntax colours.

import { memo, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink } from 'lucide-react'
import CopyButton from '../CopyButton.jsx'
import { normalizeReply, parseReply, parseInline, headingTags, inlinePlain } from './replyMarkdown.js'

const PROSE = 'max-w-[56ch] text-body font-normal text-ink'
const HEADING = {
  3: 'mt-2 font-heading text-lead font-semibold text-heading first:mt-0',
  4: 'mt-1 font-heading text-body font-semibold text-heading first:mt-0',
  5: 'mt-1 font-heading text-caption font-semibold text-heading first:mt-0',
}
const LINK = 'font-semibold text-primary underline underline-offset-2 hover:text-primary-hover'

function Inline({ tokens, ctx }) {
  return tokens.map((k, i) => {
    switch (k.t) {
      case 'text': return k.v
      case 'br': return <br key={i} />
      case 'code': return <code key={i} className="rounded-xs border border-line bg-subtle px-1 font-data text-caption font-normal text-ink tabular-nums [overflow-wrap:anywhere]">{k.v}</code>
      case 'strong': return <strong key={i} className="font-semibold text-heading"><Inline tokens={k.c} ctx={ctx} /></strong>
      // Only upright faces are loaded, so emphasis is a weight, not a slant.
      case 'em': return <em key={i} className="font-medium not-italic"><Inline tokens={k.c} ctx={ctx} /></em>
      case 'span': return <span key={i}><Inline tokens={k.c} ctx={ctx} /></span>
      case 'image': return `[${k.alt}]`
      case 'cite': {
        const c = ctx.cites.get(k.tag)
        if (!c) return `[${k.tag}]`
        const name = `Source ${k.tag}: ${c.name}, passage ${c.n + 1}`
        return (
          <button key={i} type="button" data-pz-id="copilot.reply.cite" data-pz-entity-id={c.attachmentId}
            aria-label={name} title={name} onClick={() => ctx.onCitation?.(c)}
            className="mx-0.5 inline-flex h-5 items-center rounded-xs border border-line bg-page px-1.5 align-baseline text-caption font-medium text-primary hover:bg-subtle">
            {k.tag}
          </button>
        )
      }
      case 'link': {
        const label = <Inline tokens={k.c} ctx={ctx} />
        if (k.kind === 'app') return <Link key={i} to={k.href} data-pz-id="copilot.reply.link" className={LINK}>{label}</Link>
        if (k.kind === 'mailto') return <a key={i} href={k.href} data-pz-id="copilot.reply.link" className={`${LINK} [overflow-wrap:anywhere]`}>{label}</a>
        return (
          <a key={i} href={k.href} target="_blank" rel="noopener noreferrer" data-pz-id="copilot.reply.link" className={`${LINK} [overflow-wrap:anywhere]`}>
            {label}<ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" className="ml-0.5 inline-block align-[-2px]" />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )
      }
      default: return null
    }
  })
}

const InlineText = ({ text, ctx }) => <Inline tokens={parseInline(text)} ctx={ctx} />

function ListBlock({ ordered, start, items, level, ctx }) {
  const Tag = ordered ? 'ol' : 'ul'
  const style = level === 2 ? { listStyleType: ordered ? 'lower-alpha' : 'circle' } : { listStyleType: ordered ? 'decimal' : 'disc' }
  return (
    <Tag start={ordered && start !== 1 ? start : undefined} style={style}
      className={`${PROSE} flex flex-col gap-1 pl-5 marker:text-ink-soft ${level === 2 ? 'mt-1' : ''}`}>
      {items.map((it, i) => (
        <li key={i} className="pl-0.5">
          {it.lead && <><span className="font-semibold text-heading">{it.lead}:</span>{' '}</>}
          <InlineText text={it.text} ctx={ctx} />
          {(it.sub ?? []).map((sub, j) => <ListBlock key={j} {...sub} level={2} ctx={ctx} />)}
        </li>
      ))}
    </Tag>
  )
}

function TableBlock({ headers, align, numeric, rows, ctx }) {
  const label = `Table: ${headers.map((h) => inlinePlain(parseInline(h))).join(', ')}`
  const side = (c) => (align[c] === 'center' ? 'text-center' : align[c] === 'right' || numeric[c] ? 'text-right' : 'text-left')
  return (
    <div role="region" aria-label={label} tabIndex={0} className="max-w-full overflow-x-auto rounded-xs border border-line">
      <table className="w-full border-collapse text-caption font-normal text-ink tabular-nums">
        <thead className="bg-subtle">
          <tr>{headers.map((h, c) => <th key={c} scope="col" className={`px-3 py-2 align-top font-semibold text-heading ${side(c)}`}><InlineText text={h} ctx={ctx} /></th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line">
              {r.map((cell, c) => (c === 0
                ? <th key={c} scope="row" className={`px-3 py-2 align-top font-semibold text-heading ${side(c)}`}><InlineText text={cell} ctx={ctx} /></th>
                : <td key={c} className={`px-3 py-2 align-top ${side(c)}`}><InlineText text={cell} ctx={ctx} /></td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function CodeBlock({ lang, code, closed, open }) {
  const lines = code ? code.split('\n').length : 0
  const name = `Code${lang ? `, ${lang}` : ''}`
  return (
    <div className="max-w-full overflow-hidden rounded-xs border border-line bg-subtle">
      <div className="flex min-h-8 items-center justify-between gap-2 border-b border-line bg-page pl-3">
        <span className="text-caption font-normal text-ink-soft">{lang || 'Code'}</span>
        {(closed || !open) && <CopyButton pzId="copilot.reply.copy-code" text={code} label={`Copy code${lang ? `, ${lang}` : ''}, ${lines} ${lines === 1 ? 'line' : 'lines'}`} />}
      </div>
      <pre tabIndex={0} aria-label={name} className="overflow-x-auto px-3 py-2 font-data text-caption font-normal text-ink tabular-nums [tab-size:2]"><code>{code}</code></pre>
    </div>
  )
}

function BlockView({ block: b, tag, open, ctx }) {
  switch (b.type) {
    case 'heading': {
      const H = `h${tag}`
      return <H className={HEADING[tag]}><InlineText text={b.text} ctx={ctx} /></H>
    }
    case 'paragraph': return <p className={`${PROSE} [overflow-wrap:anywhere]`}><InlineText text={b.text} ctx={ctx} /></p>
    case 'pairs': return (
      <dl className={`${PROSE} grid grid-cols-[auto_1fr] gap-x-4 gap-y-1`}>
        {b.items.map((p, i) => [
          <dt key={`t${i}`} className="pt-0.5 text-caption font-semibold text-heading"><InlineText text={p.term} ctx={ctx} /></dt>,
          <dd key={`d${i}`} className="[overflow-wrap:anywhere]"><InlineText text={p.value} ctx={ctx} /></dd>,
        ])}
      </dl>
    )
    case 'list': return <ListBlock {...b} level={1} ctx={ctx} />
    case 'table': return <TableBlock {...b} ctx={ctx} />
    case 'code': return <CodeBlock {...b} open={open} />
    // A plain 1 px rule: no thick or coloured left border on a box (user rule, 2026-12-02).
    case 'quote': return (
      <blockquote className={`${PROSE} flex flex-col gap-2 border-l border-line-field pl-3 [overflow-wrap:anywhere]`}>
        {b.paras.map((p, i) => <p key={i}><InlineText text={p} ctx={ctx} /></p>)}
      </blockquote>
    )
    case 'rule': return <hr className="border-line" />
    default: return null
  }
}

// A block re-renders only when its own source, its heading tag, whether it is
// the one still arriving, or the known sources change.
const Block = memo(BlockView, (a, b) => a.block.src === b.block.src && a.block.type === b.block.type && a.tag === b.tag && a.open === b.open && a.ctx === b.ctx)

/**
 * citations: [{ tag, name, n, attachmentId }] as the engine passed them; only
 * those tags become chips (an unknown [F9] stays as typed).
 */
export default function ReplyBody({ text, streaming = false, citations, onCitation, className = '' }) {
  const blocks = useMemo(() => parseReply(normalizeReply(text, { streaming })), [text, streaming])
  const tags = useMemo(() => headingTags(blocks), [blocks])
  // Pass a stable onCitation (useCallback), or every block re-renders with the page.
  const ctx = useMemo(() => ({ cites: new Map((citations ?? []).map((c) => [c.tag, c])), onCitation }), [citations, onCitation])
  if (!blocks.length) return null
  return (
    <div className={`flex min-w-0 flex-col gap-3 ${className}`} data-pz-reply="">
      {blocks.map((b, i) => <Block key={i} block={b} tag={b.type === 'heading' ? tags[b.level] : 0} open={streaming && i === blocks.length - 1} ctx={ctx} />)}
    </div>
  )
}
