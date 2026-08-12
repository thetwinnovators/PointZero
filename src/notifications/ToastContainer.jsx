// src/notifications/ToastContainer.jsx
// Fixed-position toast notification renderer.
// Reads from toastStore; auto-dismisses are handled by the store.
import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { subscribeToasts, dismissToast } from './toastStore.js'

const SEVERITY_BORDER = {
  info:     'border-blue-500/30  bg-blue-950/80   text-blue-200',
  success:  'border-green-500/30 bg-green-950/80  text-green-200',
  warning:  'border-yellow-500/30 bg-yellow-950/80 text-yellow-200',
  critical: 'border-red-500/30   bg-red-950/80    text-red-200',
}
const SEVERITY_EMOJI = { info: 'ℹ️', success: '✅', warning: '⚠️', critical: '🔴' }

export default function ToastContainer() {
  const [toasts, setToasts] = useState([])

  useEffect(() => subscribeToasts(setToasts), [])

  if (toasts.length === 0) return null

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none max-w-sm w-full">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`flex items-start gap-2.5 px-4 py-3 rounded-lg border backdrop-blur-sm shadow-2xl pointer-events-auto ${SEVERITY_BORDER[t.severity] ?? SEVERITY_BORDER.info}`}
        >
          <span className="text-sm mt-0.5 flex-shrink-0">
            {SEVERITY_EMOJI[t.severity] ?? 'ℹ️'}
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium leading-tight">{t.title}</p>
            {t.body && (
              <p className="text-[11px] opacity-70 mt-0.5 line-clamp-2">{t.body}</p>
            )}
            {t.actions?.length > 0 && (
              <div className="flex items-center gap-2 mt-1.5">
                {t.actions.map((a) => (
                  <button
                    key={a.label}
                    onClick={() => a.onClick(t.id)}
                    className="text-[11px] font-semibold underline underline-offset-2 opacity-80 hover:opacity-100 transition-opacity"
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            onClick={() => dismissToast(t.id)}
            aria-label="Dismiss"
            className="flex-shrink-0 opacity-50 hover:opacity-100 transition-opacity mt-0.5"
          >
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  )
}
