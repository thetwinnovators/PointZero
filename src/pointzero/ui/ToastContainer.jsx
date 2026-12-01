// src/pointzero/ui/ToastContainer.jsx — renders the toasts from toastStore.
// Light cards; severity shown by icon and a left rule, never colour alone.
// Announced through a polite live region; auto-dismiss is the store's job.
import { useEffect, useState } from 'react'
import { X, Info, CheckCircle2, AlertTriangle, AlertOctagon } from 'lucide-react'
import { subscribeToasts, dismissToast } from './toastStore.js'

const SEVERITY = {
  info: { icon: Info, rule: 'border-l-focus', label: 'Information' },
  success: { icon: CheckCircle2, rule: 'border-l-build-accent', label: 'Done' },
  warning: { icon: AlertTriangle, rule: 'border-l-park-accent', label: 'Warning' },
  error: { icon: AlertOctagon, rule: 'border-l-drop-accent', label: 'Error' },
  critical: { icon: AlertOctagon, rule: 'border-l-drop-accent', label: 'Error' },
}

export default function ToastContainer() {
  const [toasts, setToasts] = useState([])

  useEffect(() => subscribeToasts(setToasts), [])

  if (toasts.length === 0) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 left-1/2 z-[10001] flex w-full max-w-sm -translate-x-1/2 flex-col items-center gap-2 px-4"
    >
      {toasts.map((t) => {
        const s = SEVERITY[t.severity] ?? SEVERITY.info
        const Icon = s.icon
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex w-full items-start gap-2.5 rounded-md border border-line border-l-4 ${s.rule} bg-page px-4 py-3 shadow-pop`}
          >
            <Icon size={16} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-ink" aria-label={s.label} />
            <div className="min-w-0 flex-1">
              <p className="text-body font-medium text-ink">{t.title}</p>
              {t.body && <p className="mt-0.5 line-clamp-2 text-caption font-normal text-ink">{t.body}</p>}
              {t.actions?.length > 0 && (
                <div className="mt-1.5 flex items-center gap-3">
                  {t.actions.map((a) => (
                    <button
                      key={a.label}
                      type="button"
                      data-pz-id="toast.action"
                      onClick={() => a.onClick(t.id)}
                      className="text-caption text-primary underline underline-offset-2"
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              data-pz-id="toast.dismiss"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss"
              className="mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-sm text-ink hover:bg-subtle"
            >
              <X size={14} strokeWidth={1.5} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
