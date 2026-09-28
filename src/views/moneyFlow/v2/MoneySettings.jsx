// src/views/moneyFlow/v2/MoneySettings.jsx
//
// Settings (user-requested, beyond spec §1). Tabbed: each section — Profile,
// Sections, Assumptions, Notifications, Data — lives on its own tab/page rather
// than one long scroll. Profile hosts the Household Profile panel (§2).

import { useRef, useState } from 'react'
import { Download, Upload, Trash2 } from 'lucide-react'
import { useStoreActions, useStoreSelector } from '../../../store/useStore.js'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import SectionHeader from '../../../components/moneyFlow/v2/SectionHeader.jsx'
import MoneyDial from '../../../components/moneyFlow/v2/MoneyDial.jsx'
import InfoTip from '../../../components/moneyFlow/v2/InfoTip.jsx'
import MoneyProfilePanel from '../../../components/moneyFlow/v2/MoneyProfilePanel.jsx'
import { OPTIONAL_SECTIONS, useEnabledSections, setSectionEnabled } from '../../../lib/money/sections.js'
import {
  useNotificationPrefs,
  NOTIF_CATEGORIES,
  CHANNEL_LABEL,
  FREQ_LABEL,
  toggleChannel,
  setFrequency,
  setQuietHours,
} from '../../../lib/money/notificationPrefs.js'

function channelChipCls(on) {
  return on
    ? 'rounded-full border border-[rgba(45,212,191,0.45)] bg-[rgba(45,212,191,0.16)] px-2.5 py-1 text-xs font-medium text-[#5eead4]'
    : 'rounded-full border border-[rgba(255,255,255,0.1)] bg-[rgba(255,255,255,0.03)] px-2.5 py-1 text-xs font-medium text-[rgba(255,255,255,0.5)] transition-colors hover:text-white'
}

const TABS = [
  { id: 'profile', label: 'Profile' },
  { id: 'sections', label: 'Sections' },
  { id: 'assumptions', label: 'Assumptions' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'data', label: 'Data' },
]

// Per-tab context so the user knows what each page is for and what to do.
const TAB_INTRO = {
  profile: {
    title: 'Household profile',
    desc: 'Tell Flow.AI who is in your household. Filing status and state drive the tax and take-home math, dependents add credits, and the cash buffer sets the floor Flow.AI protects when it works out what is safe to spend.',
  },
  sections: {
    title: 'Optional sections',
    desc: 'Turn extra Money Flow areas on or off. Anything you enable here shows up as a tab across the top of Money Flow.',
  },
  assumptions: {
    title: 'Planning assumptions',
    desc: 'Set the defaults Flow.AI uses for long-term projections. Tune your retirement age, expected return, and tax bracket to see how your outlook shifts.',
  },
  notifications: {
    title: 'Notifications',
    desc: 'Choose how Flow.AI reaches you. In-app alerts work right away. Telegram and email digests are configured under Connections.',
  },
  data: {
    title: 'Your data',
    desc: 'Everything stays on this device. Export a backup before big changes, import one to restore, or reset to start fresh. Nothing is sent to the cloud.',
  },
}

function Toggle({ on, onChange, label = 'Toggle this option' }) {
  return (
    <button aria-label={label}
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
        on ? 'bg-[rgba(45,212,191,0.5)]' : 'bg-[rgba(255,255,255,0.12)]'
      }`}
    >
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
    </button>
  )
}

function SectionsPanel() {
  const enabled = useEnabledSections()
  return (
    <MoneyCard padding="p-0">
      <div className="divide-y divide-[rgba(255,255,255,0.06)]">
        {OPTIONAL_SECTIONS.map((s) => (
          <div key={s.id} className="flex items-center justify-between gap-4 px-5 py-3.5">
            <div className="min-w-0">
              <p className="text-sm font-medium text-white">{s.label}</p>
              <p className="meta-text">{s.desc}</p>
            </div>
            <Toggle on={enabled.includes(s.id)} onChange={(v) => setSectionEnabled(s.id, v)} />
          </div>
        ))}
      </div>
    </MoneyCard>
  )
}

function AssumptionsPanel() {
  const a = useStoreSelector((s) => s.planAssumptions) || {}
  const { setPlanAssumptions } = useStoreActions()
  const retAge = a.expectedRetirementAge ?? 60
  const returnPct = a.expectedReturn ?? 7
  const taxBracket = a.expectedRetirementBracket ?? 22
  return (
    <div className="grid gap-6 sm:grid-cols-3">
      <MoneyCard>
        <div className="mb-2 flex items-center gap-1.5">
          <p className="meta-text">Retirement age</p>
          <InfoTip>The age you plan to stop working. Flow.AI uses it to project how many years your savings must keep growing and then support you.</InfoTip>
        </div>
        <MoneyDial value={retAge} onChange={(v) => setPlanAssumptions({ expectedRetirementAge: v })} min={50} max={75} prefix="" />
      </MoneyCard>
      <MoneyCard>
        <div className="mb-2 flex items-center gap-1.5">
          <p className="meta-text">Expected return</p>
          <InfoTip>The average yearly growth you assume for investments, before inflation. A diversified stock and bond mix has historically landed around 6 to 8 percent. Lower is more conservative.</InfoTip>
        </div>
        <MoneyDial value={returnPct} onChange={(v) => setPlanAssumptions({ expectedReturn: v })} min={0} max={15} step={0.5} prefix="" suffix="%" />
      </MoneyCard>
      <MoneyCard>
        <div className="mb-2 flex items-center gap-1.5">
          <p className="meta-text">Tax bracket</p>
          <InfoTip>Your marginal federal tax rate: the rate applied to your next dollar of income. Flow.AI uses it to weigh pre-tax vs Roth contributions and to estimate take-home on withdrawals.</InfoTip>
        </div>
        <MoneyDial value={taxBracket} onChange={(v) => setPlanAssumptions({ expectedRetirementBracket: v })} min={0} max={45} prefix="" suffix="%" />
      </MoneyCard>
    </div>
  )
}

function NotificationsPanel() {
  const prefs = useNotificationPrefs()
  return (
    <div className="space-y-4">
      <MoneyCard padding="p-0">
        <div className="divide-y divide-[rgba(255,255,255,0.06)]">
          {NOTIF_CATEGORIES.map((cat) => {
            const pref = prefs.categories[cat.id] || { channels: [], frequency: cat.freqs[0] }
            return (
              <div key={cat.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3.5">
                <p className="min-w-[150px] flex-1 text-sm font-medium text-white">{cat.label}</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {cat.channels.map((ch) => {
                    const on = (pref.channels || []).includes(ch)
                    return (
                      <button
                        key={ch}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleChannel(cat.id, ch)}
                        className={channelChipCls(on)}
                      >
                        {CHANNEL_LABEL[ch]}
                      </button>
                    )
                  })}
                </div>
                <select
                  value={pref.frequency || cat.freqs[0]}
                  onChange={(e) => setFrequency(cat.id, e.target.value)}
                  aria-label={`${cat.label} frequency`}
                  className="glass-input text-xs outline-none focus:border-[rgba(217,70,239,0.45)] [color-scheme:dark]"
                >
                  {cat.freqs.map((f) => (
                    <option key={f} value={f}>
                      {FREQ_LABEL[f]}
                    </option>
                  ))}
                </select>
              </div>
            )
          })}
        </div>
      </MoneyCard>

      <MoneyCard className="space-y-3">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-white">Quiet hours</p>
            <p className="meta-text leading-relaxed">
              In-app stays silent (badge only) and Telegram queues during these hours. Critical alerts (bills, large charges,
              bank reconnect) always come through.
            </p>
          </div>
          <Toggle on={prefs.quietHours.enabled} onChange={(v) => setQuietHours({ enabled: v })} />
        </div>
        {prefs.quietHours.enabled ? (
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm text-[rgba(255,255,255,0.7)]">
              From
              <input
                type="time"
                value={prefs.quietHours.start}
                onChange={(e) => setQuietHours({ start: e.target.value })}
                className="glass-input text-sm outline-none [color-scheme:dark]"
              />
            </label>
            <label className="flex items-center gap-2 text-sm text-[rgba(255,255,255,0.7)]">
              To
              <input
                type="time"
                value={prefs.quietHours.end}
                onChange={(e) => setQuietHours({ end: e.target.value })}
                className="glass-input text-sm outline-none [color-scheme:dark]"
              />
            </label>
          </div>
        ) : null}
      </MoneyCard>
    </div>
  )
}

const DATA_ACTIONS = [
  {
    id: 'export',
    icon: Download,
    title: 'Export backup',
    desc: 'Save a JSON snapshot of all your Money Flow data to your device. Keep it somewhere safe so you can restore it later.',
    cta: 'Export',
    danger: false,
  },
  {
    id: 'import',
    icon: Upload,
    title: 'Import',
    desc: 'Load a backup file you exported earlier. This replaces the data currently stored in this browser.',
    cta: 'Import file',
    danger: false,
  },
  {
    id: 'reset',
    icon: Trash2,
    title: 'Reset all data',
    desc: 'Permanently erase everything stored in this browser and start fresh. This cannot be undone, so export a backup first.',
    cta: 'Reset',
    danger: true,
  },
]

function DataPanel() {
  const { exportAllData, importAllData, resetAllData } = useStoreActions()
  const fileRef = useRef(null)
  const [msg, setMsg] = useState(null)

  const doExport = () => {
    try {
      const blob = new Blob([exportAllData()], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `flowmap-backup-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      setMsg({ tone: 'ok', text: 'Backup downloaded to your device.' })
    } catch {
      setMsg({ tone: 'err', text: 'Export failed — please try again.' })
    }
  }
  const onPickFile = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        importAllData(String(reader.result))
        setMsg({ tone: 'ok', text: 'Backup restored — reloading…' })
        setTimeout(() => window.location.reload(), 700)
      } catch (err) {
        setMsg({ tone: 'err', text: err?.message || 'Import failed — that file isn’t a valid backup.' })
      }
    }
    reader.readAsText(file)
    e.target.value = ''
  }
  const doReset = () => {
    if (!window.confirm('Erase all Money Flow data on this device and start fresh? This cannot be undone — export a backup first.')) return
    resetAllData()
    setMsg({ tone: 'ok', text: 'Data reset — reloading…' })
    setTimeout(() => window.location.reload(), 700)
  }
  const handlers = { export: doExport, import: () => fileRef.current?.click(), reset: doReset }

  return (
    <div className="space-y-4">
      <input ref={fileRef} type="file" accept="application/json,.json" onChange={onPickFile} className="hidden" />
      <div className="grid gap-4 sm:grid-cols-3">
        {DATA_ACTIONS.map(({ id, icon: Icon, title, desc, cta, danger }) => (
          <MoneyCard key={id} className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <Icon size={16} className={danger ? 'text-[#c14a5c]' : 'text-[#5eead4]'} aria-hidden="true" />
              <p className="text-sm font-medium text-white">{title}</p>
            </div>
            <p className="meta-text flex-1 leading-relaxed">{desc}</p>
            <button
              type="button"
              onClick={handlers[id]}
              className={
                danger
                  ? 'mt-1 self-start rounded-lg border border-[rgba(158,42,59,0.5)] bg-[rgba(158,42,59,0.12)] px-3 py-1.5 text-sm text-[#c14a5c] transition-colors hover:bg-[rgba(158,42,59,0.2)]'
                  : 'mt-1 self-start rounded-lg border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.04)] px-3 py-1.5 text-sm text-white transition-colors hover:border-[rgba(255,255,255,0.2)]'
              }
            >
              {cta}
            </button>
          </MoneyCard>
        ))}
      </div>
      {msg ? (
        <p className={`text-sm ${msg.tone === 'err' ? 'text-[#c14a5c]' : 'text-[#5eead4]'}`}>{msg.text}</p>
      ) : null}
      <p className="meta-text">Local-first · stored in your browser. Nothing is uploaded to the cloud.</p>
    </div>
  )
}

export default function MoneySettings() {
  const [tab, setTab] = useState('profile')

  return (
    <div className="space-y-6">
      <SectionHeader overline="Settings" title="Money Flow settings" subtitle="Sections, assumptions, and your data." />

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        {/* Fixed (sticky) vertical nav on the left; collapses to a scroll row on mobile. */}
        <nav className="shrink-0 lg:sticky lg:top-4 lg:w-52" role="tablist" aria-orientation="vertical">
          <div className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0">
            {TABS.map((t) => {
              const active = t.id === tab
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(t.id)}
                  className={`relative shrink-0 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[rgba(45,212,191,0.12)] text-white'
                      : 'text-[rgba(255,255,255,0.55)] hover:bg-[rgba(255,255,255,0.04)] hover:text-white'
                  }`}
                >
                  {active ? <span className="absolute inset-y-1.5 left-0 hidden w-0.5 rounded-full bg-[#2dd4bf] lg:block" /> : null}
                  {t.label}
                </button>
              )
            })}
          </div>
        </nav>

        <div role="tabpanel" className="min-w-0 max-w-3xl flex-1 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-white">{TAB_INTRO[tab].title}</h3>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[rgba(255,255,255,0.6)]">{TAB_INTRO[tab].desc}</p>
          </div>
          {tab === 'profile' ? <MoneyProfilePanel /> : null}
          {tab === 'sections' ? <SectionsPanel /> : null}
          {tab === 'assumptions' ? <AssumptionsPanel /> : null}
          {tab === 'notifications' ? <NotificationsPanel /> : null}
          {tab === 'data' ? <DataPanel /> : null}
        </div>
      </div>
    </div>
  )
}
