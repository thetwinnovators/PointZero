import { Settings as SettingsIcon } from 'lucide-react'
import WorkspaceRootsPanel from '../components/operator/WorkspaceRootsPanel.jsx'
import AutofixPolicyPanel from '../components/operator/AutofixPolicyPanel.jsx'
import DaemonStatusPill from '../components/DaemonStatusPill.jsx'
import PageShell from '../components/layout/PageShell.jsx'
import PageHeader from '../components/ui/PageHeader.jsx'

export default function OperatorSettings() {
  return (
    <PageShell maxWidth="narrow">
      <PageHeader
        icon={SettingsIcon}
        title="Operator Settings"
        subtitle="Configure workspace roots, approval policy, and other daemon controls."
      />
      <DaemonStatusPill feature="Operator" />

      <div className="flex flex-col gap-4">
        <WorkspaceRootsPanel />
        <AutofixPolicyPanel />
      </div>
    </PageShell>
  )
}
