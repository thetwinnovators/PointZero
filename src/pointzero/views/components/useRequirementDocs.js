// src/pointzero/views/components/useRequirementDocs.js — the project's BRD and
// PRD, passage by passage, for the word match on pain points and solutions
// (user, 2026-12-09: "Mapped the solution to the BRD and PRD if possible").
// The person's own view of their files, as in the file viewer: not .0 reading
// them, so it is not logged as a read. Empty while loading or with no such file.

import { useEffect, useState } from 'react'
import { listAttachments, attachmentText } from '../../core/api.js'
import { requirementDoc } from '../../core/requirementMatch.js'

export function useRequirementDocs(itemId) {
  const [docs, setDocs] = useState([])
  useEffect(() => {
    if (!itemId) return undefined
    let live = true
    ;(async () => {
      try {
        const r = await listAttachments(itemId)
        const files = (r?.attachments ?? []).map((a) => ({ a, doc: requirementDoc(a.name) })).filter((x) => x.doc && x.a.readable)
        const out = []
        for (const { a, doc } of files) {
          const t = await attachmentText(itemId, a.id).catch(() => null)
          if (t?.passages?.length) out.push({ doc, id: a.id, name: a.name, passages: t.passages })
        }
        if (live) setDocs(out)
      } catch { if (live) setDocs([]) }
    })()
    return () => { live = false }
  }, [itemId])
  return docs
}
