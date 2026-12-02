// src/pointzero/views/review/ReviewBadge.jsx — "Pending review" where the
// content is (unattended update UA-3): beside the problem statement, the
// discovery fields and the analysis stages, linking to the item in the queue.
// Stale content says "re-run recommended" (RV-5).

import { Link, useParams } from 'react-router-dom'
import { PendingReview } from '../../design/components/Badge.jsx'
import { pendingFor } from '../../core/review.js'

export default function ReviewBadge({ item, target }) {
  const { id } = useParams()
  const open = pendingFor(item, target)
  if (!open.length) return null
  const stale = open.every((r) => r.state === 'stale')
  return (
    <Link to={`/sprints/${id ?? item.id}?view=review&item=${open[0].id}`} data-pz-id="review.badge" data-pz-entity-id={target} className="self-start">
      <PendingReview label={stale ? 'Stale: re-run recommended' : open.length > 1 ? `Pending review (${open.length})` : 'Pending review'} title={open.map((r) => r.title).join('\n')} />
    </Link>
  )
}
