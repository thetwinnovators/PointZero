// src/pointzero/views/comments/mentions.jsx — @ mentions in comments: pick
// someone invited to the project while typing (user, 2026-12-09: "I need to be
// able to @ the invited users inside of the comment"), and show a mention bold
// in a clear colour once posted ("Make the @ user color more obvious and the
// font bold").

import Button from '../../design/components/Button.jsx'
import { mentionMatches, withMention } from '../../core/comments.js'

/** The people to pick from, under the text box. */
export function MentionPicker({ pzId, text, team, onPick }) {
  const list = mentionMatches(text, team)
  if (!list.length) return null
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Mention someone invited to this project">
      {list.map((m) => (
        <Button key={m.id} pzId={pzId} data-pz-entity-id={m.id} variant="secondary" size="sm"
          onClick={() => onPick(withMention(text, m))}>@{m.name}</Button>
      ))}
    </div>
  )
}

/** A posted message, with each @mention bold in the primary colour on a tint. */
export function MentionText({ text }) {
  const parts = String(text ?? '').split(/(@\w+)/g)
  return parts.map((p, i) => (/^@\w+$/.test(p)
    ? <strong key={i} data-pz-mention="" className="rounded-xs bg-primary-tint px-1 font-bold text-primary">{p}</strong>
    : p))
}
