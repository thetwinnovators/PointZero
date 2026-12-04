// src/pointzero/views/ideas/IdeaCard.jsx — one sprint as a card.
//
// Score always sits beside its coverage (FR-8): pillar coverage ("5/5
// pillars", flagged when incomplete) and evidence coverage. The whole card
// opens the sprint (user, 2026-12-02): the title's link is stretched over the
// card, and the buttons sit above it, so no control is nested in another.
// Order: title and time; status and verdict; what it is; the three numbers;
// then Open and the actions.

import { GraduationCap, Building2 } from 'lucide-react'
import { isPractice } from '../../core/practice.js'
import { Link } from 'react-router-dom'
import { Trash2, RotateCcw, Loader2, AlertTriangle, ArrowRight } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Card, Meter, Term } from '../../design/components/Misc.jsx'
import { StatusChip, VerdictBadge, Chip } from '../../design/components/Badge.jsx'
import { provisional } from '../../core/assumptions.js'
import { timeAgo } from '../../core/shared.js'
import { useCover, changeCover, fillCover, setOwnCover } from '../../core/coverStore.js'
import { shrinkImage } from '../../core/coverOwn.js'
import CardBanner from '../../design/components/CardBanner.jsx'
import { useRef } from 'react'
import { showToast } from '../../ui/toastStore.js'
import { ImagePlus, ImageUp, Upload, Shapes, X } from 'lucide-react'

export function ScoreBlock({ row, compact = false }) {
  if (row.score == null) {
    return <span className="text-caption font-normal text-ink-soft">Not scored yet</span>
  }
  const pc = row.coverage?.pillars
  const ev = row.coverage?.evidence
  const incomplete = pc && pc.scored < pc.total
  return (
    <div className={`flex ${compact ? 'items-center gap-4' : 'flex-col gap-2'}`}>
      <div className="flex items-baseline gap-1" data-numeric>
        <span className={`font-heading ${compact ? 'text-h3' : 'text-h1'} text-heading`} data-pz-role="score">{row.score}</span>
        <span className="text-caption font-normal text-ink-soft">/ 100</span>
      </div>
      {pc && (
        <div className="flex flex-col gap-1">
          <Term concept="concept.pillar-coverage">
            <span className="inline-flex items-center gap-1 text-caption font-normal text-ink-soft tabular-nums">
              {incomplete && <AlertTriangle size={12} strokeWidth={1.5} className="text-drop-accent" aria-hidden="true" />}
              {pc.scored}/{pc.total} pillars{incomplete ? ', not comparable' : ''}
            </span>
          </Term>
          {ev && (
            <Term concept="concept.evidence-coverage">
              <Meter value={ev.fraction} label="Evidence coverage" valueText={`${ev.backed} of ${ev.total} backed`} />
            </Term>
          )}
        </div>
      )}
    </div>
  )
}

/** One of the card's three numbers: a label, then the value. */
function Metric({ label, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-caption font-normal text-ink-soft">{label}</span>
      {children}
    </div>
  )
}

function OwnCover({ id, title, own }) {
  const input = useRef(null)
  const keep = (entry) => { if (!setOwnCover(id, entry)) showToast({ severity: 'error', title: 'The cover was not saved', body: 'This browser would not store it (storage is full or blocked).' }) }
  const upload = async (file) => {
    try { keep({ kind: 'upload', src: await shrinkImage(file) }) }
    catch (e) { showToast({ severity: 'error', title: 'That image could not be used', body: e.message }) }
  }
  return (
    <span className="absolute right-1.5 top-1.5 z-10 flex gap-1.5">
      <input ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" data-pz-id="ideas.card.upload-input"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f) }} />
      {own?.kind === 'pattern' && <Button pzId="ideas.card.make-cover" variant="secondary" size="icon" icon={Shapes} aria-label={`Draw another pattern for ${title}`} title="Draw another pattern"
        onClick={() => keep({ kind: 'pattern', salt: (own.salt ?? 0) + 1 })} />}
      {!own && <Button pzId="ideas.card.make-cover" variant="secondary" size="icon" icon={Shapes} aria-label={`Make a cover for ${title}`} title="Make a cover from the title (a pattern drawn on this computer)"
        onClick={() => keep({ kind: 'pattern', salt: 0 })} />}
      {!own && <Button pzId="ideas.card.upload-photo" variant="secondary" size="icon" icon={Upload} aria-label={`Upload an image for ${title}`} title="Upload an image (kept in this browser)"
        onClick={() => input.current?.click()} />}
      {own && <Button pzId="ideas.card.remove-cover" variant="secondary" size="icon" icon={X} aria-label={`Remove the cover from ${title}`} title="Remove this cover"
        onClick={() => keep(null)} />}
    </span>
  )
}

export default function IdeaCard({ row, onDelete, onRetry, retryBusy }) {
  const { item } = row
  const pc = row.coverage?.pillars
  const ev = row.coverage?.evidence
  const incomplete = pc && pc.scored < pc.total
  const photo = useCover(item)
  // No image on two cards (user, 2026-12-02): the bundled photo is the one
  // shared out to this card, or none (a plain cover) when every one fitting
  // it is already on another card.
  const src = photo.cover?.url ?? photo.own?.src ?? photo.bundled?.src ?? null
  return (
    <Card as="article" interactive className="group/card relative flex flex-col gap-3 p-4 has-[a[data-pz-id='ideas.card.open']:focus-visible]:outline-2 has-[a[data-pz-id='ideas.card.open']:focus-visible]:outline-offset-2 has-[a[data-pz-id='ideas.card.open']:focus-visible]:outline-focus" data-pz-entity="sprint" data-pz-entity-id={row.id}>
      {/* The cover: an Unsplash photo found for the topic (core/coverStore.js),
          credited as Unsplash asks; or, without one, a bundled photo matched on
          this machine (core/covers.js). Decorative either way. */}
      <div className="relative -mx-4 -mt-4 mb-1 h-32 w-[calc(100%+2rem)] max-w-none overflow-hidden rounded-t-md bg-subtle">
        {src
          ? <img src={src} alt="" aria-hidden="true" loading="lazy" decoding="async"
              data-pz-cover={photo.cover ? `unsplash:${photo.cover.id}` : photo.own ? `own:${photo.own.kind}` : photo.bundled.key}
              className={`h-full w-full object-cover transition-opacity duration-200 ${photo.busy ? 'opacity-60' : ''}`} />
          : <CardBanner seed={row.id} />}
        {/* No image shown (user, 2026-12-02): a small button to put one in. */}
        {/* Nothing fits and no Unsplash key (user, 2026-12-03): upload your own, or
            draw a pattern from the title. Yours can be redrawn or taken off. */}
        {((!src && !photo.canAdd && !photo.busy) || photo.own) && <OwnCover id={row.id} title={row.title} own={photo.own} />}
        {!src && photo.canAdd && (
          <span className="absolute right-1.5 top-1.5 z-10">
            <Button pzId="ideas.card.add-photo" variant="secondary" size="icon" icon={ImagePlus} loading={photo.busy} disabled={photo.busy}
              onClick={async () => { if (!await fillCover(item)) showToast({ severity: 'info', title: 'No photo fits this title', body: 'Nothing found that matches it and is not already on another card.', durationMs: 6000 }) }}
              aria-label={`Add a photo for ${row.title}`}
              title={photo.configured ? 'Find a photo on Unsplash that fits this title' : 'Add a built-in photo that fits this title'} />
          </span>
        )}
        {photo.cover && (
          <p className="absolute bottom-1.5 left-1.5 z-10 max-w-[75%] truncate rounded-sm bg-page/85 px-1.5 py-0.5 text-caption font-normal text-ink-soft">
            Photo: <a href={photo.cover.authorUrl} target="_blank" rel="noopener noreferrer" data-pz-id="ideas.card.photo-credit" className="underline underline-offset-2 hover:text-primary">{photo.cover.author}</a>
            {' on '}<a href={photo.cover.photoUrl} target="_blank" rel="noopener noreferrer" data-pz-id="ideas.card.photo-credit" data-pz-entity-id="unsplash" className="underline underline-offset-2 hover:text-primary">Unsplash</a>
          </p>
        )}
        {photo.configured && src && !photo.own && (
          <span className="absolute right-1.5 top-1.5 z-10">
            <Button pzId="ideas.card.change-photo" variant="secondary" size="icon" icon={ImageUp} loading={photo.busy} disabled={photo.busy}
              onClick={() => changeCover(item)} aria-label={`Change the photo for ${row.title}`}
              title={photo.cover ? `Searched Unsplash for "${photo.cover.query}". Pick another photo.` : 'Find a photo on Unsplash'} />
          </span>
        )}
      </div>
      <div className="flex items-start gap-3">
        <h3 className="min-w-0 flex-1 text-h3">
          {/* The whole card is this link: its ::after covers the card. */}
          <Link to={`/sprints/${row.id}`} data-pz-id="ideas.card.open" data-pz-entity-id={row.id}
            className="line-clamp-2 text-ink outline-none after:absolute after:inset-0 after:content-[''] group-hover/card:text-primary">
            {row.title}
          </Link>
        </h3>
        <span className="flex-shrink-0 pt-1 font-data text-caption font-normal text-ink-soft">{row.updatedAt ? timeAgo(row.updatedAt) : ''}</span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <StatusChip status={row.status} />
        {row.verdict && <VerdictBadge verdict={row.verdict.verdict} title={row.verdict.rationale} provisional={provisional(item)?.reason} />}
        {row.client && <Chip icon={Building2} tone="primary">Understand a client</Chip>}
        {isPractice(item) && <Chip icon={GraduationCap}>Practice</Chip>}
        {row.disposition && <Chip>Decision: {row.disposition.charAt(0).toUpperCase() + row.disposition.slice(1)}</Chip>}
      </div>

      {row.summary && <p className="line-clamp-2 text-body text-ink/80">{row.summary}</p>}

      {row.status === 'running' && item.runLogs?.length > 0 && (
        <p className="flex items-center gap-1.5 text-caption font-normal text-ink-soft" aria-live="polite">
          <Loader2 size={12} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
          {item.runLogs[item.runLogs.length - 1]}
        </p>
      )}
      {row.status === 'failed' && item.error && (
        <p className="flex items-start gap-1.5 text-caption font-normal text-ink-soft">
          <AlertTriangle size={12} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-drop-accent" aria-hidden="true" />
          <span className="line-clamp-2">{item.error}</span>
        </p>
      )}

      {/* The three numbers, in a row. The help buttons sit above the card's link. */}
      {row.client ? (
        <div className="mt-auto flex flex-col gap-1.5 border-t border-line pt-3">
          <span className="flex items-baseline justify-between text-caption font-normal text-ink-soft">What you know<span className="font-data text-body text-ink">{row.known}%</span></span>
          <span role="meter" aria-label="How much of the intake is known" aria-valuemin={0} aria-valuemax={100} aria-valuenow={row.known} aria-valuetext={`${row.known}% known`} className="block h-1 w-full overflow-hidden rounded-xs bg-line">
            <span className="block h-full bg-primary" style={{ width: `${row.known}%` }} />
          </span>
          <span className="text-caption font-normal text-ink-soft">
            {row.readiness.total} {row.readiness.total === 1 ? 'hypothesis' : 'hypotheses'}, {row.readiness.high} high priority{row.readiness.pending ? `, ${row.readiness.pending} to review` : ''}
          </span>
        </div>
      ) : (
      <div className="mt-auto grid grid-cols-3 gap-4 border-t border-line pt-3">
        <Metric label="Score">
          {row.score == null
            ? <span className="text-body text-ink">Not scored yet</span>
            : <span className="flex items-baseline gap-0.5" data-numeric><span className="text-h2 text-heading">{row.score}</span><span className="text-caption font-normal text-ink-soft">/100</span></span>}
        </Metric>
        <Metric label={<span className="relative z-10"><Term concept="concept.pillar-coverage">Pillars</Term></span>}>
          {pc ? (
            <span className="flex flex-col" aria-label={`${pc.scored} of ${pc.total} pillars scored${incomplete ? ', not comparable with other projects' : ''}`}>
              <span className="inline-flex items-center gap-1 font-data text-body text-ink">
                {incomplete && <AlertTriangle size={12} strokeWidth={1.5} className="text-drop-accent" aria-hidden="true" />}
                {pc.scored}/{pc.total}
              </span>
              {incomplete && <span className="text-caption font-normal text-ink-soft">not comparable</span>}
            </span>
          ) : <span className="text-body text-ink">—</span>}
        </Metric>
        <Metric label={<span className="relative z-10"><Term concept="concept.evidence-coverage">Evidence</Term></span>}>
          {ev ? (
            <span className="flex flex-col gap-1.5">
              <span className="font-data text-body text-ink">{ev.backed}/{ev.total}</span>
              <span role="meter" aria-label="Evidence coverage" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((ev.fraction ?? 0) * 100)} aria-valuetext={`${ev.backed} of ${ev.total} pillars backed`}
                className="block h-1 w-full overflow-hidden rounded-xs bg-line">
                <span className="block h-full bg-primary" style={{ width: `${Math.round((ev.fraction ?? 0) * 100)}%` }} />
              </span>
            </span>
          ) : <span className="text-body text-ink">—</span>}
        </Metric>
      </div>
      )}

      <div className="flex items-center gap-1">
        <span className="inline-flex items-center gap-1 text-caption text-primary" aria-hidden="true">
          Open project<ArrowRight size={14} strokeWidth={1.5} className="transition-transform duration-200 ease-out-soft group-hover/card:translate-x-0.5" />
        </span>
        <div className="relative z-10 ml-auto flex items-center gap-1">
          {row.status === 'failed' && (
            <Button pzId="ideas.card.retry" data-pz-entity-id={row.id} variant="tertiary" size="sm" icon={RotateCcw} onClick={() => onRetry(item)} disabled={retryBusy}>
              Retry
            </Button>
          )}
          <Button pzId="ideas.card.delete" data-pz-entity-id={row.id} variant="tertiary" size="icon" icon={Trash2} onClick={() => onDelete(row)} aria-label={`Delete ${row.title}`} title="Delete" />
        </div>
      </div>
    </Card>
  )
}
