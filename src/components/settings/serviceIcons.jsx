// src/components/settings/serviceIcons.jsx
//
// Icon elements for the API-key services, keyed by iconKey (from useApiServices).
// Kept component-free (no local component definitions, just element literals) so
// both ServiceCard and the Connections page can import it without tripping React
// Fast Refresh's component-only-export rule.

import { AudioWaveform, Share2, ShieldCheck, Mail } from 'lucide-react'

export const SERVICE_ICONS = {
  alpaca: (
    <svg viewBox="0 0 24 24" width="18" height="18" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="alp-svc" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#10b981" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill="url(#alp-svc)" />
      {/* "A" letterform */}
      <path d="M12 5 L7 18 M12 5 L17 18 M9 13 h6" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  tickblaze: (
    <svg viewBox="0 0 24 24" width="18" height="18" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="tb-svc" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#10b981" />
          <stop offset="100%" stopColor="#0284c7" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill="url(#tb-svc)" />
      {/* T mark */}
      <rect x="5"  y="7"  width="14" height="2"   rx="1" fill="#fff" />
      <rect x="11" y="9"  width="2"  height="8"   rx="1" fill="#fff" />
      {/* tick pulse line */}
      <polyline points="5,19 8,19 9,16 11,22 13,14 15,19 19,19" fill="none" stroke="#fff" strokeWidth="1.4" strokeOpacity=".7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  // Poschi's own mark is typographic — all-caps League Spartan — so this is the
  // initial on their green rather than a logo they do not have.
  poschi_errors: (
    <svg viewBox="0 0 24 24" width="18" height="18" xmlns="http://www.w3.org/2000/svg">
      <rect width="24" height="24" rx="6" fill="#5A6E4A" />
      <path d="M8 17V7h4.2a3.1 3.1 0 0 1 0 6.2H10.4" stroke="#fff" strokeWidth="1.9"
            fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="16.4" cy="16.4" r="1.5" fill="#fff" />
    </svg>
  ),

  github: (
    <svg viewBox="0 0 24 24" width="18" height="18" xmlns="http://www.w3.org/2000/svg">
      <rect width="24" height="24" rx="6" fill="#24292F" />
      <path fill="#fff" d="M12 5.2a6.8 6.8 0 0 0-2.15 13.25c.34.06.46-.15.46-.33v-1.16c-1.89.41-2.29-.91-2.29-.91-.31-.79-.76-1-.76-1-.62-.42.05-.41.05-.41.68.05 1.04.7 1.04.7.61 1.04 1.6.74 1.99.57.06-.44.24-.74.43-.91-1.51-.17-3.1-.76-3.1-3.36 0-.74.27-1.35.7-1.83-.07-.17-.3-.86.07-1.8 0 0 .57-.18 1.87.7a6.5 6.5 0 0 1 3.4 0c1.3-.88 1.87-.7 1.87-.7.37.94.14 1.63.07 1.8.44.48.7 1.09.7 1.83 0 2.61-1.59 3.19-3.11 3.35.25.21.46.63.46 1.27v1.88c0 .18.12.4.47.33A6.8 6.8 0 0 0 12 5.2z" />
    </svg>
  ),

  massive: (
    <svg viewBox="0 0 24 24" width="18" height="18" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="mv-svc" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0ea5e9" />
          <stop offset="100%" stopColor="#6366f1" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6" fill="url(#mv-svc)" />
      {/* bar chart mark */}
      <rect x="4" y="13" width="4" height="7" rx="1" fill="#fff" opacity=".9" />
      <rect x="10" y="9"  width="4" height="11" rx="1" fill="#fff" />
      <rect x="16" y="5"  width="4" height="15" rx="1" fill="#fff" opacity=".9" />
      {/* tick line at top of tallest bar */}
      <line x1="14" y1="7" x2="22" y2="7" stroke="#fff" strokeWidth="1.5" opacity=".45" strokeLinecap="round" />
    </svg>
  ),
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
  gmail_imap: <Mail size={18} className="text-white/60" />,
}
