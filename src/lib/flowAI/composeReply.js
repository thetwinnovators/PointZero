// src/lib/flowAI/composeReply.js
//
// Assembles a single Flow.AI reply following the cadence rule (hybrid spec §2):
//
//   [opener?]  body  [closer?]
//
// Body is mandatory. Opener and closer are mutually exclusive (never both).
// Off-topic messages skip composition entirely and pivot back (§3).
//
// pickJoke is re-exported from the canonical context-aware picker (./pickJoke.js,
// from the universal jokes spec) so every surface shares one joke source of
// truth. It returns a { context, text } object; callers use `.text`.

import { pickFinnyOpener, pickFinnyCloser, interpolate } from './finnyComposer.js'
import { isOnTopic, buildPivotReply } from './pivotGuard.js'

export { pickJoke } from './pickJoke.js'

export function composeReply({ userMessage, body, ctx = {}, userState = {}, vars = {} }) {
  // 1. Off-topic? Pivot, don't compose.
  if (userMessage && !isOnTopic(userMessage)) {
    return buildPivotReply(userMessage, userState, ctx.offTopicAttempt ?? 1)
  }

  // 2. Compose: opener? + body + closer?
  const opener = pickFinnyOpener(ctx)
  const closer = pickFinnyCloser(ctx)

  // Never both. Closer wins over opener if both somehow fire.
  const parts = []
  if (opener && !closer) parts.push(interpolate(opener.text, vars))
  parts.push(body)
  if (closer) parts.push(interpolate(closer.text, vars))

  return parts.filter(Boolean).join(' ')
}
