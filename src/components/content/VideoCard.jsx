import { useEffect, useState } from 'react'
import { Play, Bookmark, BookmarkCheck, EyeOff } from 'lucide-react'
import { useStoreActions } from '../../store/useStore.js'
import { useSeed } from '../../store/useSeed.js'
import { cachedYouTubeAvailability, isYouTubeAvailable, AVAIL_UNKNOWN, AVAIL_NO } from '../../lib/youtubeAvailability.js'
import ReasonBadges from '../ui/ReasonBadges.jsx'

function formatDuration(sec) {
  if (!sec) return ''
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export default function VideoCard({ item, onOpen }) {
  const { isSaved, toggleSave, dismiss } = useStoreActions()
  const { creatorById } = useSeed()
  const creator = creatorById?.(item.creatorId)
  const saved = isSaved(item.id)

  // YouTube-specific availability check. Non-YouTube videos (Dailymotion etc.) skip this.
  const isYouTube = Boolean(item.youtubeId)
  const [available, setAvailable] = useState(() => {
    if (!isYouTube) return true
    return cachedYouTubeAvailability(item.youtubeId) // returns true | false | null
  })

  useEffect(() => {
    if (!isYouTube) return
    if (available !== AVAIL_UNKNOWN) return
    let cancelled = false
    isYouTubeAvailable(item.youtubeId).then((ok) => {
      if (!cancelled) setAvailable(ok)
    })
    return () => { cancelled = true }
  }, [isYouTube, item.youtubeId, available])

  if (available === AVAIL_NO) return null

  return (
    <article
      onClick={() => onOpen?.(item)}
      className="group cursor-pointer rounded-xl overflow-hidden border border-[color:var(--color-border-subtle)] bg-[color:var(--color-bg-glass)] hover:bg-[color:var(--color-bg-glass-strong)] hover:border-[color:var(--color-border-default)] transition-colors"
    >
      <div className="relative aspect-video bg-black/40 overflow-hidden">
        {item.thumbnail ? (
          <img src={item.thumbnail} alt="" className="w-full h-full object-cover" loading="lazy" />
        ) : null}
        <div className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity">
          <div className="w-12 h-12 rounded-full bg-white/15 backdrop-blur flex items-center justify-center border border-white/20">
            <Play size={18} className="text-white translate-x-0.5" />
          </div>
        </div>
        {item.durationSec ? (
          <span className="absolute bottom-2 right-2 px-1.5 py-0.5 text-[10px] bg-black/70 text-white rounded">
            {formatDuration(item.durationSec)}
          </span>
        ) : null}
      </div>
      <div className="p-3">
        <h3 className="text-sm font-medium leading-snug line-clamp-2">{item.title}</h3>
        <ReasonBadges item={item} className="mt-2" />
        <div className="mt-2 flex items-center justify-between text-[11px] text-[color:var(--color-text-tertiary)]">
          <span className="truncate">{creator?.name ?? item.source}</span>
          <div className="flex items-center gap-0.5 flex-shrink-0">
            <button
              onClick={(e) => { e.stopPropagation(); dismiss(item.id) }}
              className="p-1 rounded hover:bg-white/5 opacity-0 group-hover:opacity-100 transition-opacity hover:text-rose-400/70"
              aria-label="Hide" title="Don't show again"
            >
              <EyeOff size={13} />
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); toggleSave(item.id, item) }}
              className="p-1 rounded hover:bg-white/5"
              aria-label={saved ? 'Unsave' : 'Save'}
            >
              {saved ? <BookmarkCheck size={14} className="text-[color:var(--color-topic)]" /> : <Bookmark size={14} />}
            </button>
          </div>
        </div>
      </div>
    </article>
  )
}
