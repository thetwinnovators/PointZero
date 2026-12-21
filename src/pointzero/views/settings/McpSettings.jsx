// src/pointzero/views/settings/McpSettings.jsx — the MCP connector in Settings
// (user, 2026-12-08: "Add the section for MCP"). It describes the simulated
// connector Claude uses to work in a project (core/claudeConnector.js): its
// address, the tools it offers and the least permission each one needs.
// Connecting happens per project, in Team, through an invited person's
// account. Each tool can be turned off here by hand (user, 2026-12-08), which
// only takes tools away. Nothing is served and nothing
// leaves this computer.

import { useEffect, useState } from 'react'
import { Plug, Info, RotateCcw } from 'lucide-react'
import { Section } from '../sprint/parts.jsx'
import { CONNECTOR, TOOLS, toolsOff, setToolOn, allToolsOn, subscribeToolsOff } from '../../core/claudeConnector.js'
import { roleLabel } from '../../core/team.js'
import { Checkbox } from '../../design/components/Field.jsx'
import Button from '../../design/components/Button.jsx'
import ClaudeMark from '../../ui/ClaudeMark.jsx'
import { protectClients, setProtectClients, subscribeProtect } from '../../core/claudeProtect.js'

export default function McpSettings() {
  // Each tool can be turned off by hand (user, 2026-12-08); a switch only takes a tool away.
  const [off, setOff] = useState(toolsOff)
  useEffect(() => subscribeToolsOff(setOff), [])
  const onCount = TOOLS.length - off.length
  // Client projects stay out of Claude's reach unless this is switched off.
  const [protect, setProtect] = useState(protectClients)
  useEffect(() => subscribeProtect(setProtect), [])
  return (
    <Section id="settings-mcp" title="MCP connector" icon={Plug}
      description="Lets Claude work in a project over the Model Context Protocol, through an invited person's account and only with what their permission allows.">
      <div data-pz-id="settings.mcp" className="flex flex-col gap-5">
        <p className="flex items-start gap-2 rounded-sm bg-tray px-4 py-3 text-body text-ink">
          <Info size={16} strokeWidth={1.75} className="mt-1 flex-shrink-0 text-primary" aria-hidden="true" />
          <span>This is a simulation. PointZero serves nothing at this address and nothing leaves this computer; connecting marks the account as Claude, through that person.</span>
        </p>

        <dl className="grid gap-x-8 gap-y-3 pg-sm:grid-cols-[auto_minmax(0,1fr)]">
          <dt className="text-caption font-normal text-ink-soft">Server name</dt>
          <dd className="font-data text-body text-ink">{CONNECTOR.name}</dd>
          <dt className="text-caption font-normal text-ink-soft">Address</dt>
          <dd className="font-data text-body text-ink">{CONNECTOR.url}</dd>
          <dt className="text-caption font-normal text-ink-soft">Transport</dt>
          <dd className="text-body text-ink">{CONNECTOR.transport}</dd>
          <dt className="text-caption font-normal text-ink-soft">Status</dt>
          <dd className="text-body text-ink">Simulated, not served</dd>
        </dl>

        <div data-pz-id="settings.mcp.protect.section" className="flex flex-col gap-2">
          <h3 className="text-body font-semibold text-heading">Client projects</h3>
          <Checkbox pzId="settings.mcp.protect" label="Protect client projects from Claude"
            description="Claude reads a client project only when Anonymize is on, and then only a masked copy, with names, emails and phone numbers hidden and no files. Applies to every client project."
            checked={protect} onChange={(e) => setProtectClients(e.target.checked)} />
        </div>

        <div className="flex flex-col gap-2">
          <h3 className="text-body font-semibold text-heading">Tools it offers</h3>
          <p className="text-caption font-normal text-ink-soft">Each tool needs at least the permission shown. Claude gets the tools the account&apos;s permission allows, minus any you turn off here or limit in Team, and never more. Turning a tool off applies to every project.</p>
          <div className="overflow-x-auto rounded-md border border-line">
            <table className="w-full border-collapse text-left">
              <thead className="bg-subtle">
                <tr>
                  <th scope="col" className="px-4 py-2 text-caption font-semibold text-heading">Tool</th>
                  <th scope="col" className="px-4 py-2 text-caption font-semibold text-heading">What it does</th>
                  <th scope="col" className="px-4 py-2 text-caption font-semibold text-heading">Needs</th>
                  <th scope="col" className="px-4 py-2 text-caption font-semibold text-heading">Claude may use</th>
                </tr>
              </thead>
              <tbody>
                {TOOLS.map((t) => {
                  const on = !off.includes(t.name)
                  return (
                    <tr key={t.name} className="border-t border-line" data-pz-id="settings.mcp.tool" data-pz-entity-id={t.name}>
                      <th scope="row" className="px-4 py-2 font-data text-caption font-normal text-ink">{t.name}</th>
                      <td className="px-4 py-2 text-caption font-normal text-ink">{t.does}</td>
                      <td className="whitespace-nowrap px-4 py-2 text-caption font-normal text-ink">{roleLabel(t.role)}</td>
                      <td className="whitespace-nowrap px-4 py-2">
                        <Checkbox pzId="settings.mcp.tool.allow" data-pz-entity-id={t.name} label={on ? 'On' : 'Off'}
                          aria-label={`Claude may use ${t.name}`} checked={on} onChange={(e) => setToolOn(t.name, e.target.checked)} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="text-caption font-normal text-ink-soft" aria-live="polite">
              {onCount === TOOLS.length ? `All ${TOOLS.length} tools are on.` : onCount === 0 ? 'Every tool is off, so Claude can do nothing in a project.' : `${onCount} of ${TOOLS.length} tools are on.`}
            </p>
            {off.length > 0 && <Button pzId="settings.mcp.tools.reset" variant="tertiary" size="sm" icon={RotateCcw} onClick={allToolsOn}>Turn every tool on</Button>}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <h3 className="flex items-center gap-2 text-body font-semibold text-heading"><ClaudeMark size={16} />How to connect Claude</h3>
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-body text-ink">
            <li>Open a project and choose Team.</li>
            <li>Invite the person whose account Claude will use, with the permission it should have.</li>
            <li>Under Connect Claude, pick that account and what Claude can do, then select Connect Claude.</li>
          </ol>
          <p className="text-caption font-normal text-ink-soft">The project then shows the person&apos;s name with the Claude icon, and every tool Claude calls is listed in the Project activities with its name.</p>
        </div>
      </div>
    </Section>
  )
}
