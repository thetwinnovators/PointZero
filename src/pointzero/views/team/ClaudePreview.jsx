// src/pointzero/views/team/ClaudePreview.jsx: What Claude will read (user,
// 2026-12-20, approved mockup docs/pointzero/mockups/claude-client-protection.html,
// part 3). The masked copy of a client project, section by section, as the
// simulated Claude connector would receive it, with the masked words shaded
// so a person can check them before connecting.

import { useMemo, useState } from 'react'
import { X, EyeOff } from 'lucide-react'
import { Dialog } from '../../design/components/Dialog.jsx'
import Button from '../../design/components/Button.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { claudeView, maskerFor, previewSections, QUOTE_FROM_UNKNOWN } from '../../core/claudeView.js'
import { aliasOf } from '../../core/clientDiscovery.js'
import { loadTeamActivity } from '../../core/teamActivity.js'

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

/** The chips: What was masked, zeros left out. */
function chipsOf(counts) {
  return [
    counts.client > 0 && plural(counts.client, 'client name', 'client names'),
    counts.people > 0 && plural(counts.people, 'person', 'people'),
    counts.emails > 0 && plural(counts.emails, 'email', 'emails'),
    counts.phones > 0 && plural(counts.phones, 'phone number', 'phone numbers'),
    counts.links > 0 && plural(counts.links, 'link', 'links'),
    counts.files > 0 && `${plural(counts.files, 'file', 'files')} left out`,
  ].filter(Boolean)
}

/**
 * Shading for lines that are already masked. Each line goes through the
 * masker's `segments`, which marks anything it would still mask. The labels the
 * first pass put in (the alias, "the <role>", "Person N", "File N", "a client
 * file", "a quote from File N", "[email]", "[phone]", "[link]") are then found by one
 * pattern made from the masker's own label list, longest first, with a capital
 * allowed at a sentence start. Returns `line => [{ text, kind }]`, where kind
 * is null, 'name' (people and the client) or 'file'.
 */
function shaderFor(item, files, members) {
  const m = maskerFor(item, { files, members })
  const labels = new Map()
  const kinds = new Map()
  const add = (label, kind) => { if (label) { labels.set(label, kind); kinds.set(label.toLowerCase(), kind) } }
  add(aliasOf(item), 'name')
  for (const p of m.people) add(p.label, 'name')
  add('[email]', 'name')
  add('[phone]', 'name')
  add('[link]', 'name')
  for (const f of [...m.files.map((x) => x.label), QUOTE_FROM_UNKNOWN]) {
    add(f, 'file')
    add(`a quote from ${f}`, 'file')
  }
  // As written, or with its first letter in either case.
  const forms = [...labels.keys()].sort((a, b) => b.length - a.length).map((k) => {
    const first = k.charAt(0)
    const head = first.toLowerCase() !== first.toUpperCase() ? `[${escapeRe(first.toLowerCase())}${escapeRe(first.toUpperCase())}]` : escapeRe(first)
    return head + escapeRe(k.slice(1))
  })
  const re = forms.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${forms.join('|')})(?![\\p{L}\\p{N}])`, 'gu') : null
  const kindOf = (text) => kinds.get(text.toLowerCase()) ?? (/file/i.test(text) ? 'file' : 'name')

  return (line) => m.segments(line).flatMap((seg) => {
    if (seg.masked) return [{ text: seg.text, kind: kindOf(seg.text) }]
    if (!re) return [{ text: seg.text, kind: null }]
    const out = []
    let last = 0
    for (const hit of seg.text.matchAll(re)) {
      if (hit.index > last) out.push({ text: seg.text.slice(last, hit.index), kind: null })
      out.push({ text: hit[0], kind: kindOf(hit[0]) })
      last = hit.index + hit[0].length
    }
    if (last < seg.text.length) out.push({ text: seg.text.slice(last), kind: null })
    return out
  })
}

const SHADE = { name: 'bg-primary-soft text-heading', file: 'bg-subtle text-ink-soft' }

function Line({ parts }) {
  return (
    <p className="text-body text-ink">
      {parts.map((p, i) => (p.kind
        ? <mark key={i} className={`whitespace-nowrap rounded-xs px-1 ${SHADE[p.kind]}`}>{p.text}</mark>
        : <span key={i}>{p.text}</span>))}
    </p>
  )
}

/**
 * The files Claude is told about, as in the mockup: Each label shaded, with
 * its type, never its name. `heading` is off where the section title already
 * says Files.
 */
function FilesBlock({ files, heading = true }) {
  return (
    <div data-claude-files="" className="flex flex-col gap-1">
      {heading && <h4 className="text-body font-semibold text-heading">Files</h4>}
      <p className="text-body text-ink">
        {files.map((f, i) => (
          <span key={f.label}>
            {i > 0 && ', '}
            <mark className={`whitespace-nowrap rounded-xs px-1 ${SHADE.file}`}>{f.label}</mark> {f.type}
          </span>
        ))}
        . Names and contents are left out.
      </p>
    </div>
  )
}

/**
 * Built when the dialog opens (the dialog body mounts on open), and again when
 * the project's file list changes while it is open: The list may still be
 * loading at first, or a file may be uploaded or deleted meanwhile.
 */
function PreviewDialog({ item, members, files, onClose, onConnect }) {
  const filesKey = (Array.isArray(files) ? files : []).map((f) => `${f?.id ?? ''}\u0000${f?.name ?? ''}`).join('\u0001')
  const built = useMemo(() => {
    const view = claudeView(item, { files, members, activities: loadTeamActivity(item?.id) })
    const shade = shaderFor(item, files, members)
    const left = Array.isArray(view.files) ? view.files : []
    const sections = previewSections(view).map((s) => ({ ...s, lines: s.lines.map(shade), count: s.lines.length }))
    // The files sit under Define (mockup part 3); with no Define, they get their own entry.
    if (left.length && !sections.some((s) => s.key === 'define')) sections.unshift({ key: 'files', label: 'Files', lines: [], count: left.length })
    return {
      // The title from the masked copy, so the subtitle holds nothing Claude would not read.
      title: String(view.project?.title ?? '').trim(),
      chips: chipsOf(view.counts),
      files: left,
      sections,
    }
    // Only a change to the file list rebuilds it; the project and people are read as they are then.
  }, [filesKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const [chosen, setChosen] = useState(built.sections[0]?.key ?? null)
  const section = built.sections.find((s) => s.key === chosen) ?? built.sections[0]
  const title = built.title || 'this project'

  return (
    <Dialog open onClose={onClose} pzId="team.claude.preview" width="max-w-[1000px]" title="What Claude will read"
      description={`A masked copy of ${title}, built just now. The project itself does not change.`}
      close={<Button pzId="team.claude.preview.close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={onClose} />}
      toolbar={built.chips.length > 0 && (
        <ul aria-label="What is masked" className="flex flex-wrap gap-2">
          {built.chips.map((c) => (
            <li key={c} className="flex"><Chip tone="primary" icon={EyeOff} className="h-6! px-2.5! text-chip! font-semibold">{c}</Chip></li>
          ))}
        </ul>
      )}
      footer={<>
        <p className="mr-auto max-w-[60ch] text-caption font-normal text-ink-soft">Names PointZero was never told about can still appear in typed text. Check before you connect.</p>
        <Button pzId="team.claude.preview.cancel" variant="secondary" size="inner" onClick={onClose}>Cancel</Button>
        <Button pzId="team.claude.preview.connect" variant="primary" size="inner" disabled={!onConnect} onClick={() => { onConnect?.(); onClose() }}>Connect Claude</Button>
      </>}>
      {section ? (
        <div className="grid min-h-[380px] gap-4 md:grid-cols-[220px_1fr] md:gap-0">
          <ul aria-label="Sections" className="flex flex-col border-line md:border-r md:pr-3">
            {built.sections.map((s) => {
              const on = s.key === section.key
              return (
                <li key={s.key} className="flex">
                  <button type="button" data-pz-id="team.claude.preview.section" data-pz-entity-id={s.key} aria-pressed={on} onClick={() => setChosen(s.key)}
                    className={`flex w-full flex-col items-start px-3 py-2 text-left text-body transition-colors duration-150 ease-out-soft focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus ${on ? 'bg-primary-tint font-semibold text-primary' : 'text-ink hover:bg-tray'}`}>
                    {s.label}
                    <span className="text-caption font-normal text-ink-soft">{plural(s.count, 'item', 'items')}</span>
                  </button>
                </li>
              )
            })}
          </ul>
          <section aria-labelledby="claude-preview-section" className="flex min-w-0 flex-col gap-4 md:pl-6 md:pt-1">
            <h3 id="claude-preview-section" className="text-label text-heading">{section.label}</h3>
            {section.lines.map((parts, i) => <Line key={i} parts={parts} />)}
            {section.key === 'define' && built.files.length > 0 && <FilesBlock files={built.files} />}
            {section.key === 'files' && <FilesBlock files={built.files} heading={false} />}
          </section>
        </div>
      ) : (
        <p className="text-body text-ink">This project has no text for Claude to read yet. Claude would see only its masked name.</p>
      )}
    </Dialog>
  )
}

/** `<ClaudePreview open item members files onClose onConnect />`. Connect Claude is off without `onConnect`. */
export default function ClaudePreview({ open, item, members = [], files = [], onClose, onConnect = null }) {
  if (!open) return null
  return <PreviewDialog item={item} members={members} files={files} onClose={onClose} onConnect={onConnect} />
}
