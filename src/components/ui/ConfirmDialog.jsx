import { useEffect } from 'react'
import { AlertTriangle } from 'lucide-react'
import DraggableModal from './DraggableModal.jsx'


export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    if (!open) return
    function onKey(e) {
      if (e.key === 'Escape') onCancel?.()
      if (e.key === 'Enter') onConfirm?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onConfirm, onCancel])

  if (!open) return null

  return (
    <DraggableModal title={title} onClose={onCancel}>
      {/* danger icon + message */}
      <div className="flex items-start gap-3 mb-4">
        {danger && (
          <div className="w-9 h-9 rounded-full bg-rose-500/15 border border-rose-400/30 flex items-center justify-center flex-shrink-0 mt-0.5">
            <AlertTriangle size={16} className="text-rose-300" />
          </div>
        )}
        <div className="flex-1 min-w-0">
          {message && (
            <p className="text-sm text-[color:var(--color-text-secondary)] leading-relaxed">{message}</p>
          )}
        </div>
      </div>
      {/* action buttons */}
      <div className="flex items-center justify-end gap-2 mt-4 pt-4 border-t border-[color:var(--color-border-subtle)]">
        <button onClick={onCancel} className="btn text-sm">{cancelLabel}</button>
        <button
          onClick={onConfirm}
          autoFocus
          className={`btn text-sm ${danger ? 'text-rose-200 border-rose-400/50 hover:border-rose-300/70 hover:bg-rose-500/10 hover:text-rose-100' : 'btn-primary'}`}
        >
          {confirmLabel}
        </button>
      </div>
    </DraggableModal>
  )
}
