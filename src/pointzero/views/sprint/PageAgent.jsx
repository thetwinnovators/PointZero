// src/pointzero/views/sprint/PageAgent.jsx — the page's one .0 button
// (user, 2026-12-09: "Never 2 .0 buttons on one page ... When the user
// clicks on the button then it will generate the contents for the page. If
// there [are] two separate actions ... show a dialog modal for the user to
// select which action they want .0 to take").
//
// Every .0 button on the page hands its action to the store
// (design/components/pageAgent.js). One action: the button is that action,
// under its own name and anchor. Several: the button says .0 and opens
// a dialog listing them. It sits at the far right of the page title's row; a
// page without a title shows it at the top right.

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { ChevronDown, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { PointIcon } from '../../design/components/Logo.jsx'
import { PageAgentContext, createPageAgentStore, setActivePageAgent } from '../../design/components/pageAgent.js'

const first = (slots) => slots.filter((s) => s.isConnected)
  .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))[0] ?? null

// The same action offered twice on a page (a panel's button and its empty
// state's, "Generate questions" and "Generate the questions") is listed once.
const sameAs = (label) => label.toLowerCase().replace(/\b(the|a|an|them|it|with agent \.0)\b/g, ' ').replace(/\s+/g, ' ').trim()
const unique = (actions) => {
  const seen = new Set()
  return actions.filter((a) => { const k = sameAs(a.label); if (seen.has(k)) return false; seen.add(k); return true })
}

// What the button says when it opens a choice (user, 2026-12-09: "make this
// more contextual"): the verb its actions share ("Draft with .0"), or the first
// action and how many more ("Fill from the brief and 1 more").
function summaryLabel(actions) {
  const labels = actions.map((a) => String(a.label ?? '').replace(/ with \.0$/, '').trim())
  const verbs = new Set(labels.map((l) => l.split(/\s+/)[0]?.toLowerCase()))
  if (verbs.size === 1 && labels[0]) return `${labels[0].split(/\s+/)[0]} with .0`
  return `${labels[0]} and ${labels.length - 1} more`
}

function PageAgentButton({ store }) {
  const { actions: all, slots } = useSyncExternalStore(store.subscribe, store.get)
  const actions = unique(all)
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  if (!actions.length) return null
  const run = (a, e) => {
    const { onClick, to } = a.latest.current ?? {}
    onClick?.(e)
    if (to) navigate(to)
  }
  const one = actions.length === 1 ? actions[0] : null
  const out = one ? (
    <Button agentInline pzId={one.pzId} data-pz-entity-id={one.entity} variant="agent" size="inner" icon={one.icon ?? PointIcon}
      loading={one.loading} disabled={one.disabled} title={one.title ?? undefined} onClick={(e) => run(one, e)}>{one.label}</Button>
  ) : (
    <>
      <Button agentInline pzId="page.agent" variant="agent" size="inner" icon={PointIcon} iconRight={ChevronDown}
        loading={actions.some((a) => a.loading)} aria-haspopup="dialog" // The agent is ".0"; its full name on hover (user, 2026-12-09).
        title={`Interactive Research Agent: ${actions.length} things it can do on this page`} onClick={() => setOpen(true)}>{summaryLabel(actions)}</Button>
      <Dialog open={open} pzId="page.agent.dialog" title="What should .0 do?" description="Pick what .0 does on this page." onClose={() => setOpen(false)}
        close={<Button pzId="page.agent.dialog.close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={() => setOpen(false)} />}>
        {/* The choices side by side, one row (user, 2026-12-09: "single row layout"). */}
        <ul className="flex flex-wrap gap-2">
          {actions.map((a) => (
            <li key={a.id} className="flex min-w-[12rem] flex-1 flex-col gap-1">
              {/* .0's own gradient, as on the page button (user, 2026-12-09: "use the magenta teal gradient"). */}
              <Button pzId={a.pzId} data-pz-entity-id={a.entity} variant="agent" size="inner" icon={a.icon ?? PointIcon}
                loading={a.loading} disabled={a.disabled} className="w-full" onClick={(e) => { setOpen(false); run(a, e) }}>{a.label.replace(/ with \.0$/, "")}</Button>
              {a.title && <p className="px-1 text-caption font-normal text-ink-soft">{a.title}</p>}
            </li>
          ))}
        </ul>
      </Dialog>
    </>
  )
  const slot = first(slots)
  return slot ? createPortal(out, slot) : <div className="mb-4 flex justify-end">{out}</div>
}

/** Gathers the .0 buttons of one page into one. */
export default function PageAgentProvider({ children }) {
  const store = useMemo(() => createPageAgentStore(), [])
  // The .0 chat can run what this page's .0 button runs.
  useEffect(() => setActivePageAgent(store), [store])
  return (
    <PageAgentContext.Provider value={store}>
      <PageAgentButton store={store} />
      {children}
    </PageAgentContext.Provider>
  )
}
