// src/pointzero/views/project/ProjectCover.jsx — the project's card image as a
// banner on the overview (user, 2026-12-09: "add the card image banner here and
// make it so that the user can remove or edit it"). The same cover the project
// card shows (core/coverStore.js): change it, upload your own, draw a pattern,
// or remove it, which leaves the PointZero banner. Decorative (aria-hidden).

import { useRef } from 'react'
import { ImageUp, Upload, Shapes, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import CardBanner from '../../design/components/CardBanner.jsx'
import { useCover, changeCover, setOwnCover } from '../../core/coverStore.js'
import { shrinkImage } from '../../core/coverOwn.js'
import { showToast } from '../../ui/toastStore.js'

export default function ProjectCover({ item, className = 'h-40' }) {
  const photo = useCover(item)
  const input = useRef(null)
  const id = item.id
  const removed = photo.own?.kind === 'none'
  const src = removed ? null : photo.cover?.url ?? photo.own?.src ?? photo.bundled?.src ?? null
  const keep = (entry) => {
    if (!setOwnCover(id, entry)) showToast({ severity: 'error', title: 'The cover was not saved', body: 'This browser would not store it (storage is full or blocked).' })
  }
  const upload = async (file) => {
    try { keep({ kind: 'upload', src: await shrinkImage(file) }) }
    catch (e) { showToast({ severity: 'error', title: 'That image could not be used', body: e.message }) }
  }
  // Another photo: an Unsplash search when a key is set, else the built-in photo back.
  const another = async () => {
    if (photo.own) keep(null)
    if (photo.configured) await changeCover(item)
  }
  const canFind = photo.configured || (removed && !!photo.own)
  return (
    <div className={`relative w-full overflow-hidden rounded-xs bg-subtle ${className}`}>
      {src
        ? <img src={src} alt="" aria-hidden="true" decoding="async" className={`h-full w-full object-cover transition-opacity duration-200 ${photo.busy ? 'opacity-60' : ''}`} />
        : <CardBanner seed={id} className="h-full w-full" />}
      <input ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" data-pz-id="overview.cover.upload-input"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f) }} />
      <span className="absolute right-2 top-2 z-10 flex gap-1.5">
        {canFind && (
          <Button pzId="overview.cover.change" variant="secondary" size="icon" icon={ImageUp} loading={photo.busy} disabled={photo.busy} onClick={another}
            aria-label="Change the cover photo" title={photo.configured ? 'Find another photo on Unsplash' : 'Put the built-in photo back'} />
        )}
        <Button pzId="overview.cover.upload" variant="secondary" size="icon" icon={Upload} onClick={() => input.current?.click()}
          aria-label="Upload a cover image" title="Upload an image (kept in this browser)" />
        <Button pzId="overview.cover.pattern" variant="secondary" size="icon" icon={Shapes}
          onClick={() => keep({ kind: 'pattern', salt: photo.own?.kind === 'pattern' ? (photo.own.salt ?? 0) + 1 : 0 })}
          aria-label="Draw a cover pattern" title="Draw a pattern from the title (on this computer)" />
        {src && (
          <Button pzId="overview.cover.remove" variant="secondary" size="icon" icon={X} onClick={() => keep({ kind: 'none' })}
            aria-label="Remove the cover" title="Remove the cover; the PointZero banner shows instead" />
        )}
      </span>
      {photo.cover && !photo.own && (
        <p className="absolute bottom-2 left-2 z-10 max-w-[75%] truncate rounded-sm bg-page/85 px-1.5 py-0.5 text-caption font-normal text-ink-soft">
          Photo: <a href={photo.cover.authorUrl} target="_blank" rel="noopener noreferrer" data-pz-id="overview.cover.credit" className="underline underline-offset-2 hover:text-primary">{photo.cover.author}</a>
          {' on '}<a href={photo.cover.photoUrl} target="_blank" rel="noopener noreferrer" data-pz-id="overview.cover.credit" data-pz-entity-id="unsplash" className="underline underline-offset-2 hover:text-primary">Unsplash</a>
        </p>
      )}
    </div>
  )
}
