// src/pointzero/design/components/TextLink.jsx — the one link (component library, 2026-12-09).
//
// Links go somewhere; buttons do something. Teal, semibold (typography rule),
// underlined on hover and always when inline in running text, so a link is
// never told apart by colour alone. An in-app path uses the router; an
// outside address goes through safeExternalUrl, opens in a new tab with
// noopener and says so (icon plus hidden text). `visited` styling only
// applies to outside links: in-app pages are always the same place.

import { Link as RouterLink } from 'react-router-dom'
import { ExternalLink, ArrowRight } from 'lucide-react'
import { safeExternalUrl, isAppPath } from '../../ui/safeUrl.js'

const BASE = 'font-semibold text-primary underline-offset-4 decoration-1 transition-colors duration-150 ease-out-soft hover:text-action-hover hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus'

/**
 * @param {object} p
 * @param {string} p.href      an in-app path (/help) or an outside address (https://…)
 * @param {'inline'|'standalone'} [p.look]  inline sits in a sentence (always underlined);
 *        standalone sits on its own line, 16 px, with an arrow
 */
export function TextLink({ pzId, href, look = 'inline', className = '', children, ...rest }) {
  const inline = look === 'inline'
  const cls = `${BASE} ${inline ? 'underline' : 'inline-flex items-center gap-1.5 text-body'} ${className}`
  if (isAppPath(href)) {
    return (
      <RouterLink to={href} data-pz-id={pzId} className={cls} {...rest}>
        {children}
        {!inline && <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />}
      </RouterLink>
    )
  }
  const safe = safeExternalUrl(href)
  if (!safe) return <span className={`text-ink ${className}`}>{children}</span>
  return (
    <a href={safe} target="_blank" rel="noopener noreferrer" data-pz-id={pzId} className={`${cls} visited:text-agent inline-flex items-start gap-1`} {...rest}>
      {/* A long page title wraps; the icon stays by its first line. */}
      <span className="min-w-0 break-words">{children}</span>
      <ExternalLink size={inline ? 14 : 16} strokeWidth={1.5} className="mt-[5px] shrink-0" aria-hidden="true" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}
