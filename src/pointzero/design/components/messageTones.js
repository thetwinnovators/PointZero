// src/pointzero/design/components/messageTones.js — the four message tones
// (component library, 2026-12-09), shared by InlineMessage and Banner.
//
// Each tone is an icon, a tint and a word: the icon's shape and the hidden
// word ("Error:") carry the meaning, so colour is never the only signal.
// Text stays ink on the tint; only the icon takes the tone's colour.

import { CheckCircle2, AlertTriangle, AlertOctagon, Info, GraduationCap } from 'lucide-react'

export const MESSAGE_TONES = {
  success: { icon: CheckCircle2, tint: 'bg-success-tint', iconTone: 'text-success', word: 'Done' },
  warning: { icon: AlertTriangle, tint: 'bg-warning-tint', iconTone: 'text-warning', word: 'Warning' },
  error: { icon: AlertOctagon, tint: 'bg-error-tint', iconTone: 'text-error-accent', word: 'Error' },
  info: { icon: Info, tint: 'bg-info-tint', iconTone: 'text-info', word: 'Note' },
  // Banners only: a quiet page-wide note, such as the practice project banner.
  neutral: { icon: GraduationCap, tint: 'bg-subtle', iconTone: 'text-ink', word: 'Note' },
}

/**
 * The live-region role for a message. Success, info and warning are polite
 * (status). An error is an alert only when it appears after something the
 * person did (`live`); an error already on the page when it loads has no
 * role, so it is not shouted on arrival.
 */
export function messageRole(tone, live) {
  if (tone === 'error') return live ? 'alert' : undefined
  if (tone === 'neutral') return 'note'
  return 'status'
}
