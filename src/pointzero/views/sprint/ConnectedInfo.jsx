// src/pointzero/views/sprint/ConnectedInfo.jsx — what in the project came from
// one uploaded file (user, 2026-12-10: "add a link to the documents card that
// opens a modal that shows which information(s) is connected to the
// document"). Only links recorded when an item was drafted are listed
// (core/sourceFiles.js); nothing is matched by words or guessed.

import { useState } from 'react'
import { ArrowRight, Link2, Unlink, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { Card, EmptyState } from '../../design/components/Misc.jsx'
import { PendingReview } from '../../design/components/Badge.jsx'
import { connectedTo } from '../../core/sourceFiles.js'
import { showMe } from '../copilot/guideStore.js'

/**
 * The action on the file card: "Connected information", with how many items.
 * `onGo(phase, part)` opens a tab; `onDraft` ({ label, go }) is the way on when
 * nothing is linked yet.
 */
export default function ConnectedInfo({ item, a, onGo, onDraft = null }) {
  const [open, setOpen] = useState(false)
  const groups = connectedTo(item, a)
  const count = groups.reduce((n, g) => n + g.items.length, 0)
  const close = () => setOpen(false)
  const go = (row) => {
    close()
    onGo(row.phase, row.part)
    // Point at the item once its page is open (the guide waits for it to appear).
    showMe(row.anchor, { entity: row.entity })
  }
  return (
    <>
      <Button pzId="define.files.connected" data-pz-entity-id={a.id} variant="tertiary" size="sm" icon={Link2}
        aria-label={`Connected information: ${count} ${count === 1 ? 'item' : 'items'} came from ${a.name}`}
        onClick={() => setOpen(true)}>
        Connected information<span className="font-data font-normal text-ink-soft">{count}</span>
      </Button>
      <Dialog open={open} onClose={close} pzId="define.files.connected.dialog" width="max-w-[720px]" surface="bg-canvas" height="max-h-[80vh]"
        title={`Connected to ${a.name}`}
        description="What in this project was drafted from this file."
        close={<Button pzId="define.files.connected.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={close} />}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-caption font-normal text-ink-soft">Only links recorded when an item was drafted from the file.</p>
            <Button pzId="define.files.connected.done" variant="secondary" onClick={close}>Close</Button>
          </div>
        }>
        {count === 0 ? (
          <EmptyState icon={Unlink} title="Nothing is linked to this file yet"
            action={onDraft && <Button pzId="define.files.connected.draft" variant="secondary" size="sm" iconRight={ArrowRight} onClick={() => { close(); onDraft.go() }}>{onDraft.label}</Button>}>
            {a.permission === 'read'
              ? 'Items drafted from now on name the file they came from. Run the analysis or draft a section, and what came from this file is listed here.'
              : '.0 may not read this file, so nothing can be drafted from it. Set it to "Read and use" to use it in drafts.'}
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-6" data-pz-id="define.files.connected.list">
            {groups.map((g) => (
              <section key={g.key} aria-labelledby={`cx-${g.key}`} className="flex flex-col gap-2">
                <h3 id={`cx-${g.key}`} className="flex items-baseline gap-2 text-h4 text-heading">
                  {g.title}<span className="font-data text-body font-normal text-ink-soft">{g.items.length}</span>
                </h3>
                <ul className="flex flex-col gap-2">
                  {g.items.map((row) => (
                    <Card as="li" radius="xs" key={`${g.key}-${row.id}`} className="flex items-start gap-3 p-3">
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <p className="text-body text-ink">{row.text}</p>
                        {row.pending && <span><PendingReview label="Draft to review" /></span>}
                      </div>
                      <Button pzId="define.files.connected.go" data-pz-entity-id={row.id} variant="tertiary" size="sm" iconRight={ArrowRight} onClick={() => go(row)}>Go to it</Button>
                    </Card>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </Dialog>
    </>
  )
}
