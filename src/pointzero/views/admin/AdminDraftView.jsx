// src/pointzero/views/admin/AdminDraftView.jsx — /admin: the draft of the admin
// portal, to look at (user, 2026-12-09: "allow me to switch roles here (admin
// role) to view the draft of the admin portal"). It shows the mockup as it is,
// read only: nothing in it works yet, and nothing is built from it until the
// mockup is approved. Only someone signed in as admin sees it.

import { useNavigate } from 'react-router-dom'
import { Landmark, Lock, LogOut } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { EmptyState } from '../../design/components/Misc.jsx'
import { useSession, isAdmin, signOut } from '../../core/session.js'
// A copy of docs/pointzero/mockups/admin-section.html, served as a static file
// (public/pointzero-drafts/): a mockup is not app code, so it stays out of the
// bundle and its design checks.
const DRAFT = '/pointzero-drafts/admin-section.html'

export default function AdminDraftView() {
  const session = useSession()
  const navigate = useNavigate()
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
      {/* The mockup in a frame of its own, read only: no scripts, no links out. */}
      <iframe title="Admin portal draft" src={DRAFT} sandbox="" data-pz-id="admin.draft.frame"
        className="h-[calc(100dvh-14rem)] min-h-[32rem] w-full rounded-card border border-line bg-page" />
    </div>
  )
}
