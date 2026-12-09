// src/pointzero/views/help/HelpView.jsx — the Help page (Copilot update AW-6).
//
// The same Help as the Copilot window's Help tab (HelpBrowser.jsx), with room
// to read: search, the controls on the page you came from, and topics you open
// one at a time. Generated from the app manifest, the source Copilot answers
// from, so help and Copilot cannot disagree.

import { useSearchParams } from 'react-router-dom'
import { TechFrame, DataChip } from '../../design/components/Frame.jsx'
import { manifest, version } from '../../manifest/index.js'
import HelpBrowser from './HelpBrowser.jsx'
import { TextLink } from '../../design/components/TextLink.jsx'
import { Card } from '../../design/components/Misc.jsx'

export default function HelpView() {
  const [params] = useSearchParams()
  return (
    <TechFrame>
      <div className="mx-auto flex max-w-[720px] flex-col gap-5 px-6 py-10">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 text-heading">Help</h1>
          <p className="text-body text-ink">Everything PointZero can do, from the same guide Agent .0 answers from. Help is also in the Agent .0 window, beside Agent .0.</p>
          <p className="text-body text-ink">Designing or building a screen? <TextLink pzId="help.library" href="/design-system">Open the component library</TextLink> to see every part PointZero is built from.</p>
          <div className="flex flex-wrap gap-1.5 pt-1" aria-label="The app guide">
            <DataChip label="guide" title="The app guide's version: a hash of every entry">{version}</DataChip>
            <DataChip label="controls">{manifest.components.length}</DataChip>
            <DataChip label="terms">{manifest.concepts.length}</DataChip>
            <DataChip label="Agent .0 actions">{manifest.actions.length}</DataChip>
          </div>
        </div>
        <Card className="p-4">
          <HelpBrowser initialQuery={params.get('q') ?? ''} />
        </Card>
      </div>
    </TechFrame>
  )
}
