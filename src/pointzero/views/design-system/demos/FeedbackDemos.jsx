// src/pointzero/views/design-system/demos/FeedbackDemos.jsx — live examples
// for the Feedback group. Fake data only (a made-up physiotherapy clinic).

import { useState } from 'react'
import { CheckCircle2, AlertOctagon, X, Plus, Sparkles, Save, RotateCcw, FileSearch, ShieldAlert } from 'lucide-react'
import Button from '../../../design/components/Button.jsx'
import { TextLink } from '../../../design/components/TextLink.jsx'
import { InlineMessage, Banner } from '../../../design/components/InlineMessage.jsx'
import { ErrorState } from '../../../design/components/ErrorState.jsx'
import { Meter, UnitMeter, UnitMark, Skeleton, EmptyState, Segmented } from '../../../design/components/Misc.jsx'
import { Generating } from '../../../design/components/Generating.jsx'
import { showToast } from '../../../ui/toastStore.js'
import { Stage, Cell } from '../Entry.jsx'

/** A still copy of a toast, so its parts can be seen without waiting for one. */
function ToastPicture({ icon: Icon, tone, title, body, action }) {
  return (
    <div aria-hidden="true" className="flex w-full max-w-sm items-start gap-2.5 rounded-md border border-line bg-page px-4 py-3 shadow-pop">
      <Icon size={16} strokeWidth={1.5} className={`mt-0.5 shrink-0 ${tone}`} />
      <div className="min-w-0 flex-1">
        <p className="text-body font-medium text-ink">{title}</p>
        {body && <p className="mt-0.5 text-caption font-normal text-ink-soft">{body}</p>}
        {action && <p className="mt-1.5 text-caption text-primary underline underline-offset-2">{action}</p>}
      </div>
      <span className="mt-0.5 inline-flex h-6 w-6 items-center justify-center text-ink"><X size={16} strokeWidth={1.5} /></span>
    </div>
  )
}

export function SnackbarDemo() {
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Try the real one: it appears at the bottom of the screen">
        <div className="flex flex-wrap gap-3">
          <Button pzId="ds.demo" data-pz-entity-id="toast-success" variant="secondary" size="inner" icon={Save}
            onClick={() => showToast({ severity: 'success', title: 'Answer saved', body: 'Saved to Harbourline Physio, Define.' })}>Show a saved toast</Button>
          <Button pzId="ds.demo" data-pz-entity-id="toast-undo" variant="secondary" size="inner" icon={RotateCcw}
            onClick={() => showToast({ severity: 'info', title: 'Source removed', body: 'Clinic survey, March.', actions: [{ label: 'Undo', onClick: () => showToast({ severity: 'success', title: 'Source restored' }) }] })}>Show a toast with Undo</Button>
          <Button pzId="ds.demo" data-pz-entity-id="toast-error" variant="secondary" size="inner"
            onClick={() => showToast({ severity: 'error', title: 'Export did not finish', body: 'The file was too large. Leave out the appendix and try again.' })}>Show an error toast</Button>
        </div>
      </Stage>
      <Stage label="Its parts, held still">
        <div className="flex flex-col gap-4">
          <Cell caption="Success: says what was done and where"><ToastPicture icon={CheckCircle2} tone="text-build" title="Answer saved" body="Saved to Harbourline Physio, Define." /></Cell>
          <Cell caption="With an action: stays 12 seconds, so there is time to use it"><ToastPicture icon={CheckCircle2} tone="text-build" title="Source removed" body="Clinic survey, March." action="Undo" /></Cell>
          <Cell caption="Error: says how to fix it"><ToastPicture icon={AlertOctagon} tone="text-drop-accent" title="Export did not finish" body="The file was too large. Leave out the appendix and try again." /></Cell>
        </div>
      </Stage>
    </div>
  )
}

export function BannerDemo() {
  const [shown, setShown] = useState(true)
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Tones, across the top of a page">
        <div className="flex flex-col gap-4 overflow-hidden rounded-md border border-line bg-page">
          <Banner tone="neutral">Practice project with sample data. Try anything here; it is not real work, and you can delete it from Projects.</Banner>
          <Banner tone="info" title="Read only.">You were given view access to this project. Ask the owner for edit access to change it.</Banner>
          <Banner tone="warning" title="Two client facts disagree." action={<TextLink pzId="ds.demo" data-pz-entity-id="banner-review" href="/design-system#c-banner" look="standalone">Go to the conflicts</TextLink>}>Decide which one is right before you score.</Banner>
          <Banner tone="success" title="Proposal sent.">The client was emailed a link on 9 December.</Banner>
        </div>
      </Stage>
      <Stage label="Dismissible, and live after an action">
        {shown ? (
          <div className="overflow-hidden rounded-md border border-line bg-page">
            <Banner pzId="ds.demo" entityId="banner-error" tone="error" live title="Agent .0 is offline." onDismiss={() => setShown(false)}
              action={<Button pzId="ds.demo" data-pz-entity-id="banner-retry" variant="secondary" size="sm" icon={RotateCcw} onClick={() => { setShown(false); showToast({ severity: 'success', title: 'Agent .0 is back' }) }}>Try again</Button>}>
              Check your connection in Settings. Your own work still saves.
            </Banner>
          </div>
        ) : (
          <Button pzId="ds.demo" data-pz-entity-id="banner-again" variant="secondary" size="inner" onClick={() => setShown(true)}>Show the banner again</Button>
        )}
      </Stage>
    </div>
  )
}

export function InlineMessageDemo() {
  const [state, setState] = useState('idle')
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Four tones">
        <div className="flex max-w-2xl flex-col gap-3">
          <InlineMessage tone="success" title="Hypothesis supported">Four sources agree. It now counts toward the Desirability score.</InlineMessage>
          <InlineMessage tone="info" title="Scores update as you add evidence">Nothing to do now; this is how the numbers below are made.</InlineMessage>
          <InlineMessage tone="warning" title="Based on one source" action={<TextLink pzId="ds.demo" data-pz-entity-id="msg-add-source" href="/design-system#c-inline-message">Add a second source</TextLink>}>A second source would make this verdict firmer.</InlineMessage>
          <InlineMessage tone="error" title="The price is missing">Add a monthly price in Business so the revenue score can be worked out.</InlineMessage>
        </div>
      </Stage>
      <Stage label="After an action: the error is announced as an alert">
        <div className="flex max-w-2xl flex-col items-start gap-3">
          <div className="flex flex-wrap gap-3">
            <Button pzId="ds.demo" data-pz-entity-id="msg-save-bad" variant="secondary" size="inner" onClick={() => setState('error')}>Save without a price</Button>
            <Button pzId="ds.demo" data-pz-entity-id="msg-save-good" variant="secondary" size="inner" onClick={() => setState('success')}>Save with a price</Button>
          </div>
          {state === 'error' && <InlineMessage pzId="ds.demo" entityId="msg-error" tone="error" live title="Not saved: add a monthly price" onDismiss={() => setState('idle')}>Type a number in Monthly price, such as 49, then save again.</InlineMessage>}
          {state === 'success' && <InlineMessage pzId="ds.demo" entityId="msg-success" tone="success" live title="Saved" onDismiss={() => setState('idle')}>The revenue score now uses 49 a month.</InlineMessage>}
        </div>
      </Stage>
    </div>
  )
}

export function ProgressBarDemo() {
  return (
    <Stage label="Drawn as squares, never as a horizontal bar">
      <div className="flex flex-wrap items-start gap-x-10 gap-y-6">
        <Cell caption="Empty"><Meter value={0} label="Interviews done" valueText="None yet" /></Cell>
        <Cell caption="Part way, by tenths"><Meter value={0.4} label="Interviews done" valueText="40%" /></Cell>
        <Cell caption="Complete"><Meter value={1} label="Interviews done" valueText="All done" /></Cell>
        <Cell caption="Whole things: one square each"><Meter done={3} total={5} what="Pillar" label="Pillars scored" valueText="3 of 5 pillars" /></Cell>
      </div>
    </Stage>
  )
}

const KNOWN = [
  ['known-client', 'From the client'], ['known-client', 'From the client'], ['known-client', 'From the client'],
  ['known-public', 'Public source'], ['known-public', 'Public source'],
  ['assumed', 'Assumed'], ['assumed', 'Assumed'],
  ['unknown', 'Not known yet'], ['unknown', 'Not known yet'], ['unknown', 'Not known yet'],
  ['unavailable', 'Cannot find out'], ['unavailable', 'Cannot find out'],
].map(([state, what], i) => ({ key: i, state, title: `Fact ${i + 1}: ${what}` }))

const LEGEND = [['known-client', 'From the client'], ['known-public', 'Public source'], ['assumed', 'Assumed'], ['unknown', 'Not known yet'], ['unavailable', 'Cannot find out']]

export function StepProgressDemo() {
  return (
    <Stage label="One square per thing counted; shape and fill carry the state">
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end gap-x-10 gap-y-6">
          <Cell caption="Small, in a row"><UnitMeter units={KNOWN} label="Facts known" valueText="5 of 10 known, 2 assumed" pct={50} size="sm" /></Cell>
          <Cell caption="Medium, 6 by 2 on a card"><UnitMeter units={KNOWN} label="Facts known" valueText="5 of 10 known, 2 assumed" pct={50} size="md" cols={6} /></Cell>
          <Cell caption="Large"><UnitMeter units={KNOWN.slice(0, 6)} label="Facts known" valueText="5 of 6 known" pct={83} size="lg" /></Cell>
        </div>
        <ul aria-label="Legend" className="flex flex-wrap gap-x-5 gap-y-2">
          {LEGEND.map(([state, label]) => <li key={state} className="flex items-center gap-2 text-caption font-normal text-ink"><UnitMark state={state} />{label}</li>)}
        </ul>
      </div>
    </Stage>
  )
}

export function SpinnerDemo() {
  const [running, setRunning] = useState(false)
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Inside a button: the label stays">
        <div className="flex flex-wrap gap-5">
          <Cell caption="Loading"><Button pzId="ds.demo" data-pz-entity-id="spin-button" variant="primary" loading>Saving</Button></Cell>
          <Cell caption="Agent .0, loading"><Button pzId="ds.demo" data-pz-entity-id="spin-agent" variant="agent" loading>Drafting</Button></Cell>
        </div>
      </Stage>
      <Stage label="Generating: where the new content will appear">
        {running ? (
          <Generating
            label="Drafting hypotheses from Define"
            lines={3}
            action={<Button pzId="ds.demo" data-pz-entity-id="spin-stop" variant="secondary" size="sm" onClick={() => setRunning(false)}>Stop</Button>}
          />
        ) : (
          <div className="flex flex-col items-start gap-2">
            <Button pzId="ds.demo" data-pz-entity-id="spin-start" variant="agent" size="inner" icon={Sparkles} onClick={() => setRunning(true)}>Start an example</Button>
            <p className="text-caption font-normal text-ink-soft">It scrolls itself into view, so it waits for you here.</p>
          </div>
        )}
      </Stage>
    </div>
  )
}

export function SkeletonDemo() {
  const [state, setState] = useState('loading')
  return (
    <Stage>
      <div className="mb-4">
        <Segmented pzId="ds.demo" label="Skeleton example: state" value={state} onChange={setState} options={[{ value: 'loading', label: 'Loading' }, { value: 'loaded', label: 'Loaded' }]} />
      </div>
      <div className="max-w-md rounded-card bg-page p-5 shadow-card" aria-busy={state === 'loading'}>
        {state === 'loading' ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-11/12" />
            <Skeleton className="h-3 w-3/4" />
            <p className="sr-only" role="status">Loading the hypothesis</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-h4 text-heading">Clinics lose bookings after hours</p>
            <p className="text-body text-ink">Calls after 6 pm go to voicemail, and a third of callers do not call back the next day.</p>
          </div>
        )}
      </div>
    </Stage>
  )
}

export function EmptyStateDemo() {
  return (
    // In context: sections of a made-up project page, each with its heading.
    // The empty state's own title is an h2 (Misc.jsx), so the page section
    // after the last one keeps the outline in order.
    <Stage label="In a project page: the pictogram follows the way forward">
      <div className="flex flex-col gap-8 rounded-md border border-line bg-page p-6">
        <section className="flex flex-col gap-3">
          <h3 className="text-h4 text-heading">Sources</h3>
          <Cell caption="Add it here">
            <EmptyState title="No sources yet" action={<Button pzId="ds.demo" data-pz-entity-id="empty-add" variant="secondary" size="inner" icon={Plus}>Add a source</Button>}>Add a report, survey or interview note, and its facts join the Information registry.</EmptyState>
          </Cell>
        </section>
        <section className="flex flex-col gap-3">
          <h3 className="text-h4 text-heading">Hypotheses</h3>
          <Cell caption="Agent .0 can draft it">
            <EmptyState title="No hypotheses yet" action={<Button pzId="ds.demo" data-pz-entity-id="empty-draft" variant="agent" size="inner" icon={Sparkles}>Draft with Agent .0</Button>}>Agent .0 can draft three from what Define already says, for you to edit.</EmptyState>
          </Cell>
        </section>
        <section className="flex flex-col gap-3">
          <h3 className="text-h4 text-heading">Scores</h3>
          <Cell caption="It comes from another place first">
            <EmptyState title="Nothing to score yet" icon={FileSearch} action={<Button pzId="ds.demo" data-pz-entity-id="empty-go" variant="secondary" size="inner" to="/help">Go to Help</Button>}>Scores come from hypotheses with evidence. Help shows how to add both.</EmptyState>
          </Cell>
        </section>
        <section className="flex flex-col gap-2">
          <h3 className="text-h4 text-heading">Notes</h3>
          <p className="text-body text-ink">A section with content carries on in line with the empty states above it.</p>
        </section>
      </div>
    </Stage>
  )
}

export function ErrorStateDemo() {
  const [state, setState] = useState('error')
  function retry() {
    setState('retrying')
    setTimeout(() => setState('loaded'), 1200)
  }
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Select Try again">
        {state === 'loaded' ? (
          <div className="flex flex-col items-start gap-3">
            <InlineMessage tone="success" live title="Sources loaded">Six sources are back in the list.</InlineMessage>
            <Button pzId="ds.demo" data-pz-entity-id="error-reset" variant="secondary" size="sm" onClick={() => setState('error')}>Show the error again</Button>
          </div>
        ) : (
          <ErrorState pzId="ds.demo" entityId="error-sources" headingLevel={4} title="Sources did not load" onRetry={retry} retrying={state === 'retrying'} link={{ href: '/settings', label: 'Go to Settings' }}>
            PointZero could not reach its local server. Check that it is running, then try again.
          </ErrorState>
        )}
      </Stage>
      <Stage label="A different cause, a different fix">
        <ErrorState pzId="ds.demo" entityId="error-file" headingLevel={4} icon={ShieldAlert} title="This file was not read" onRetry={() => showToast({ severity: 'info', title: 'In a screen, this opens the file picker' })} retryLabel="Try another file">
          The PDF is password protected. Save a copy without the password and add that instead.
        </ErrorState>
      </Stage>
    </div>
  )
}
