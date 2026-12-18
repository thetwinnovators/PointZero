// src/pointzero/views/client/AddResearch.jsx — Add research on Research
// sources (user, 2026-12-10: "a button here for users to upload (this will
// send the files to the Files page) their research, enter it manually or point
// zero can do a web research for the user").
//
//  - Upload files: chosen here, then Upload documents opens with them waiting
//    for the choice of what .0 may do with each (uploadHandoff.js).
//  - Enter it manually: what you found, the hypothesis it backs, where it came
//    from. Kept as you wrote it (core/sourceSearch.js addResearch).
//  - .0 searches the web: SearchConfirm shows the searches that will leave this
//    computer, with the privacy notice, before anything is sent.

import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, Globe, PenLine, Plus, Upload, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { TextField, TextArea, SelectField } from '../../design/components/Field.jsx'
import { RadioGroup } from '../../design/components/RadioGroup.jsx'
import { PointIcon } from '../../design/components/Logo.jsx'
import { listAttachments } from '../../core/api.js'
import { register, isPending, hypothesisRefs } from '../../core/hypotheses.js'
import { addResearch, currentSearches } from '../../core/sourceSearch.js'
import { OWNER } from '../../core/team.js'
import { showToast } from '../../ui/toastStore.js'
import { handOffUploads } from '../sprint/uploadHandoff.js'

export const PRIVACY_NOTICE = 'Only the searches leave this computer, to the search engines your search service uses. The client\'s name is never in them, and nothing else from the project is sent.'

const clip = (v, n) => { const t = String(v ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t }

/** One of the three ways in: an icon, what it does, and what happens next. */
function Choice({ pzId, icon: Icon, title, children, onClick, disabled = false }) {
  return (
    <Button pzId={pzId} variant="secondary" disabled={disabled} onClick={onClick}
      className="h-auto! w-full items-start! justify-start! gap-4! whitespace-normal! px-4! py-4! text-left">
      <Icon size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
      <span className="flex min-w-0 flex-col gap-1">
        <span className="text-body font-semibold text-heading">{title}</span>
        <span className="text-caption font-normal text-ink-soft">{children}</span>
      </span>
    </Button>
  )
}

/** The project's file names, for "Where it came from". */
function useFileNames(id, open) {
  const [names, setNames] = useState([])
  useEffect(() => {
    if (!open) return undefined
    let live = true
    listAttachments(id).then((r) => { if (live) setNames((r?.attachments ?? []).map((a) => a?.name).filter(Boolean)) }).catch(() => {})
    return () => { live = false }
  }, [id, open])
  return names
}

const BLANK = { claim: '', backs: '', direction: 'supports', source: '', url: '', date: '' }

function ManualForm({ item, save, onDone, onBack, files }) {
  const [f, setF] = useState(BLANK)
  const [error, setError] = useState(null)
  const refs = hypothesisRefs(item)
  const open = register(item).filter((h) => !isPending(h))
  const linkBad = f.source === '__link' && f.url.trim() !== '' && !/^https?:\/\/\S+$/i.test(f.url.trim())
  const submit = async (e) => {
    e.preventDefault()
    if (!f.claim.trim() || linkBad) return
    try {
      await save(addResearch(item, {
        claim: f.claim, backs: f.backs || null, direction: f.direction, date: f.date || null,
        file: f.source && f.source !== '__link' ? f.source : null, url: f.source === '__link' ? f.url : null,
      }, new Date(), OWNER))
      showToast({ severity: 'success', title: 'Research added', body: 'Listed under Research you added. To raise a hypothesis\'s confidence, set where it came from in the hypothesis.', durationMs: 7000 })
      onDone()
    } catch (err) { setError(String(err?.message ?? err)) }
  }
  return (
    <form id="add-research-form" data-pz-id="validate.sources.add.form" className="flex flex-col gap-4" onSubmit={submit}>
      <div><Button pzId="validate.sources.add.back" variant="tertiary" size="sm" icon={ArrowLeft} onClick={onBack}>Other ways to add research</Button></div>
      <TextArea pzId="validate.sources.add.claim" label="What you found, with the figure" hint="Write the result, not the activity." required rows={3}
        value={f.claim} onChange={(e) => setF({ ...f, claim: e.target.value })}
        placeholder="Example: 62% of small practices still book by phone (2025 national survey)." />
      <SelectField pzId="validate.sources.add.backs" label="The hypothesis it backs (optional)" value={f.backs} onChange={(e) => setF({ ...f, backs: e.target.value })}
        options={[{ value: '', label: 'None, it is general research' }, ...open.map((h) => ({ value: h.id, label: `${refs.get(h.id) ?? ''}: ${clip(h.statement, 90)}` }))]} />
      {f.backs && (
        <RadioGroup pzId="validate.sources.add.direction" legend="What it does to the hypothesis" inline value={f.direction} onChange={(v) => setF({ ...f, direction: v })}
          options={[{ value: 'supports', label: 'Supports it' }, { value: 'weakens', label: 'Weakens it' }]} />
      )}
      <div className="grid gap-4 pg-md:grid-cols-2">
        <SelectField pzId="validate.sources.add.source" label="Where it came from" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}
          options={[{ value: '', label: 'Choose a project file or a link' }, ...files.map((n) => ({ value: n, label: n })), { value: '__link', label: 'A link' }]} />
        <TextField pzId="validate.sources.add.date" label="Date of the research" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
      </div>
      {f.source === '__link' && (
        <TextField pzId="validate.sources.add.link" label="Link" type="url" error={linkBad ? 'The link must start with http:// or https://' : undefined}
          value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://" />
      )}
      {error && <p role="alert" className="text-body text-error">{error}</p>}
    </form>
  )
}

/**
 * The header's Add research button and its dialog.
 * `web` is useSourceResearch's state; `save(next)` saves the whole project.
 */
export default function AddResearch({ item, save, web }) {
  const [open, setOpen] = useState(false)
  const [view, setView] = useState('choose')
  const [, setParams] = useSearchParams()
  const picker = useRef(null)
  const files = useFileNames(item.id, open && view === 'manual')
  const close = () => { setOpen(false); setView('choose') }
  const hasSearches = currentSearches(item).list.length > 0

  const uploaded = (e) => {
    const list = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (!list.length) return
    handOffUploads(list)
    close()
    setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', 'frame'); n.set('part', 'files'); n.delete('file'); return n })
  }

  return (
    <>
      <Button pzId="validate.sources.add" variant="secondary" icon={Plus} aria-haspopup="dialog" onClick={() => setOpen(true)}>Add research</Button>
      <input ref={picker} type="file" multiple hidden data-pz-id="validate.sources.add.picker" onChange={uploaded} />
      <Dialog open={open} onClose={close} pzId="validate.sources.add.dialog" width="max-w-[640px]"
        title={view === 'manual' ? 'Enter what you found' : 'Add research'}
        description={view === 'manual' ? 'Kept as you write it, with your name and the date.' : 'Research you add is a lead until you check it.'}
        close={<Button pzId="validate.sources.add.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={close} />}
        footer={view === 'manual' ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button pzId="validate.sources.add.cancel" variant="tertiary" onClick={close}>Cancel</Button>
            <Button pzId="validate.sources.add.save" type="submit" form="add-research-form" variant="primary">Add research</Button>
          </div>
        ) : null}>
        {view === 'manual' ? (
          <ManualForm item={item} save={save} files={files} onDone={close} onBack={() => setView('choose')} />
        ) : (
          <div className="flex flex-col gap-3" data-pz-id="validate.sources.add.choices">
            <Choice pzId="validate.sources.add.upload" icon={Upload} title="Upload files" onClick={() => picker.current?.click()}>
              Reports, survey results or interview notes. They go to Upload documents, where you choose what .0 may do with each.
            </Choice>
            <Choice pzId="validate.sources.add.manual" icon={PenLine} title="Enter it manually" onClick={() => setView('manual')}>
              Write what you found, the hypothesis it backs and where it came from.
            </Choice>
            <Choice pzId="validate.sources.add.web" icon={PointIcon} title="Let .0 search the web" disabled={!hasSearches || web.searching}
              onClick={() => { close(); web.setConfirming(true) }}>
              {hasSearches ? 'Runs the searches on this page through your search service and lists the pages it finds. You see the searches before anything is sent.' : 'There are no searches yet: add the industry in Define, or an open hypothesis.'}
            </Choice>
          </div>
        )}
      </Dialog>
    </>
  )
}

/** Before .0 searches: the searches that will be sent, and the privacy notice. */
export function SearchConfirm({ item, web }) {
  const { list } = currentSearches(item)
  const close = () => web.setConfirming(false)
  return (
    <Dialog open={web.confirming} onClose={close} pzId="validate.sources.web.dialog" width="max-w-[640px]"
      title="Search the web with these searches?"
      description={`.0 sends ${list.length === 1 ? 'this search' : `these ${list.length} searches`} to your search service, then lists the pages it finds on this page.`}
      close={<Button pzId="validate.sources.web.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={close} />}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button pzId="validate.sources.web.cancel" variant="tertiary" onClick={close}>Cancel</Button>
          <Button pzId="validate.sources.web.go" variant="primary" icon={Globe} disabled={!list.length} onClick={web.search}>Search the web</Button>
        </div>
      }>
      <div className="flex flex-col gap-4">
        <ul className="flex flex-col gap-2" data-pz-id="validate.sources.web.list">
          {list.map((r) => (
            <li key={r.query}><code className="block break-words rounded-xs border border-line bg-tray px-3 py-2 font-sans text-body text-heading">{r.query}</code></li>
          ))}
        </ul>
        <p className="text-caption font-normal text-ink-soft"><span className="font-semibold text-ink">Privacy: </span>{PRIVACY_NOTICE}</p>
      </div>
    </Dialog>
  )
}
