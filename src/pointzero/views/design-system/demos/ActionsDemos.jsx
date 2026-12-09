// src/pointzero/views/design-system/demos/ActionsDemos.jsx — live examples for the Actions group.
// Fake labels only. Hover and pressed are shown by forcing the state's classes,
// so every state is visible at once; the real buttons behave the same way.

import { useState } from 'react'
import { Plus, Trash2, Sparkles, Search, Save, ArrowUp, ChevronDown, Pencil, Copy } from 'lucide-react'
import Button from '../../../design/components/Button.jsx'
import { TextLink } from '../../../design/components/TextLink.jsx'
import { Stage, Cell } from '../Entry.jsx'

export function ButtonDemo() {
  const [busy, setBusy] = useState(false)
  const run = () => { setBusy(true); setTimeout(() => setBusy(false), 1200) }
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Variants">
        <div className="flex flex-wrap items-start gap-x-5 gap-y-6">
          <Cell caption="Primary"><Button pzId="ds.demo" data-pz-entity-id="button-primary" variant="primary" icon={Save}>Save changes</Button></Cell>
          <Cell caption="Secondary"><Button pzId="ds.demo" data-pz-entity-id="button-secondary" variant="secondary">Edit path</Button></Cell>
          <Cell caption="Tertiary, with icon"><Button pzId="ds.demo" data-pz-entity-id="button-tertiary" variant="tertiary" icon={Plus}>Add evidence</Button></Cell>
          <Cell caption="Destructive"><Button pzId="ds.demo" data-pz-entity-id="button-destructive" variant="destructive" icon={Trash2}>Delete</Button></Cell>
          <Cell caption="Agent .0"><Button pzId="ds.demo" data-pz-entity-id="button-agent" variant="agent" icon={Sparkles}>Draft with Agent .0</Button></Cell>
          <Cell caption="Icon only"><Button pzId="ds.demo" data-pz-entity-id="button-icon" variant="secondary" size="icon" aria-label="Search" title="Search"><Search size={16} strokeWidth={1.5} aria-hidden="true" /></Button></Cell>
          <Cell caption="Quiet, 24 px, for small tools"><Button pzId="ds.demo" data-pz-entity-id="button-quiet" variant="quiet" size="xs" icon={Copy}>Copy</Button></Cell>
        </div>
      </Stage>
      <Stage label="Inline: an action inside a sentence">
        <p className="max-w-[70ch] text-body text-ink">
          Two answers disagree about the booking window.{' '}
          <Button pzId="ds.demo" data-pz-entity-id="button-inline" variant="inline">Show the question</Button>
          {' '}it came from. It reads as a link but acts on this page, so it is a button.
        </p>
      </Stage>
      <Stage label="States of the primary button">
        <div className="flex flex-wrap items-start gap-x-5 gap-y-6">
          <Cell caption="Default"><Button pzId="ds.demo" data-pz-entity-id="state-default" variant="primary">Save changes</Button></Cell>
          <Cell caption="Hover"><Button pzId="ds.demo" data-pz-entity-id="state-hover" variant="primary" className="bg-action-hover! shadow-raised!">Save changes</Button></Cell>
          <Cell caption="Focus visible"><Button pzId="ds.demo" data-pz-entity-id="state-focus" variant="primary" className="outline-2 outline-offset-2 outline-focus">Save changes</Button></Cell>
          <Cell caption="Pressed"><Button pzId="ds.demo" data-pz-entity-id="state-pressed" variant="primary" className="bg-action-pressed! translate-y-px">Save changes</Button></Cell>
          <Cell caption="Disabled"><Button pzId="ds.demo" data-pz-entity-id="state-disabled" variant="primary" disabled>Save changes</Button></Cell>
          <Cell caption="Loading (select to try)"><Button pzId="ds.demo" data-pz-entity-id="state-loading" variant="primary" loading={busy} onClick={run}>{busy ? 'Saving' : 'Save changes'}</Button></Cell>
        </div>
      </Stage>
      <Stage label="Sizes and full width">
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-end gap-x-5 gap-y-6">
            <Cell caption="48 px, page call to action"><Button pzId="ds.demo" data-pz-entity-id="size-lg" variant="primary" size="lg">Start a project</Button></Cell>
            <Cell caption="40 px, inside a card or project"><Button pzId="ds.demo" data-pz-entity-id="size-inner" variant="secondary" size="inner">Edit path</Button></Cell>
            <Cell caption="32 px, dense rows"><Button pzId="ds.demo" data-pz-entity-id="size-sm" variant="secondary" size="sm" icon={Pencil}>Edit</Button></Cell>
          </div>
          <Cell caption="Full width, the last item on a narrow screen"><Button pzId="ds.demo" data-pz-entity-id="size-full" variant="primary" className="w-full max-w-sm">Record your decision</Button></Cell>
        </div>
      </Stage>
    </div>
  )
}

export function ButtonDo() {
  return <><Button pzId="ds.demo" data-pz-entity-id="do-save" variant="primary">Save answer</Button><Button pzId="ds.demo" data-pz-entity-id="do-cancel" variant="secondary">Cancel</Button></>
}
export function ButtonDont() {
  return <><Button pzId="ds.demo" data-pz-entity-id="dont-ok" variant="primary">OK</Button><Button pzId="ds.demo" data-pz-entity-id="dont-submit" variant="primary">Submit</Button></>
}

export function LinkDemo() {
  return (
    <Stage>
      <div className="flex flex-col gap-6">
        <Cell caption="Inline, in running text">
          <p className="max-w-[60ch] text-body text-ink">Each verdict names the number behind it. Read <TextLink pzId="ds.demo" data-pz-entity-id="link-inline" href="/help">how the score works</TextLink> before you decide.</p>
        </Cell>
        <Cell caption="Standalone, on its own line"><TextLink pzId="ds.demo" data-pz-entity-id="link-standalone" href="/help" look="standalone">Go to Help</TextLink></Cell>
        <Cell caption="External: opens a new tab and says so">
          <TextLink pzId="ds.demo" data-pz-entity-id="link-external" href="https://www.w3.org/WAI/WCAG22/quickref/">WCAG 2.2 quick reference</TextLink>
        </Cell>
        <Cell caption="Visited (external links only): turns Agent .0 magenta">
          <span className="inline-flex items-center gap-1 font-semibold text-agent underline underline-offset-4">A page you opened before</span>
        </Cell>
      </div>
    </Stage>
  )
}

export function AnchorDemo() {
  return (
    <Stage>
      <nav aria-label="On this page, example" className="flex flex-col gap-2">
        <p className="text-overline text-ink-soft">On this page</p>
        <TextLink pzId="ds.demo" data-pz-entity-id="anchor-1" href="/design-system#c-button">Button</TextLink>
        <TextLink pzId="ds.demo" data-pz-entity-id="anchor-2" href="/design-system#c-table">Table</TextLink>
        <TextLink pzId="ds.demo" data-pz-entity-id="anchor-3" href="/design-system#c-matrix">2D matrix</TextLink>
      </nav>
    </Stage>
  )
}

export function BackToTopDemo() {
  return (
    <Stage>
      <Cell caption="Bottom right, after one screen of scrolling. This page has a live one.">
        <Button pzId="ds.demo" data-pz-entity-id="top-demo" variant="secondary" size="inner" icon={ArrowUp} onClick={() => window.scrollTo({ top: 0 })}>Back to top</Button>
      </Cell>
    </Stage>
  )
}

/** Illustrations for page-only patterns: drawn, not interactive. */
export function SplitButtonPicture() {
  return (
    <Stage>
      <div aria-hidden="true" className="inline-flex">
        <span className="inline-flex h-10 items-center border border-action bg-action px-4 text-caption font-semibold text-page">Export PDF</span>
        <span className="inline-flex h-10 w-10 items-center justify-center border border-l-0 border-action bg-action text-page"><ChevronDown size={16} strokeWidth={1.5} /></span>
      </div>
      <p className="mt-3 text-caption font-normal text-ink-soft">The main action, plus a menu of close alternatives.</p>
    </Stage>
  )
}

export function FabPicture() {
  return (
    <Stage className="relative h-40">
      <span aria-hidden="true" className="absolute bottom-5 right-5 inline-flex h-14 w-14 items-center justify-center rounded-pill bg-action text-page shadow-raised"><Plus size={24} strokeWidth={1.5} /></span>
      <p className="max-w-[40ch] text-caption font-normal text-ink-soft">A round button floating over the page for the one main action. PointZero uses the Next best action bar instead.</p>
    </Stage>
  )
}
