// src/pointzero/views/design-system/demos/OverlayDemos.jsx — examples for the Overlays group.
// Fake content only. Dialog, Popup, Popup tip and Tooltip are live; the
// Agent .0 panel and its command list are drawn as static replicas (the real
// ones need the app's state); the page-only patterns are pictures.

import { useRef, useState } from 'react'
import {
  X, Pencil, Trash2, Filter, FileDown, Settings as SettingsIcon, CircleHelp, Sparkles, ClipboardList,
  Send, Menu as MenuIcon, ChevronLeft, ChevronRight, Image as ImageIcon, LayoutGrid, FolderOpen, Settings2,
} from 'lucide-react'
import Button from '../../../design/components/Button.jsx'
import { Dialog } from '../../../design/components/Dialog.jsx'
import { TextField, Checkbox } from '../../../design/components/Field.jsx'
import { Popup, PopupTip } from '../../../design/components/Popup.jsx'
import { Tooltip } from '../../../design/components/Tooltip.jsx'
import { LogoMark } from '../../../design/components/Logo.jsx'
import { Stage, Cell } from '../Entry.jsx'

const NOTE = 'mt-3 text-caption font-normal text-ink-soft'

/* ── Dialog, confirmation dialog ────────────────────────────────────────── */

export function DialogDemo() {
  const [open, setOpen] = useState(null)
  const [name, setName] = useState('Bayside Physio bookings')
  const [said, setSaid] = useState('')
  const close = () => setOpen(null)
  const closeButton = <Button pzId="ds.demo" data-pz-entity-id="dialog-close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={close} />
  return (
    <Stage label="Live: open each one; Esc, Close or a click on the dimmed page closes it">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-6">
        <Cell caption="Dialog with a form and a footer"><Button pzId="ds.demo" data-pz-entity-id="dialog-open" variant="secondary" size="inner" icon={Pencil} onClick={() => setOpen('rename')}>Rename project</Button></Cell>
        <Cell caption="Confirmation before a destructive step"><Button pzId="ds.demo" data-pz-entity-id="confirm-open" variant="destructive" size="inner" icon={Trash2} onClick={() => setOpen('delete')}>Delete hypothesis</Button></Cell>
      </div>
      <p className="mt-4 text-caption font-normal text-ink-soft" aria-live="polite">{said}</p>

      <Dialog pzId="ds.demo" open={open === 'rename'} onClose={close} close={closeButton} title="Rename project" description="The new name shows on the project card and in every export."
        footer={<>
          <Button pzId="ds.demo" data-pz-entity-id="dialog-cancel" variant="secondary" size="inner" onClick={close}>Cancel</Button>
          <Button pzId="ds.demo" data-pz-entity-id="dialog-save" variant="primary" size="inner" disabled={!name.trim()} onClick={() => { setSaid(`Renamed to "${name.trim()}" in this example.`); close() }}>Save name</Button>
        </>}>
        <TextField pzId="ds.demo" data-pz-entity-id="dialog-name" label="Project name" value={name} onChange={(e) => setName(e.target.value)} counter={`${name.length} of 60`} maxLength={60}
          error={name.trim() ? null : 'Add a name, so the project can be found in Projects.'} />
      </Dialog>

      <Dialog pzId="ds.demo" open={open === 'delete'} onClose={close} close={closeButton} title="Delete this hypothesis?" width="max-w-[480px]"
        footer={<>
          <Button pzId="ds.demo" data-pz-entity-id="confirm-cancel" variant="secondary" size="inner" onClick={close}>Cancel</Button>
          <Button pzId="ds.demo" data-pz-entity-id="confirm-delete" variant="destructive" size="inner" icon={Trash2} onClick={() => { setSaid('Deleted in this example. Nothing was changed.'); close() }}>Delete</Button>
        </>}>
        <p className="text-body text-ink">&ldquo;Patients prefer text reminders&rdquo; and its 2 linked sources are removed from this project. The sources stay in the Information registry.</p>
      </Dialog>
    </Stage>
  )
}

/* ── Overlay ────────────────────────────────────────────────────────────── */

export function OverlayDemo() {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-col gap-4">
      <Stage label="As drawn">
        <div aria-hidden="true" className="relative h-52 overflow-hidden rounded-md bg-page shadow-card">
          <div className="flex flex-col gap-3 p-5">
            <span className="h-4 w-1/3 rounded-xs bg-subtle" />
            <span className="h-3 w-4/5 rounded-xs bg-subtle" />
            <span className="h-3 w-3/5 rounded-xs bg-subtle" />
            <span className="h-3 w-2/3 rounded-xs bg-subtle" />
          </div>
          <div className="absolute inset-0 flex items-center justify-center bg-ink/60 p-6">
            <div className="flex w-64 flex-col gap-2 rounded-xl border border-line bg-page p-4 shadow-raised">
              <span className="text-body font-semibold text-heading">A dialog</span>
              <span className="h-3 w-full rounded-xs bg-subtle" />
              <span className="h-3 w-2/3 rounded-xs bg-subtle" />
            </div>
          </div>
        </div>
        <p className={NOTE}>The page behind is dimmed to 60% ink and cannot be reached by pointer or keyboard while the dialog is open.</p>
      </Stage>
      <Stage label="Live">
        <Button pzId="ds.demo" data-pz-entity-id="overlay-open" variant="secondary" size="inner" onClick={() => setOpen(true)}>Show the overlay</Button>
        <Dialog pzId="ds.demo" open={open} onClose={() => setOpen(false)} title="The overlay is behind this dialog" description="Select the dimmed page or press Esc to close."
          close={<Button pzId="ds.demo" data-pz-entity-id="overlay-close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={() => setOpen(false)} />}>
          <p className="text-body text-ink">Nothing else on the page responds until this closes.</p>
        </Dialog>
      </Stage>
    </div>
  )
}

/* ── Popup ──────────────────────────────────────────────────────────────── */

const KINDS = [
  { id: 'interviews', label: 'Interviews' },
  { id: 'reports', label: 'Reports' },
  { id: 'surveys', label: 'Surveys' },
]

export function PopupDemo() {
  const filterBtn = useRef(null)
  const reportBtn = useRef(null)
  const [open, setOpen] = useState(null)
  const [kinds, setKinds] = useState(['interviews', 'reports'])
  const [said, setSaid] = useState('')
  const toggle = (k) => setKinds((o) => (o.includes(k) ? o.filter((x) => x !== k) : [...o, k]))
  return (
    <Stage label="Live: Esc closes and returns focus; a click outside closes">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <Cell caption="Opens below, from the start edge">
          <div className="relative">
            <Button ref={filterBtn} pzId="ds.demo" data-pz-entity-id="popup-filter" variant="secondary" size="inner" icon={Filter}
              aria-expanded={open === 'filter'} aria-controls="ds-popup-filter" onClick={() => setOpen((o) => (o === 'filter' ? null : 'filter'))}>
              Filter sources ({kinds.length})
            </Button>
            <Popup pzId="ds.demo" id="ds-popup-filter" open={open === 'filter'} onClose={() => setOpen(null)} anchorRef={filterBtn} label="Filter sources">
              <p className="text-label text-heading">Show these sources</p>
              <div className="flex flex-col gap-2">
                {KINDS.map((k) => <Checkbox key={k.id} pzId="ds.demo" data-pz-entity-id={`popup-kind-${k.id}`} label={k.label} checked={kinds.includes(k.id)} onChange={() => toggle(k.id)} />)}
              </div>
              <div className="flex gap-2">
                <Button pzId="ds.demo" data-pz-entity-id="popup-clear" variant="tertiary" size="sm" onClick={() => setKinds([])}>Clear all</Button>
              </div>
            </Popup>
          </div>
        </Cell>
        <Cell caption="Opens below, from the end edge">
          <div className="relative">
            <Button ref={reportBtn} pzId="ds.demo" data-pz-entity-id="popup-report" variant="secondary" size="inner" icon={FileDown}
              aria-expanded={open === 'report'} aria-controls="ds-popup-report" onClick={() => setOpen((o) => (o === 'report' ? null : 'report'))}>
              Project report
            </Button>
            <Popup pzId="ds.demo" id="ds-popup-report" open={open === 'report'} onClose={() => setOpen(null)} anchorRef={reportBtn} label="Project report" placement="bottom-end">
              <p className="text-label text-heading">Project report</p>
              <p className="text-caption font-normal text-ink">A PDF of the problem, the four pillars and your verdict. 12 pages.</p>
              <Button pzId="ds.demo" data-pz-entity-id="popup-download" variant="primary" size="sm" icon={FileDown} onClick={() => { setSaid('Nothing was downloaded: this is an example.'); setOpen(null); reportBtn.current?.focus() }}>Download PDF</Button>
            </Popup>
          </div>
        </Cell>
      </div>
      <p className="mt-4 text-caption font-normal text-ink-soft" aria-live="polite">{said}</p>
    </Stage>
  )
}

/* ── Popup tip ──────────────────────────────────────────────────────────── */

export function PopupTipDemo() {
  const draftBtn = useRef(null)
  const reviewBtn = useRef(null)
  const [tip, setTip] = useState(1)
  return (
    <Stage label="Live: a two-step first-run hint">
      <div className="flex min-h-56 flex-wrap items-start gap-x-6 gap-y-6">
        <div className="relative">
          <Button ref={draftBtn} pzId="ds.demo" data-pz-entity-id="tip-anchor-draft" variant="agent" size="inner" icon={Sparkles}>Draft with Agent .0</Button>
          <PopupTip pzId="ds.demo" open={tip === 1} anchorRef={draftBtn} onClose={() => setTip(0)} title="Agent .0 drafts, you decide" step={1} steps={2} onNext={() => setTip(2)}>
            Every draft waits for you to apply it. Nothing changes until you do.
          </PopupTip>
        </div>
        <div className="relative">
          <Button ref={reviewBtn} pzId="ds.demo" data-pz-entity-id="tip-anchor-review" variant="secondary" size="inner" icon={ClipboardList}>Review (2)</Button>
          <PopupTip pzId="ds.demo" open={tip === 2} anchorRef={reviewBtn} onClose={() => setTip(0)} title="Drafts wait here" step={2} steps={2}>
            Open Review to apply, edit or discard what Agent .0 drafted.
          </PopupTip>
        </div>
        <Button pzId="ds.demo" data-pz-entity-id="tip-restart" variant="tertiary" size="sm" className="ml-auto" disabled={tip !== 0} onClick={() => setTip(1)}>Show the tips again</Button>
      </div>
    </Stage>
  )
}

/* ── Tooltip ────────────────────────────────────────────────────────────── */

export function TooltipDemo() {
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Live: hover or Tab to each button; Esc hides the tooltip">
        <div className="flex flex-wrap items-center gap-3 pt-10">
          <Tooltip text="Help"><Button pzId="ds.demo" data-pz-entity-id="tooltip-help" variant="secondary" size="icon" aria-label="Help"><CircleHelp size={16} strokeWidth={1.5} aria-hidden="true" /></Button></Tooltip>
          <Tooltip text="Settings (G then S)"><Button pzId="ds.demo" data-pz-entity-id="tooltip-settings" variant="secondary" size="icon" aria-label="Settings"><SettingsIcon size={16} strokeWidth={1.5} aria-hidden="true" /></Button></Tooltip>
          <Tooltip text="Edit hypothesis"><Button pzId="ds.demo" data-pz-entity-id="tooltip-edit" variant="tertiary" size="icon" aria-label="Edit hypothesis"><Pencil size={16} strokeWidth={1.5} aria-hidden="true" /></Button></Tooltip>
          <Tooltip text="Delete hypothesis" placement="bottom"><Button pzId="ds.demo" data-pz-entity-id="tooltip-delete" variant="tertiary" size="icon" aria-label="Delete hypothesis"><Trash2 size={16} strokeWidth={1.5} aria-hidden="true" /></Button></Tooltip>
        </div>
      </Stage>
      <Stage label="Shown, as drawn">
        <div inert aria-hidden="true" className="flex flex-wrap items-start gap-x-16 gap-y-6 pt-10 pb-10">
          <Cell caption="Above (the default)"><Tooltip text="Settings (G then S)" forceOpen><Button pzId="ds.demo" data-pz-entity-id="tooltip-forced-top" variant="secondary" size="icon" aria-label="Settings"><SettingsIcon size={16} strokeWidth={1.5} aria-hidden="true" /></Button></Tooltip></Cell>
          <Cell caption="Below, near the top of a panel"><Tooltip text="Close Agent .0" placement="bottom" forceOpen><Button pzId="ds.demo" data-pz-entity-id="tooltip-forced-bottom" variant="tertiary" size="icon" aria-label="Close Agent .0"><X size={16} strokeWidth={1.5} aria-hidden="true" /></Button></Tooltip></Cell>
        </div>
      </Stage>
    </div>
  )
}

export function TooltipDo() {
  return <Tooltip text="Edit hypothesis" forceOpen><Button pzId="ds.demo" data-pz-entity-id="tooltip-do" variant="tertiary" size="icon" aria-label="Edit hypothesis" tabIndex={-1}><Pencil size={16} strokeWidth={1.5} aria-hidden="true" /></Button></Tooltip>
}
export function TooltipDont() {
  return <Tooltip text="Saves your answers and closes the form" forceOpen><Button pzId="ds.demo" data-pz-entity-id="tooltip-dont" variant="primary" size="sm" tabIndex={-1}>Save</Button></Tooltip>
}

/* ── Drawer menu (picture) ──────────────────────────────────────────────── */

function Phone({ children }) {
  return <div className="relative h-72 w-40 shrink-0 overflow-hidden rounded-xl border-4 border-heading bg-page">{children}</div>
}

export function DrawerPicture() {
  return (
    <Stage>
      <div aria-hidden="true" className="flex flex-wrap items-start gap-8">
        <Phone>
          <div className="flex h-10 items-center gap-2 bg-bar px-3 text-page"><MenuIcon size={16} strokeWidth={1.5} /><LogoMark size={16} tone="light" /></div>
          <div className="absolute inset-0 bg-ink/60" />
          <div className="absolute inset-y-0 left-0 flex w-28 flex-col gap-1 bg-page p-2 text-caption text-ink shadow-raised">
            <span className="flex items-center gap-1.5 rounded-sm bg-title px-2 py-1.5 font-semibold text-page"><LayoutGrid size={14} strokeWidth={1.5} />New</span>
            <span className="flex items-center gap-1.5 px-2 py-1.5"><FolderOpen size={14} strokeWidth={1.5} />Projects</span>
            <span className="flex items-center gap-1.5 px-2 py-1.5"><Settings2 size={14} strokeWidth={1.5} />Settings</span>
          </div>
        </Phone>
        <p className="max-w-[40ch] text-caption font-normal text-ink-soft">The navigation slides in from the side over a dimmed page, opened from a menu button. PointZero's top bar has two places, so it scrolls sideways on a phone instead.</p>
      </div>
    </Stage>
  )
}

/* ── Side sheet (static replica) ────────────────────────────────────────── */

export function SideSheetPicture() {
  return (
    <Stage>
      <div aria-hidden="true" className="grid h-80 overflow-hidden rounded-md shadow-card sm:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="hidden flex-col gap-3 bg-canvas p-5 sm:flex">
          <span className="h-4 w-1/2 rounded-xs bg-subtle" />
          <span className="h-24 rounded-card bg-page shadow-card" />
          <span className="h-24 rounded-card bg-page shadow-card" />
        </div>
        <div className="flex flex-col border-l border-line bg-page">
          <div className="flex items-end gap-1 border-b border-line px-3 pt-2">
            <span className="inline-flex h-10 items-center gap-1 border-b-4 border-copilot px-2 text-caption font-semibold text-heading">Ask Agent<LogoMark size={14} /></span>
            <span className="inline-flex h-10 items-center border-b-4 border-transparent px-2 text-caption font-semibold text-heading">Help</span>
            <span className="mb-2 ml-auto inline-flex h-6 w-6 items-center justify-center text-ink-soft"><X size={16} strokeWidth={1.5} /></span>
          </div>
          <div className="flex flex-1 flex-col gap-3 p-3">
            <span className="self-end rounded-md bg-primary-tint px-3 py-2 text-caption text-ink">Sharpen the problem statement</span>
            <div className="flex flex-col gap-2 rounded-card border border-line p-3">
              <span className="text-caption font-semibold text-heading">Draft</span>
              <span className="text-caption text-ink">Clinics with 2 to 10 staff lose about one booking a day to missed calls after hours.</span>
              <span className="flex gap-2 text-caption font-semibold"><span className="bg-action px-2 py-1 text-page">Apply</span><span className="border border-line-field px-2 py-1 text-heading">Discard</span></span>
            </div>
          </div>
          <div className="flex items-center gap-2 border-t border-line p-3">
            <span className="h-9 flex-1 border border-line-field px-2 py-2 text-caption text-ink-soft">Ask Agent .0</span>
            <span className="inline-flex h-9 w-9 items-center justify-center bg-action text-page"><Send size={16} strokeWidth={1.5} /></span>
          </div>
        </div>
      </div>
      <p className={NOTE}>A replica of the Agent .0 panel: beside the page from 1024 px (the page narrows instead of being covered), a drawer over the page below that. Esc closes it.</p>
    </Stage>
  )
}

/* ── Bottom sheet, Lightbox (pictures) ──────────────────────────────────── */

export function BottomSheetLightboxPicture() {
  return (
    <Stage>
      <div aria-hidden="true" className="flex flex-wrap items-start gap-10">
        <Cell caption="Bottom sheet: rises from the bottom of a phone">
          <Phone>
            <div className="flex flex-col gap-2 p-3"><span className="h-3 w-2/3 rounded-xs bg-subtle" /><span className="h-3 w-1/2 rounded-xs bg-subtle" /></div>
            <div className="absolute inset-0 bg-ink/60" />
            <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 rounded-t-xl bg-page p-3 shadow-raised">
              <span className="mx-auto h-1 w-10 rounded-pill bg-line-field" />
              <span className="text-caption font-semibold text-heading">Share project</span>
              <span className="h-3 w-full rounded-xs bg-subtle" />
              <span className="h-3 w-4/5 rounded-xs bg-subtle" />
            </div>
          </Phone>
        </Cell>
        <Cell caption="Lightbox: one image large, over a dark page">
          <div className="relative flex h-72 w-80 max-w-full items-center justify-center overflow-hidden rounded-md bg-ink/90">
            <span className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center text-page"><X size={16} strokeWidth={1.5} /></span>
            <span className="absolute left-2 inline-flex h-8 w-8 items-center justify-center text-page"><ChevronLeft size={20} strokeWidth={1.5} /></span>
            <span className="flex h-40 w-56 items-center justify-center bg-page/15 text-page"><ImageIcon size={32} strokeWidth={1.5} /></span>
            <span className="absolute right-2 inline-flex h-8 w-8 items-center justify-center text-page"><ChevronRight size={20} strokeWidth={1.5} /></span>
            <span className="absolute bottom-2 text-caption text-page">2 of 5</span>
          </div>
        </Cell>
      </div>
      <p className={NOTE}>Neither is offered as a component: PointZero runs on a desktop, and generated images open in the Agent .0 image viewer, which stays as it is.</p>
    </Stage>
  )
}

/* ── Command palette (static replica) ───────────────────────────────────── */

const COMMANDS = [
  ['/explain', 'the score and the verdict; or /explain stage 3'],
  ['/evidence', 'what would back a pillar, e.g. /evidence Viability'],
  ['/export', 'export the PDF'],
  ['/go', 'go to define, analyse, decide, build, projects, settings or help'],
]

export function CommandPalettePicture() {
  return (
    <Stage>
      <div aria-hidden="true" className="flex max-w-lg flex-col overflow-hidden rounded-md border border-line bg-page shadow-pop">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <LogoMark size={18} />
          <span className="flex-1 text-body text-ink">/e<span className="ml-px inline-block h-4 w-px translate-y-0.5 bg-ink" /></span>
          <kbd className="rounded-xs border border-line px-1.5 font-data text-caption text-ink-soft">Ctrl+K</kbd>
        </div>
        <div className="flex flex-col p-1.5">
          {COMMANDS.map(([cmd, hint], i) => (
            <span key={cmd} className={`flex flex-col rounded-sm px-3 py-2 ${i === 0 ? 'bg-primary-tint' : ''}`}>
              <span className="font-data text-body font-semibold text-heading">{cmd}</span>
              <span className="text-caption font-normal text-ink-soft">{hint}</span>
            </span>
          ))}
        </div>
      </div>
      <p className={NOTE}>A replica. Ctrl+K (Cmd+K on a Mac) opens Agent .0 on any page with the cursor in its box; typing / lists the commands, filtered as you type.</p>
    </Stage>
  )
}
