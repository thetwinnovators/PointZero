// src/pointzero/views/copilot/ImageResults.jsx — the images Copilot made, in
// the chat: a small grid, each marked AI-generated. Selecting one opens the
// viewer with the whole set.

import { ImageOff, Sparkles } from 'lucide-react'
import { useImageUrl } from './useImageUrl.js'

function Thumb({ image, index, total, onOpen }) {
  const { url, error } = useImageUrl(image.id)
  const label = `Open AI-generated image ${index + 1} of ${total}${image.saved ? ', saved to Media' : ''}`
  return (
    <button type="button" data-pz-id="copilot.image.thumb" data-pz-entity-id={image.id} aria-label={label} onClick={() => onOpen(index)}
      className="relative aspect-square overflow-hidden rounded-sm border border-line bg-subtle transition-shadow duration-150 hover:shadow-raised">
      {url
        ? <img src={url} alt={image.alt || ''} className="h-full w-full object-cover" />
        : <span className="flex h-full w-full items-center justify-center text-caption font-normal text-ink-soft">{error ? <ImageOff size={16} strokeWidth={1.5} aria-hidden="true" /> : 'Loading…'}</span>}
    </button>
  )
}

export default function ImageResults({ images, onOpen }) {
  if (!images?.length) return null
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-1.5 text-caption text-copilot-dark">
        <Sparkles size={12} strokeWidth={1.5} aria-hidden="true" />AI-generated · not saved until you save it to Media
      </p>
      <div className="grid grid-cols-2 gap-2">
        {images.map((img, i) => <Thumb key={img.id} image={img} index={i} total={images.length} onOpen={onOpen} />)}
      </div>
    </div>
  )
}
