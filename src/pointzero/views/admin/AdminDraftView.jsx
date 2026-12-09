// src/pointzero/views/admin/AdminDraftView.jsx — /admin: the draft of the admin
// portal, to look at (user, 2026-12-09: "allow me to switch roles here (admin
// role) to view the draft of the admin portal"). It shows the mockup as it is,
// read only: nothing in it works yet, and nothing is built from it until the
// mockup is approved. Only someone signed in as admin sees it.

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FileWarning, Landmark, Lock, LogOut, RotateCcw } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { EmptyState } from '../../design/components/Misc.jsx'
import { useSession, isAdmin, signOut } from '../../core/session.js'
// A copy of docs/pointzero/mockups/admin-section.html, served as a static file
// (public/pointzero-drafts/): a mockup is not app code, so it stays out of the
// bundle and its design checks.
const DRAFT = '/pointzero-drafts/admin-section.html'

// Whether the draft is there (user, 2026-12-09: "blank"). A missing file is answered
// with the app's own page, which shows as a white box in a frame with no scripts,
// for example while the app is being rebuilt. So check first, and say so if it is not.
function useDraft() {
  const [state, setState] = useState('checking')
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let live = true
    fetch(DRAFT, { cache: 'no-store' })
      .then(async (r) => (r.ok && (await r.text()).includes('Admin section') ? 'ok' : 'missing'))
      .catch(() => 'missing')
      .then((next) => { if (live) setState(next) })
    return () => { live = false }
  }, [tries])
  return { state, retry: () => { setState('checking'); setTries((n) => n + 1) } }
}

export default function AdminDraftView() {
  const session = useSession()
  const navigate = useNavigate()
  const draft = useDraft()
  if (!isAdmin(session)) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-10 py-12" data-pz-id="admin.locked">
        <EmptyState icon={Lock} title="Only an admin sees the admin portal"
          action={(
            <div className="flex flex-wrap gap-3">
              <Button pzId="admin.locked.switch" variant="primary" icon={LogOut} onClick={() => signOut()}>Sign out and sign in as admin</Button>
              <Button pzId="admin.locked.back" variant="secondary" onClick={() => navigate('/ideas')}>Back to projects</Button>
            </div>
          )}>
          You are signed in as a member. On the sign-in page, choose Admin under Sign in as.
        </EmptyState>
      </div>
    )
  }
  return (
    <div className="flex w-full flex-col gap-5 px-10 py-8" data-pz-id="admin.draft">
      <header className="flex flex-wrap items-start justify-between gap-x-10 gap-y-3">
        <div className="flex max-w-[120ch] flex-col gap-1.5">
          <h1 className="flex items-center gap-3 text-h1 text-heading">
            <Landmark size={28} strokeWidth={1.5} className="shrink-0 text-title" aria-hidden="true" />
            Admin portal
            <Chip tone="provisional">Draft for review</Chip>
          </h1>
          <p className="text-body text-ink">
            The constitution, amendments, contexts, seats, the review queue and the decision log, as drafted from the build brief.
            This is the mockup, to look at: nothing here works yet, and none of it is built until you approve it.
          </p>
        </div>
        <Button pzId="admin.draft.back" variant="secondary" onClick={() => navigate('/ideas')}>Back to projects</Button>
      </header>
      {/* The mockup in a frame of its own, read only: no scripts, no links out, no
          forms. allow-same-origin only, never with allow-scripts: a frame with no
          origin at all shows blank in the app's built-in browser (user, 2026-12-09:
          "not loading"), and with scripts blocked nothing in it can use the origin. */}
      {draft.state === 'missing' ? (
        <EmptyState icon={FileWarning} title="The draft did not load"
          action={<Button pzId="admin.draft.retry" variant="secondary" icon={RotateCcw} onClick={draft.retry}>Try again</Button>}>
          The mockup file was not there just now, which happens while the app is being rebuilt. Try again in a moment.
        </EmptyState>
      ) : draft.state === 'ok' ? (
        <iframe title="Admin portal draft" src={DRAFT} sandbox="allow-same-origin" data-pz-id="admin.draft.frame"
          className="h-[calc(100dvh-14rem)] min-h-[32rem] w-full rounded-card border border-line bg-page" />
      ) : (
        <p role="status" className="text-body text-ink-soft">Loading the draft…</p>
      )}
    </div>
  )
}
