import { Settings as SettingsIcon } from 'lucide-react'
import WorkspaceRootsPanel from '../components/operator/WorkspaceRootsPanel.jsx'
import DaemonStatusPill from '../components/DaemonStatusPill.jsx'
import PageShell from '../components/layout/PageShell.jsx'

export default function OperatorSettings() {
  return (
    <PageShell maxWidth="narrow">
      <div className="flex items-center gap-3 mb-1">
        <SettingsIcon size={18} className="text-[color:var(--color-text-tertiary)]" />
        <h1 className="text-xl font-semibold tracking-tight">Operator Settings</h1>
      </div>
      <p className="text-[13px] text-white/45 mb-4">
        Configure workspace roots, approval policy, and other daemon controls.
      </p>
      <DaemonStatusPill feature="Operator" />

      <div className="flex flex-col gap-4">
        <WorkspaceRootsPanel />
      </div>
    </PageShell>
  )
}
