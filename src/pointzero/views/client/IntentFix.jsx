// src/pointzero/views/client/IntentFix.jsx — "Do it for me" in the intent
// window (user, 2026-12-06). Agent .0 suggests how to close the intent's gaps
// (core/intentFix.js); you tick what to apply. Nothing changes until Apply.
import { Check, Square } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { PointIcon } from '../../design/components/Logo.jsx'
import { Generating } from '../../design/components/Generating.jsx'

/** The button for the window's footer. */
export function DoItButton({ fix }) {
  return (
    <Button pzId="users.map.doit" variant="primary" icon={PointIcon} onClick={fix.run} disabled={!fix.canRun || fix.busy}
      title={fix.canRun ? 'Agent .0 suggests how to close the gaps; you choose what to apply' : 'Nothing to fix: it has no gaps'}>
      Do it for me
    </Button>
  )
}

/** What Agent .0 suggests, at the top of the window. */
export function IntentFixPanel({ fix }) {
  if (fix.busy) return <Generating label="Agent .0 is looking for ways to close the gaps…" action={<Button pzId="users.map.doit.stop" variant="secondary" size="sm" icon={Square} onClick={fix.stop}>Stop</Button>} />
  if (fix.problem && !fix.suggestions?.length) return <p role="alert" className="rounded-xs bg-page p-4 text-body text-ink shadow-card">{fix.problem} Nothing was changed.</p>
  if (!fix.suggestions?.length) return null
  return (
    <section aria-labelledby="fix-h" className="flex flex-col gap-3 rounded-xs bg-page p-4 shadow-card">
      <div className="flex flex-col gap-1">
        <h3 id="fix-h" className="text-h3 text-heading">Agent .0 suggests</h3>
        <p className="text-caption font-normal text-ink-soft">Untick anything you do not want. New intents are added as drafts for you to review.</p>
      </div>
      <ul className="flex flex-col gap-2">
        {fix.suggestions.map((x) => (
          <li key={x.id}>
            <label className="flex cursor-pointer items-start gap-2 text-body text-ink">
              <input type="checkbox" data-pz-id="users.map.doit.pick" className="mt-1 size-4 accent-primary" checked={fix.ticked.includes(x.id)} onChange={() => fix.toggle(x.id)} />
              <span>{x.label}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button pzId="users.map.doit.apply" variant="primary" size="sm" icon={Check} disabled={!fix.ticked.length} onClick={fix.apply}>Apply ({fix.ticked.length})</Button>
        <Button pzId="users.map.doit.dismiss" variant="tertiary" size="sm" onClick={fix.dismiss}>Dismiss</Button>
      </div>
    </section>
  )
}
