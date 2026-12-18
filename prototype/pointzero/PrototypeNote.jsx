// prototype/pointzero/PrototypeNote.jsx — says what is simulated in the prototype.
// A small card at the bottom left, folded to a tab once read. It offers the
// sample request (the one .0's answers were recorded for) and a reset.

import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { FlaskConical, X } from 'lucide-react'
import Button from '../../src/pointzero/design/components/Button.jsx'
import { resetPrototype } from './fakeServer.js'

const SAMPLE = {
  name: 'Bike shop bookings',
  text: 'Independent bike repair shops lose bookings because customers cannot see free repair slots online and have to phone during opening hours, when mechanics are busy at the bench.',
}
const OPEN_KEY = 'pointzero.prototype.note'

/** Type into a field the app controls, so it sees the change. */
function setValue(el, value) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
function fillSample() {
  const name = [...document.querySelectorAll('input')].find((i) => i.labels?.[0]?.textContent?.startsWith('Project name'))
  const text = [...document.querySelectorAll('textarea')].find((t) => t.placeholder?.startsWith('Example:'))
  if (name) setValue(name, SAMPLE.name)
  if (text) { setValue(text, SAMPLE.text); text.focus() }
}

export default function PrototypeNote() {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(() => sessionStorage.getItem(OPEN_KEY) !== 'closed')
  const [confirming, setConfirming] = useState(false)
  const toggle = (v) => { setOpen(v); sessionStorage.setItem(OPEN_KEY, v ? 'open' : 'closed') }
  // The sample request goes into the Home composer, once it is on the page (not on sign-in).
  const [onHome, setOnHome] = useState(false)
  useEffect(() => {
    const check = () => setOnHome(pathname === '/' && !!document.querySelector('textarea[placeholder^="Example:"]'))
    check()
    const t = setInterval(check, 800)
    return () => clearInterval(t)
  }, [pathname])

  if (!open) {
    return (
      <button type="button" onClick={() => toggle(true)}
        className="fixed bottom-4 left-4 z-50 inline-flex items-center gap-2 rounded-pill border border-line bg-page px-3 py-1.5 text-caption font-semibold text-ink shadow-raised hover:border-action">
        <FlaskConical size={16} aria-hidden="true" /> Prototype
      </button>
    )
  }
  return (
    <section aria-label="About this prototype"
      style={{ width: 320 }} className="fixed bottom-4 left-4 z-50 rounded-md border border-line bg-page p-4 text-caption font-normal text-ink shadow-raised">
      <div className="mb-2 flex items-start justify-between gap-2">
        <h2 className="inline-flex items-center gap-2 text-body font-semibold text-ink"><FlaskConical size={18} aria-hidden="true" /> Prototype</h2>
        <button type="button" aria-label="Fold this note" onClick={() => toggle(false)} className="text-ink-soft hover:text-ink"><X size={18} /></button>
      </div>
      <p>The real PointZero app in one file. Nothing leaves this page.</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-soft">
        <li>.0 plays back answers recorded from a real run on the local model, for the sample requests.</li>
        <li>Web research returns sample results.</li>
        <li>The PDF report is a premade sample.</li>
        <li>Projects are kept in this browser.</li>
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        {onHome && <Button pzId="prototype.sample" variant="primary" size="sm" onClick={fillSample}>Fill in the sample request</Button>}
        {!confirming && <Button pzId="prototype.reset" variant="secondary" size="sm" onClick={() => setConfirming(true)}>Start over</Button>}
        {confirming && (
          <>
            <Button pzId="prototype.reset.confirm" variant="primary" size="sm" onClick={() => { resetPrototype(); window.location.hash = '#/'; window.location.reload() }}>Delete my changes</Button>
            <Button pzId="prototype.reset.cancel" variant="secondary" size="sm" onClick={() => setConfirming(false)}>Cancel</Button>
          </>
        )}
      </div>
    </section>
  )
}
