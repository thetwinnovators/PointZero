// src/components/create/FlowCreatePanel.jsx
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X, Image, Video } from 'lucide-react'

export default function FlowCreatePanel({ open, onClose, tab, onTabChange }) {
  const panelRef = useRef(null)

  // Close on Escape
  useEffect(() => {
    if (!open) return
    function onKey(e) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  return createPortal(
    <>
      {/* Backdrop — semi-transparent, click to close */}
      {open && (
        <div
          className="fixed inset-0 z-[79] bg-black/30"
          onClick={onClose}
        />
      )}

      {/* Slide-over panel */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Flow Create"
        className={`fixed inset-y-0 right-0 z-[80] flex flex-col w-full sm:w-[380px] transition-transform duration-300 ease-out ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
        style={{
          background: 'linear-gradient(160deg, rgba(12,14,26,0.98) 0%, rgba(6,8,16,0.99) 100%)',
          backdropFilter: 'blur(40px) saturate(160%)',
          WebkitBackdropFilter: 'blur(40px) saturate(160%)',
          borderLeft: '1px solid rgba(255,255,255,0.08)',
          boxShadow: '-8px 0 32px rgba(0,0,0,0.50)',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.07] flex-shrink-0">
          <span className="text-[13px] font-semibold text-white/80 tracking-tight">Flow Create</span>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/30 hover:text-white/70 hover:bg-white/[0.06] transition-colors"
          >
            <X size={14} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-white/[0.07] flex-shrink-0">
          <button
            onClick={() => onTabChange('image')}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-medium transition-colors border-b-2 ${
              tab === 'image'
                ? 'border-violet-500 text-white/80'
                : 'border-transparent text-white/30 hover:text-white/55'
            }`}
          >
            <Image size={12} />
            Image
          </button>
          <button
            onClick={() => onTabChange('video')}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 text-[11px] font-medium transition-colors border-b-2 ${
              tab === 'video'
                ? 'border-violet-500 text-white/80'
                : 'border-transparent text-white/30 hover:text-white/55'
            }`}
          >
            <Video size={12} />
            Video
            <span className="text-[9px] font-bold px-1 py-px rounded bg-amber-500/20 border border-amber-400/30 text-amber-300/80 uppercase tracking-wide">
              Beta
            </span>
          </button>
        </div>

        {/* Tab content — placeholder for Tasks 5 & 6 */}
        <div className="flex-1 overflow-y-auto p-4">
          {tab === 'image' ? (
            <p className="text-[11px] text-white/25">Image generation — coming in next task.</p>
          ) : (
            <p className="text-[11px] text-white/25">Video generation — coming in next task.</p>
          )}
        </div>
      </div>
    </>,
    document.body
  )
}
