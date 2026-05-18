// src/views/Alerts.jsx
import { useEffect, useRef, useState } from 'react'
import { Bell, CheckCheck, Wifi, WifiOff, TestTube2, Info, CheckCircle, AlertTriangle, AlertCircle, Trash2, MoreHorizontal } from 'lucide-react'
import { useNavigate, Link } from 'react-router-dom'
import { useNotifications } from '../notifications/useNotifications.js'
import { resolveAlertDestination } from '../notifications/resolveAlertDestination.js'
import * as api from '../notifications/notificationsApi.js'

const TABS = ['alerts', 'delivery-log', 'channels', 'preferences', 'quiet-hours']
const TAB_LABELS = {
  alerts: 'Alerts', 'delivery-log': 'Delivery Log',
  channels: 'Channels', preferences: 'Preferences', 'quiet-hours': 'Quiet Hours',
}
const SEVERITY_ICON = {
  info:     { Icon: Info,          color: '#a5b4fc' },
  success:  { Icon: CheckCircle,   color: '#2dd4bf' },
  warning:  { Icon: AlertTriangle, color: '#fbbf24' },
  critical: { Icon: AlertCircle,   color: '#f87171' },
}
const STATUS_COLOR = {
  delivered: 'text-green-400', failed: 'text-red-400',
  pending: 'text-yellow-400', skipped_unconfigured: 'text-white/30', skipped_disabled: 'text-white/30',
}

function timeAgo(ms) {
  const diff = Date.now() - ms
  if (diff < 60_000) return 'just now'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

// ── Alerts tab ────────────────────────────────────────────────────────────────
function AlertsTab() {
  const navigate = useNavigate()
  const { alerts, loading, markRead, markAllRead, deleteAlert, refresh } = useNotifications({ pageVisible: true })
  const [filter, setFilter] = useState({ unreadOnly: false, severity: '' })

  function handleClick(alert) {
    markRead(alert.id)
    navigate(resolveAlertDestination(alert))
  }

  const filtered = alerts.filter((a) => {
    if (filter.unreadOnly && a.readAt) return false
    if (filter.severity && a.severity !== filter.severity) return false
    return true
  })

  return (
    <div>
      {/* Filter row */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <label className="flex items-center gap-1.5 text-xs text-white/60 cursor-pointer">
          <input type="checkbox" checked={filter.unreadOnly} onChange={(e) => setFilter((f) => ({ ...f, unreadOnly: e.target.checked }))} />
          Unread only
        </label>
        <select value={filter.severity} onChange={(e) => setFilter((f) => ({ ...f, severity: e.target.value }))}
          className="text-xs bg-white/[0.04] border border-white/10 rounded px-2 py-1 text-white/70">
          <option value="">All severities</option>
          {['info', 'success', 'warning', 'critical'].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <button onClick={() => markAllRead()} className="ml-auto flex items-center gap-1 text-xs text-white/40 hover:text-white/70">
          <CheckCheck size={12} /> Mark all read
        </button>
        <button onClick={() => refresh()} className="text-xs text-white/40 hover:text-white/70">Refresh</button>
      </div>

      {/* Alert rows */}
      {loading && <p className="text-xs text-white/30 py-8 text-center">Loading…</p>}
      {!loading && filtered.length === 0 && <p className="text-xs text-white/30 py-8 text-center">No alerts match your filters.</p>}
      <div className="space-y-1">
        {filtered.map((alert) => {
          const sev = SEVERITY_ICON[alert.severity] ?? SEVERITY_ICON.info
          const SevIcon = sev.Icon
          return (
            <div key={alert.id}
              className="group w-full text-left px-4 py-3 rounded-lg border border-white/[0.06] hover:bg-white/[0.03] transition-colors flex items-start gap-3">
              <SevIcon size={16} style={{ color: sev.color }} className="mt-0.5 flex-shrink-0" />
              <button onClick={() => handleClick(alert)} className="flex-1 min-w-0 text-left">
                <div className="flex items-center gap-2">
                  {!alert.readAt && <span className="w-2 h-2 rounded-full bg-teal-400 flex-shrink-0" />}
                  <p className="text-sm font-medium text-white/85">{alert.title}</p>
                  <span className="ml-auto text-[11px] text-white/30 flex-shrink-0">{timeAgo(alert.occurredAt)}</span>
                </div>
                {alert.body && <p className="text-xs text-white/50 mt-0.5">{alert.body}</p>}
                {alert.sourceType && <p className="text-[11px] text-white/25 mt-0.5">{alert.sourceType}{alert.sourceId ? ` / ${alert.sourceId}` : ''}</p>}
              </button>
              <button
                onClick={() => deleteAlert(alert.id)}
                className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded hover:bg-white/[0.06] mt-0.5 flex-shrink-0"
                title="Delete"
                style={{ color: 'rgba(255,255,255,0.3)' }}
              >
                <Trash2 size={13} />
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Delivery Log tab ──────────────────────────────────────────────────────────
function DeliveryLogTab() {
  const [page, setPage] = useState({ deliveries: [], hasMore: false, nextCursor: null })
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    setLoading(true)
    api.listDeliveries({ limit: 50 })
      .then(setPage)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  return (
    <div>
      {loading && <p className="text-xs text-white/30 py-8 text-center">Loading…</p>}
      {!loading && page.deliveries.length === 0 && (
        <p className="text-xs text-white/30 py-8 text-center">No delivery records yet.</p>
      )}
      <div className="space-y-1">
        {page.deliveries.map((d) => (
          <div key={d.id} className="px-4 py-2.5 rounded-lg border border-white/[0.06] flex items-center gap-3 text-xs">
            <span className={`uppercase font-mono text-[10px] px-1.5 py-0.5 rounded ${STATUS_COLOR[d.status] ?? 'text-white/40'} bg-white/[0.04]`}>
              {d.status.replace('skipped_', 'skip:')}
            </span>
            <span className="text-white/50 capitalize">{d.channelType.replace('_', ' ')}</span>
            <span className="text-white/30 ml-auto">{d.attemptedAt ? timeAgo(d.attemptedAt) : '—'}</span>
            {d.errorMessage && <span className="text-red-400/70 truncate max-w-[200px]">{d.errorMessage}</span>}
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Channels tab ──────────────────────────────────────────────────────────────
function ChannelsTab() {
  const [channels, setChannels]     = useState([])
  const [testing, setTesting]       = useState({})
  const [testResult, setTestResult] = useState({})
  const [saving, setSaving]         = useState({})
  // Email form
  const [emHost, setEmHost]       = useState('')
  const [emPort, setEmPort]       = useState('587')
  const [emUser, setEmUser]       = useState('')
  const [emPass, setEmPass]       = useState('')
  const [emFrom, setEmFrom]       = useState('')
  const [emTo,   setEmTo  ]       = useState('')

  useEffect(() => {
    api.getChannels().then(async ({ channels: chs }) => {
      // Backfill: if Telegram MCP is connected in localStorage but the daemon channel
      // is still 'unconfigured' (two stores were never synced), push the credentials now.
      const tgCh = chs.find((c) => c.channelType === 'telegram')
      if (tgCh && tgCh.connectionState !== 'connected') {
        try {
          const stored = JSON.parse(localStorage.getItem('fm_mcp_integrations') ?? '[]')
          const tgInteg = stored.find((i) => i.id === 'integ_telegram')
          if (tgInteg?.status === 'connected' && tgInteg.config?.token && tgInteg.config?.chatId) {
            await api.updateChannel('telegram', {
              enabled: true,
              config: { token: tgInteg.config.token, chatId: tgInteg.config.chatId },
            })
            const { channels: synced } = await api.getChannels()
            setChannels(synced)
            // Use synced list for the email pre-fill below
            chs = synced
          }
        } catch {}
      }
      setChannels(chs)
      // Pre-fill email if already configured
      const em = chs.find((c) => c.channelType === 'email')
      if (em?.config) {
        setEmHost(em.config.smtpHost ?? ''); setEmPort(String(em.config.smtpPort ?? 587))
        setEmUser(em.config.smtpUser ?? ''); setEmPass(em.config.smtpPass ?? '')
        setEmFrom(em.config.fromAddress ?? ''); setEmTo(em.config.toAddress ?? '')
      }
    }).catch(() => {})
  }, [])

  async function handleTest(type) {
    setTesting((t) => ({ ...t, [type]: true }))
    const res = await api.testChannel(type)
    setTestResult((r) => ({ ...r, [type]: res }))
    setTesting((t) => ({ ...t, [type]: false }))
  }

  async function saveEmail() {
    setSaving((s) => ({ ...s, email: true }))
    try {
      await api.updateChannel('email', {
        enabled: true,
        config: {
          smtpHost: emHost.trim(), smtpPort: Number(emPort) || 587,
          smtpUser: emUser.trim(), smtpPass: emPass.trim(),
          fromAddress: emFrom.trim(), toAddress: emTo.trim(),
        },
      })
      const { channels: fresh } = await api.getChannels()
      setChannels(fresh)
    } catch (err) { alert('Save failed: ' + err.message) }
    finally { setSaving((s) => ({ ...s, email: false })) }
  }

  const inputCls = 'w-full text-xs bg-white/[0.04] border border-white/10 rounded px-3 py-2 text-white/80 placeholder:text-white/30 outline-none focus:border-white/20'

  return (
    <div className="space-y-4">
      {channels.map((ch) => (
        <div key={ch.id} className="rounded-xl border border-white/10 p-4">
          {/* Channel header */}
          <div className="flex items-center gap-2 mb-3">
            {ch.connectionState === 'connected'
              ? <Wifi size={14} className="text-green-400" />
              : <WifiOff size={14} className="text-white/30" />}
            <span className="text-sm font-medium capitalize">{ch.channelType.replace('_', '-')}</span>
            <span className={`ml-auto text-xs px-2 py-0.5 rounded-full ${ch.connectionState === 'connected' ? 'bg-green-500/10 text-green-400' : 'bg-white/[0.04] text-white/30'}`}>
              {ch.connectionState}
            </span>
          </div>

          {/* Telegram — configured in Connections */}
          {ch.channelType === 'telegram' && ch.connectionState !== 'connected' && (
            <p className="text-xs text-white/40 mb-3">
              Set up your bot token and chat ID in{' '}
              <Link to="/connections/integ_telegram" className="text-white/60 underline underline-offset-2 hover:text-white/90 transition-colors">
                Connections →
              </Link>
            </p>
          )}

          {/* Email config form */}
          {ch.channelType === 'email' && (
            <div className="space-y-2 mb-3">
              <div className="grid grid-cols-2 gap-2">
                <input value={emHost} onChange={(e) => setEmHost(e.target.value)} placeholder="SMTP host (smtp.gmail.com)" className={inputCls} />
                <input value={emPort} onChange={(e) => setEmPort(e.target.value)} placeholder="Port (587)" className={inputCls} type="number" />
              </div>
              <input value={emUser} onChange={(e) => setEmUser(e.target.value)} placeholder="SMTP username (optional)" className={inputCls} />
              <input value={emPass} onChange={(e) => setEmPass(e.target.value)} placeholder="SMTP password (optional)" type="password" className={inputCls} />
              <input value={emFrom} onChange={(e) => setEmFrom(e.target.value)} placeholder="From address (alerts@example.com)" className={inputCls} />
              <input value={emTo}   onChange={(e) => setEmTo(e.target.value)}   placeholder="To address (me@example.com)"    className={inputCls} />
              <button onClick={saveEmail} disabled={!emHost || !emFrom || !emTo || saving.email}
                className="btn btn-primary text-xs px-4 py-1.5 disabled:opacity-40">
                {saving.email ? 'Saving…' : 'Save Email'}
              </button>
            </div>
          )}

          {/* Test button */}
          <div className="flex items-center gap-2">
            <button onClick={() => handleTest(ch.channelType)} disabled={testing[ch.channelType]}
              className="flex items-center gap-1 text-xs text-white/50 hover:text-white/80 transition-colors disabled:opacity-40">
              <TestTube2 size={12} />
              {testing[ch.channelType] ? 'Sending…' : 'Send test'}
            </button>
            {testResult[ch.channelType] && (
              <span className={`text-xs ${testResult[ch.channelType].ok ? 'text-green-400' : 'text-red-400'}`}>
                {testResult[ch.channelType].ok ? '✓ Sent' : `✗ ${testResult[ch.channelType].error}`}
              </span>
            )}
            {ch.lastTestAt && !testResult[ch.channelType] && (
              <span className="text-[11px] text-white/25 ml-auto">Last tested {timeAgo(ch.lastTestAt)}</span>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

// ── Preferences tab ───────────────────────────────────────────────────────────
function PreferencesTab() {
  const [prefs, setPrefs] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api.getPreferences().then(setPrefs).catch(() => {})
  }, [])

  async function togglePolicy(field) {
    if (!prefs) return
    const patch = { [field]: !prefs.policy[field] }
    setPrefs((p) => ({ ...p, policy: { ...p.policy, ...patch } }))
    await api.updatePolicy(patch).catch(() => {})
  }

  async function toggleEventPref(eventType, channel) {
    if (!prefs) return
    const existing = prefs.eventPreferences.find((ep) => ep.eventType === eventType)
    const current = existing?.[channel] ?? (channel === 'inAppEnabled')
    const patch = { eventType, [channel]: !current }
    setPrefs((p) => {
      const updated = p.eventPreferences.map((ep) =>
        ep.eventType === eventType ? { ...ep, [channel]: !current } : ep
      )
      if (!updated.find((ep) => ep.eventType === eventType)) {
        updated.push({ eventType, inAppEnabled: true, telegramEnabled: false, [channel]: !current })
      }
      return { ...p, eventPreferences: updated }
    })
    await api.upsertEventPreference(patch).catch(() => {})
  }

  if (!prefs) return <p className="text-xs text-white/30 py-8 text-center">Loading…</p>

  const eventTypes = [...new Set([
    ...prefs.eventPreferences.map((ep) => ep.eventType),
    'task_completed', 'task_failed', 'approval_needed', 'approval_overdue',
    'daemon_offline', 'daemon_degraded', 'task_started',
    'calendar_reminder', 'market_alert', 'billing_alert', 'content_ready', 'digest_ready',
  ])]

  return (
    <div className="space-y-6">
      {/* Global policy */}
      <div>
        <h3 className="text-xs font-semibold uppercase text-white/40 mb-3">Global Policy</h3>
        <div className="space-y-2">
          {[
            ['inAppEnabled',    'In-app alerts'],
            ['telegramEnabled', 'Telegram delivery'],
            ['emailEnabled',    'Email delivery'],
          ].map(([field, label]) => (
            <label key={field} className="flex items-center justify-between py-2">
              <span className="text-sm text-white/70">{label}</span>
              <button
                onClick={() => togglePolicy(field)}
                className={`w-9 h-5 rounded-full transition-colors ${prefs.policy[field] ? 'bg-teal-500' : 'bg-white/10'}`}
              >
                <span className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform mx-0.5 ${prefs.policy[field] ? 'translate-x-4' : 'translate-x-0'}`} />
              </button>
            </label>
          ))}
        </div>
      </div>

      {/* Event matrix */}
      <div>
        <h3 className="text-xs font-semibold uppercase text-white/40 mb-3">Event Preferences</h3>
        <div className="rounded-xl border border-white/10 overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-white/[0.06]">
                <th className="text-left px-4 py-2 text-white/40 font-normal">Event</th>
                <th className="px-3 py-2 text-white/40 font-normal">In-app</th>
                <th className="px-3 py-2 text-white/40 font-normal">Telegram</th>
                <th className="px-3 py-2 text-white/40 font-normal">Email</th>
              </tr>
            </thead>
            <tbody>
              {eventTypes.map((et) => {
                const ep = prefs.eventPreferences.find((p) => p.eventType === et)
                const inApp    = ep?.inAppEnabled    ?? true
                const telegram = ep?.telegramEnabled ?? false
                const email    = ep?.emailEnabled    ?? false
                return (
                  <tr key={et} className="border-b border-white/[0.04] last:border-0">
                    <td className="px-4 py-2.5 text-white/65 font-mono">{et}</td>
                    <td className="px-3 py-2.5 text-center">
                      <input type="checkbox" checked={inApp} onChange={() => toggleEventPref(et, 'inAppEnabled')} className="accent-teal-500" />
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <input type="checkbox" checked={telegram} onChange={() => toggleEventPref(et, 'telegramEnabled')} className="accent-teal-500" />
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <input type="checkbox" checked={email} onChange={() => toggleEventPref(et, 'emailEnabled')} className="accent-teal-500" />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

// ── Quiet Hours tab ───────────────────────────────────────────────────────────
function QuietHoursTab() {
  const [policy, setPolicy]   = useState(null)
  const [saving, setSaving]   = useState(false)
  const [saved,  setSaved]    = useState(false)

  useEffect(() => {
    api.getPreferences().then(({ policy: p }) => setPolicy(p)).catch(() => {})
  }, [])

  async function handleSave() {
    if (!policy) return
    setSaving(true)
    try {
      await api.updatePolicy({
        quietHoursStart:  policy.quietHoursStart  || null,
        quietHoursEnd:    policy.quietHoursEnd    || null,
        quietHoursTimezone: policy.quietHoursTimezone || null,
        allowCriticalDuringQuietHours: policy.allowCriticalDuringQuietHours,
      })
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    } catch (err) { alert('Save failed: ' + err.message) }
    finally { setSaving(false) }
  }

  function update(key, value) {
    setPolicy((p) => ({ ...p, [key]: value }))
  }

  if (!policy) return <p className="text-xs text-white/30 py-8 text-center">Loading…</p>

  const inputCls = 'bg-white/[0.04] border border-white/10 rounded px-3 py-2 text-xs text-white/80 outline-none focus:border-white/20'
  const isEnabled = Boolean(policy.quietHoursStart && policy.quietHoursEnd)

  return (
    <div className="space-y-6 max-w-md">
      <div>
        <p className="text-xs text-white/40 mb-4">
          External channels (Telegram, email) are suppressed during quiet hours.
          In-app alerts are still recorded. Critical events can bypass this if enabled below.
        </p>

        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <label className="text-sm text-white/70 w-20">Start</label>
            <input
              type="time"
              value={policy.quietHoursStart ?? ''}
              onChange={(e) => update('quietHoursStart', e.target.value || null)}
              className={inputCls}
            />
          </div>
          <div className="flex items-center gap-3">
            <label className="text-sm text-white/70 w-20">End</label>
            <input
              type="time"
              value={policy.quietHoursEnd ?? ''}
              onChange={(e) => update('quietHoursEnd', e.target.value || null)}
              className={inputCls}
            />
          </div>
          <div className="flex items-center gap-3">
            <label className="text-sm text-white/70 w-20">Timezone</label>
            <select
              value={policy.quietHoursTimezone ?? 'UTC'}
              onChange={(e) => update('quietHoursTimezone', e.target.value)}
              className={`${inputCls} w-56`}
            >
              {[
                'UTC',
                'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
                'America/Sao_Paulo', 'America/Toronto', 'America/Vancouver',
                'Europe/London', 'Europe/Dublin', 'Europe/Paris', 'Europe/Berlin',
                'Europe/Amsterdam', 'Europe/Rome', 'Europe/Madrid', 'Europe/Moscow',
                'Africa/Johannesburg', 'Africa/Lagos', 'Africa/Cairo',
                'Asia/Dubai', 'Asia/Kolkata', 'Asia/Dhaka', 'Asia/Bangkok',
                'Asia/Singapore', 'Asia/Shanghai', 'Asia/Tokyo', 'Asia/Seoul',
                'Australia/Sydney', 'Australia/Melbourne', 'Pacific/Auckland', 'Pacific/Honolulu',
              ].map((tz) => <option key={tz} value={tz}>{tz}</option>)}
            </select>
          </div>
        </div>
      </div>

      <label className="flex items-center justify-between py-2">
        <div>
          <span className="text-sm text-white/70">Allow critical alerts during quiet hours</span>
          <p className="text-[11px] text-white/30 mt-0.5">
            Critical severity events will still be sent via all enabled channels.
          </p>
        </div>
        <button
          onClick={() => update('allowCriticalDuringQuietHours', !policy.allowCriticalDuringQuietHours)}
          className={`w-9 h-5 rounded-full transition-colors flex-shrink-0 ${policy.allowCriticalDuringQuietHours ? 'bg-teal-500' : 'bg-white/10'}`}
        >
          <span className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform mx-0.5 ${policy.allowCriticalDuringQuietHours ? 'translate-x-4' : 'translate-x-0'}`} />
        </button>
      </label>

      {isEnabled && (
        <p className="text-xs text-teal-400/70">
          Quiet hours active: {policy.quietHoursStart} – {policy.quietHoursEnd}
          {policy.quietHoursTimezone ? ` (${policy.quietHoursTimezone})` : ''}
        </p>
      )}

      <div className="flex items-center gap-3">
        <button
          onClick={handleSave}
          disabled={saving}
          className="px-4 py-1.5 rounded-lg text-xs font-medium bg-teal-500/15 border border-teal-500/30 text-teal-300 hover:bg-teal-500/25 disabled:opacity-40 transition-colors"
        >
          {saving ? 'Saving…' : 'Save quiet hours'}
        </button>
        {saved && <span className="text-xs text-green-400">✓ Saved</span>}
        {isEnabled && (
          <button
            onClick={() => { update('quietHoursStart', null); update('quietHoursEnd', null) }}
            className="text-xs text-white/30 hover:text-white/60 transition-colors ml-auto"
          >
            Clear
          </button>
        )}
      </div>
    </div>
  )
}

// ── Meatball menu ─────────────────────────────────────────────────────────────
function AlertsMenu({ onSelect }) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef(null)
  const menuRef = useRef(null)

  useEffect(() => {
    if (!open) return
    function onDown(e) {
      if (!menuRef.current?.contains(e.target) && !btnRef.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const items = TABS.map((t) => ({ id: t, label: TAB_LABELS[t] }))

  return (
    <div className="relative mb-px pb-1">
      <button
        ref={btnRef}
        onClick={() => setOpen((v) => !v)}
        className={`p-1.5 rounded-md transition-colors hover:bg-white/[0.06] ${open ? 'bg-white/[0.06]' : ''}`}
        style={{ color: 'rgba(255,255,255,0.4)' }}
        title="Quick navigation"
      >
        <MoreHorizontal size={15} />
      </button>

      {open && (
        <div
          ref={menuRef}
          className="absolute right-0 top-full mt-1 rounded-xl overflow-hidden z-50"
          style={{
            background: '#0b0e1a',
            border: '1px solid rgba(255,255,255,0.10)',
            boxShadow: '0 16px 40px rgba(0,0,0,0.6)',
            minWidth: 160,
          }}
        >
          {items.map(({ id, label }) => (
            <button
              key={id}
              onClick={() => { onSelect(id); setOpen(false) }}
              className="w-full text-left px-4 py-2.5 text-[13px] transition-colors hover:bg-white/[0.05]"
              style={{ color: 'rgba(255,255,255,0.65)' }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Page shell ────────────────────────────────────────────────────────────────
export default function Alerts() {
  const [tab, setTab] = useState(() =>
    localStorage.getItem('fm_alerts_tab') ?? 'alerts'
  )

  function selectTab(t) {
    setTab(t)
    localStorage.setItem('fm_alerts_tab', t)
  }

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <Bell size={18} className="text-teal-400" />
        <h1 className="text-lg font-semibold">Alerts &amp; Messaging</h1>
      </div>

      {/* Tab bar + meatball menu */}
      <div className="flex items-end mb-6 border-b border-white/[0.06]">
        <div className="flex gap-1 flex-1">
          {TABS.map((t) => (
            <button key={t} onClick={() => selectTab(t)}
              className={`px-4 py-2 text-sm transition-colors rounded-t-lg -mb-px border-b-2 ${
                tab === t
                  ? 'text-white border-teal-400'
                  : 'text-white/40 border-transparent hover:text-white/70'
              }`}>
              {TAB_LABELS[t]}
            </button>
          ))}
        </div>
        <AlertsMenu onSelect={selectTab} />
      </div>

      {tab === 'alerts'       && <AlertsTab />}
      {tab === 'delivery-log' && <DeliveryLogTab />}
      {tab === 'channels'     && <ChannelsTab />}
      {tab === 'preferences'  && <PreferencesTab />}
      {tab === 'quiet-hours'  && <QuietHoursTab />}
    </div>
  )
}
