// src/pointzero/views/copilot/ImageViewer.jsx — the image viewer: a large
// preview over a grid of the set, like choosing a card photo.
//
// Each image is marked AI-generated, with its prompt, provider, model, seed
// and when it was made. Alt text can be written, or suggested by the vision
// model chosen in Settings (shown as an AI suggestion to review). Save to
// Media keeps the image; it never puts it into a project. Regenerate and
// Edit prompt go back to Copilot as a new card, which again needs Generate.
//
// Keyboard: arrow keys, Home and End move through the grid; the dialog
// keeps focus inside it and returns it on close (design/components/Dialog.jsx).

import { useRef, useState } from 'react'
import { X, Download, RefreshCw, Pencil, Save, Sparkles, Wand2, CheckCircle2, AlertTriangle, Settings } from 'lucide-react'
import { showMe } from './guideStore.js'
import { Dialog } from '../../design/components/Dialog.jsx'
import Button from '../../design/components/Button.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { useImageUrl, imageUrl } from './useImageUrl.js'
import { saveImageToMedia, imageBlob } from '../../core/api.js'
import { canSuggestAlt, suggestAltText } from '../../core/imageAlt.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
const PROVIDERS = { cloudflare: 'Cloudflare Workers AI', comfyui: 'ComfyUI', pollinations: 'Pollinations' }

function Thumb({ image, index, total, selected, onSelect, refFn }) {
  const { url } = useImageUrl(image.id)
  return (
    <button type="button" ref={refFn} data-pz-id="image.viewer.thumb" data-pz-entity-id={image.id}
      aria-label={`Image ${index + 1} of ${total}${image.saved ? ', saved to Media' : ''}`} aria-current={selected ? 'true' : undefined}
      tabIndex={selected ? 0 : -1} onClick={() => onSelect(index)}
      className={`aspect-square overflow-hidden rounded-sm border-2 bg-subtle ${selected ? 'border-primary' : 'border-transparent hover:border-line'}`}>
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : null}
    </button>
  )
}

function Fact({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-caption text-ink-soft">{label}</dt>
      <dd className="text-caption font-normal text-ink-soft break-words">{children}</dd>
    </div>
  )
}

export default function ImageViewer({ images, index = 0, onClose, onSaved, onRegenerate, onEditPrompt }) {
  const [at, setAt] = useState(Math.min(index, images.length - 1))
  const [alts, setAlts] = useState({})
  const [busy, setBusy] = useState(null)
  const [status, setStatus] = useState(null)
  const thumbs = useRef([])
  const image = images[at]
  const { url, error } = useImageUrl(image?.id)
  if (!image) return null
  const alt = alts[image.id] ?? { text: image.alt ?? '', by: image.altBy ?? null, suggested: null }
  const setAlt = (patch) => setAlts((a) => ({ ...a, [image.id]: { ...alt, ...patch } }))

  function select(i) { setAt(i); setStatus(null) }
  function keys(e) {
    const cols = 4
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, ArrowDown: at + cols, ArrowUp: at - cols, Home: 0, End: images.length - 1 }[e.key]
    if (next == null) return
    e.preventDefault()
    const i = Math.max(0, Math.min(images.length - 1, next))
    select(i)
    thumbs.current[i]?.focus()
  }

  async function download() {
    const href = await imageUrl(image.id)
    const a = document.createElement('a')
    a.href = href
    a.download = `pointzero-ai-image-${image.id}.${EXT[image.mimeType] ?? 'png'}`
    document.body.appendChild(a); a.click(); a.remove()
  }

  async function suggest() {
    setBusy('alt'); setStatus(null)
    try {
      const text = await suggestAltText(await imageBlob(image.id))
      if (text) setAlt({ text, by: 'ai', suggested: text })
      else setStatus({ ok: false, text: 'The vision model gave no alt text. Write your own, or try again.' })
    } catch (e) { setStatus({ ok: false, text: `The vision model could not be reached: ${e?.message ?? e}` }) } finally { setBusy(null) }
  }

  async function save() {
    setBusy('save'); setStatus(null)
    try {
      const by = alt.text.trim() ? (alt.suggested && alt.text.trim() === alt.suggested ? 'ai' : 'person') : 'person'
      const meta = await saveImageToMedia(image.id, { alt: alt.text.trim(), altBy: by })
      onSaved?.(meta)
      setStatus({ ok: true, text: 'Saved to Media. It is not in any project; Settings, Image generation lists saved images.' })
    } catch (e) { setStatus({ ok: false, text: `${e?.message ?? e}` }) } finally { setBusy(null) }
  }

  return (
    <Dialog open title="AI-generated images" pzId="image.viewer" width="max-w-[960px]" onClose={onClose}
      description={`${images.length} image${images.length === 1 ? '' : 's'}. Nothing is saved or added to a project until you choose.`}
      close={<Button pzId="image.viewer.close" variant="tertiary" size="icon" icon={X} aria-label="Close the image viewer" onClick={onClose} />}>
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_280px]">
        <div className="flex flex-col gap-3">
          <div className="flex min-h-[240px] items-center justify-center overflow-hidden rounded-sm border border-line bg-subtle">
            {url
              ? <img src={url} alt={alt.text || `AI-generated image: ${image.prompt}`} className="max-h-[60vh] w-full object-contain" />
              : <p className="p-6 text-body text-ink" role="status">{error ? `The image could not be loaded. ${error}` : 'Loading…'}</p>}
          </div>
          {images.length > 1 && (
            <div role="group" aria-label="Images in this set: use the arrow keys to move" data-pz-id="image.viewer.thumbs" onKeyDown={keys} className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {images.map((img, i) => (
                <Thumb key={img.id} image={img} index={i} total={images.length} selected={i === at} onSelect={select} refFn={(el) => { thumbs.current[i] = el }} />
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Chip icon={Sparkles} tone="copilot">AI-generated</Chip>
            {image.saved && <Chip icon={CheckCircle2} tone="primary">Saved to Media</Chip>}
          </div>
          <dl className="flex flex-col gap-2">
            <Fact label="Prompt">{image.prompt}</Fact>
            <Fact label="Made by">{PROVIDERS[image.provider] ?? image.provider}, {image.model}</Fact>
            <Fact label="Seed">{image.seed ?? 'not reported'}</Fact>
            <Fact label="Made on">{new Date(image.createdAt).toLocaleString()}</Fact>
          </dl>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={`alt-${image.id}`} className="text-caption text-ink-soft">Alt text</label>
            <textarea id={`alt-${image.id}`} data-pz-id="image.viewer.alt" rows={3} maxLength={300} value={alt.text}
              onChange={(e) => setAlt({ text: e.target.value })} aria-describedby={`alt-${image.id}-hint`}
              className={`w-full rounded-none border border-line-field px-2 py-1.5 text-body text-ink ${alt.suggested && alt.text === alt.suggested ? 'pz-ai-wash' : 'bg-page'}`} />
            <p id={`alt-${image.id}-hint`} className="text-caption font-normal text-ink-soft">
              {alt.suggested && alt.text === alt.suggested
                ? `Suggested by ${OLLAMA_CONFIG.visionModel}: AI-written, check it describes the image.`
                : 'One sentence on what the image shows, for people who cannot see it.'}
            </p>
            {canSuggestAlt()
              ? <Button pzId="image.viewer.suggest-alt" variant="agent" size="sm" icon={Wand2} loading={busy === 'alt'} disabled={!!busy} onClick={suggest} className="self-start">Suggest alt text</Button>
              : (
                <div className="flex flex-col items-start gap-1.5">
                  <p className="text-caption font-normal text-ink-soft">Choose a Model for screenshots in Settings to have alt text suggested.</p>
                  {/* Closes the viewer and shows the setting, on Settings. */}
                  <Button pzId="image.viewer.open-settings" variant="tertiary" size="sm" icon={Settings} onClick={() => { onClose?.(); showMe('settings.model.vision') }}>Open Settings</Button>
                </div>
              )}
          </div>

          {status && (
            <p role="status" className="flex items-start gap-1.5 text-caption text-ink-soft">
              {status.ok ? <CheckCircle2 size={14} strokeWidth={1.5} className="mt-px flex-shrink-0 text-primary" aria-hidden="true" /> : <AlertTriangle size={14} strokeWidth={1.5} className="mt-px flex-shrink-0 text-drop-accent" aria-hidden="true" />}
              {status.text}
            </p>
          )}

          <div className="flex flex-col gap-2">
            <Button pzId="image.viewer.save" variant="primary" size="inner" icon={Save} loading={busy === 'save'} disabled={!!busy || image.saved} onClick={save}>{image.saved ? 'Saved to Media' : 'Save to Media'}</Button>
            <Button pzId="image.viewer.download" variant="secondary" size="inner" icon={Download} disabled={!url} onClick={download}>Download</Button>
            {(onRegenerate || onEditPrompt) && (
              <div className="flex flex-wrap gap-2">
                {onRegenerate && <Button pzId="image.viewer.regenerate" variant="agent" size="inner" icon={RefreshCw} onClick={() => onRegenerate(image)}>Regenerate</Button>}
                {onEditPrompt && <Button pzId="image.viewer.edit-prompt" variant="tertiary" size="sm" icon={Pencil} onClick={() => onEditPrompt(image)}>Edit prompt</Button>}
              </div>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  )
}
