// src/components/settings/serviceIcons.jsx
//
// Icon elements for the API-key services, keyed by iconKey (from useApiServices).
// Kept component-free (no local component definitions, just element literals) so
// both ServiceCard and the Connections page can import it without tripping React
// Fast Refresh's component-only-export rule.

import { AudioWaveform, Share2, ShieldCheck, TrendingUp, Mail } from 'lucide-react'

export const SERVICE_ICONS = {
  higgsfield: (
    <svg viewBox="0 0 24 24" width="18" height="18" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="hf-svc" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#7C3AED" />
          <stop offset="100%" stopColor="#EC4899" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill="url(#hf-svc)" />
      <path d="M7 17V7l10 5-10 5z" fill="#fff" />
      <circle cx="18" cy="7" r="2.5" fill="#fff" opacity=".85" />
    </svg>
  ),
  elevenlabs: <AudioWaveform size={18} className="text-white/60" />,
  buffer: <Share2 size={18} className="text-white/60" />,
  virustotal: <ShieldCheck size={18} className="text-white/60" />,
  alpaca: <TrendingUp size={18} className="text-white/60" />,
  gmail_imap: <Mail size={18} className="text-white/60" />,
}
