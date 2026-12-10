// src/pointzero/views/client/AddPlace.jsx — add your own source to Where to look
// (user, 2026-12-10: "add a source"). Kept as you write it, with your name and
// the date; PointZero's fixed list never replaces it.

import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { TextField, TextArea } from '../../design/components/Field.jsx'
import { addPlace } from '../../core/whereToLook.js'
import { OWNER } from '../../core/team.js'
import { showToast } from '../../ui/toastStore.js'

const BLANK = { name: '', url: '', why: '', kind: '' }

export default function AddPlace({ item, save }) {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState(BLANK)
  const [error, setError] = useState(null)
  const close = () => { setOpen(false); setF(BLANK); setError(null) }
  const linkBad = f.url.trim() !== '' && !/^https?:\/\/\S+$/i.test(f.url.trim())
  const submit = async (e) => {
    e.preventDefault()
    if (!f.name.trim() || !f.url.trim() || linkBad) return
    try {
      await save(addPlace(item, f, new Date(), OWNER))
      showToast({ severity: 'success', title: 'Source added', body: 'Listed in Where to look, marked as yours.', durationMs: 5000 })
      close()
    } catch (err) { setError(String(err?.message ?? err)) }
  }
  return (
    <>
      <Button pzId="validate.sources.look.add" variant="add" icon={Plus} className="h-10 self-start px-4" aria-haspopup="dialog" onClick={() => setOpen(true)}>Add a source</Button>
      <Dialog open={open} onClose={close} pzId="validate.sources.look.dialog" width="max-w-[560px]"
        title="Add a source" description="A place you trust for this project. Kept as you write it, with your name and the date."
        close={<Button pzId="validate.sources.look.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={close} />}
        footer={(
          <div className="flex flex-wrap justify-end gap-2">
            <Button pzId="validate.sources.look.cancel" variant="tertiary" onClick={close}>Cancel</Button>
            <Button pzId="validate.sources.look.save" type="submit" form="add-place-form" variant="primary">Add source</Button>
          </div>
        )}>
        <form id="add-place-form" data-pz-id="validate.sources.look.form" className="flex flex-col gap-4" onSubmit={submit}>
          <TextField pzId="validate.sources.look.name" label="Name" required value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Example: National Physiotherapy Association" />
          <TextField pzId="validate.sources.look.link" label="Link" type="url" required value={f.url}
            error={linkBad ? 'The link must start with http:// or https://' : undefined}
            onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://" />
          <TextArea pzId="validate.sources.look.why" label="What it offers (optional)" rows={2} value={f.why}
            onChange={(e) => setF({ ...f, why: e.target.value })} />
          <TextField pzId="validate.sources.look.kind" label="Kind (optional)" hint="Such as Trade body or Research group." value={f.kind}
            onChange={(e) => setF({ ...f, kind: e.target.value })} />
          {error && <p role="alert" className="text-body text-error">{error}</p>}
        </form>
      </Dialog>
    </>
  )
}
