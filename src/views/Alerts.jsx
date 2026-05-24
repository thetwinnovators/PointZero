// src/views/Alerts.jsx
import { useEffect, useRef, useState } from 'react'
import {
  Bell, CheckCheck, Check, Wifi, WifiOff, TestTube2,
  Info, CheckCircle, AlertTriangle, AlertCircle, Trash2,
  Settings, Newspaper, BookOpen, SlidersHorizontal, Moon,
  ChevronDown, ChevronRight,
} from 'lucide-react'
import { useNavigate, Link, useSearchParams } from 'react-router-dom'
import { useNotifications } from '../notifications/useNotifications.js'
import { resolveAlertDestination } from '../notifications/resolveAlertDestination.js'
import * as api from '../notifications/notificationsApi.js'
import { showToast } from '../notifications/toastStore.js'
import { useStore, allBriefsSorted, unreadBriefCount } from '../store/useStore.js'
import BriefModal from '../components/briefs/BriefModal.jsx'

// ── Constants ────────────────────────────────────────────────────────────────
const CONTENT_TABS  = ['alerts', 'briefs', 'delivery-log', 'preferences', 'quiet-hours']
const SETTINGS_TABS = ['channels']

const TAB_LABELS = {
  alerts: 'Alerts', briefs: 'Briefs', 'delivery-log': 'Delivery Log',
  channels: 'Channels', preferences: 'Preferences', 'quiet-hours': 'Quiet Hours',
}

const SETTINGS_ITEMS = [
  { id: 'channels', label: 'Channels', Icon: Wifi, desc: 'Telegram & email delivery' },
]

const TAB_ICONS = {
  preferences:   SlidersHorizontal,
  'quiet-hours': Moon,
}

const SEVERITY_ICON = {
  info:     { Icon: Info,          color: '#a5b4fc' },
  success:  { Icon: CheckCircle,   color: '#2dd4bf' },
  warning:  { Icon: AlertTriangle, color: '#fbbf24' },
  critical: { Icon: AlertCircle,   color: '#f87171' },
}

const STATUS_COLOR = {
  delivered:            'text-green-400',
  failed:               'text-red-400',
  pending:              'text-yellow-400',
  skipped_unconfigured: 'text-white/30',
  skipped_disabled:     'text-white/30',
}

function timeAgo(ms) {
  const diff = Date.now() - ms
  if (diff < 60_000)     return 'just now'
  if (diff < 3_600_000)  return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

// ── Alerts tab ───────────────────────────────────────────────────────────────
function AlertsTab() {
  const navigate = useNavigate()
  const { alerts, loading, daemonOnline, markRead, markAllRead, deleteAlert, refresh } =
    useNotifications({ pageVisible: true })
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
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <label className="flex items-center gap-1.5 text-xs text-white/60 cursor-pointer">
          <input
            type="checkbox"
            checked={filter.unreadOnly}
            onChange={(e) => setFilter((f) => ({ ...f, unreadOnly: e.target.checked }))}
          />
          Unread only
        </label>
        <select
          value={filter.severity}
          onChange={(e) => setFilter((f) => ({ ...f, severity: e.target.value }))}
          className="text-xs bg-white/[0.04] border border-white/10 rounded px-2 py-1 text-white/70"
        >
          <option value="">All severities</option>
          {['info', 'success', 'warning', 'critical'].map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <button
          onClick={() => markAllRead()}
          className="ml-auto flex items-center gap-1 text-xs text-white/40 hover:text-white/70"
        >
          <CheckCheck size={12} /> Mark all read
        </button>
        <button onClick={() => refresh()} className="text-xs text-white/40 hover:text-white/70">
          Refresh
        </button>
      </div>

      {loading && <p className="text-xs text-white/30 py-8 text-center">Loading…</p>}
      {!loading && !daemonOnline && (
        <p className="text-xs text-white/30 py-8 text-center">Daemon offline — alerts unavailable.</p>
      )}
      {!loading && daemonOnline && alerts.length === 0 && (
        <div className="py-16 flex flex-col items-center gap-3 text-center">
          <Bell size={28} className="text-white/15"/>
          <div className="text-body">No alerts yet</div>
          <div className="text-caption max-w-sm">
            FlowAgent surfaces workflow runs, risk events, and digests here.
            Want them delivered when the app is closed?
          </div>
          <Link to="/alerts?tab=channels" className="btn-secondary mt-2">
            Set up Telegram or email →
          </Link>
        </div>
      )}
      {!loading && daemonOnline && alerts.length > 0 && filtered.length === 0 && (
        <p className="text-xs text-white/30 py-8 text-center">No alerts match your filters.</p>
      )}
      <div className="space-y-1">
        {filtered.map((alert) => {
          const sev     = SEVERITY_ICON[alert.severity] ?? SEVERITY_ICON.info
          const SevIcon = sev.Icon

          // Strip generic daemon prefixes ("Task completed: X" → "X") for alerts
          // that predate the entity_title field — matches tray + toast behaviour.
          const _stripped = !alert.entityTitle && alert.title
            ? alert.title.replace(/^(?:Task (?:completed|failed|started)|Workflow (?:completed|failed)|Approval needed):\s*/i, '').trim()
            : null
          const displayTitle   = alert.entityTitle ?? (_stripped && _stripped !== alert.title ? _stripped : alert.title)
          const showEventLabel = displayTitle !== alert.title
          const bodyText       = alert.resultSummary ?? alert.body
          const sourceLabel    = alert.sourceLabel ?? alert.sourceType
          const durationLabel  = alert.durationMs != null
            ? `${(alert.durationMs / 1000).toFixed(1).replace(/\.0$/, '')}s`
            : null

          return (
            <div
              key={alert.id}
              className="group w-full text-left px-4 py-3 rounded-lg border border-white/[0.06] hover:bg-white/[0.03] transition-colors flex items-start gap-3"
            >
              <SevIcon size={16} style={{ color: sev.color }} className="mt-0.5 flex-shrink-0" />
              <button onClick={() => handleClick(alert)} className="flex-1 min-w-0 text-left">
                <div className="flex items-center gap-2">
                  {!alert.readAt && <span className="w-2 h-2 rounded-full bg-teal-400 flex-shrink-0" />}
                  <div className="flex-1 min-w-0">
                    {showEventLabel && (
                      <p className="text-[11px] text-white/40 leading-tight">{alert.title}</p>
                    )}
                    <p className="text-sm font-medium text-white/85 truncate">{displayTitle}</p>
                  </div>
                  <span className="ml-auto text-[11px] text-white/30 flex-shrink-0">
                    {timeAgo(alert.occurredAt)}
                  </span>
                </div>
                {(bodyText || durationLabel) && (
                  <p className="text-xs text-white/50 mt-0.5">
                    {bodyText}{durationLabel && bodyText ? ` • ${durationLabel}` : durationLabel}
                  </p>
                )}
                {sourceLabel && (
                  <p className="text-[11px] text-white/25 mt-0.5">
                    {sourceLabel}{alert.sourceId ? ` / ${alert.sourceId}` : ''}
                  </p>
                )}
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

// ── Briefs tab ───────────────────────────────────────────────────────────────
function BriefRow({ brief, onOpen, onDelete }) {
  const isUnread = brief.readAt == null
  const isNews   = brief.type === 'news_digest'

  return (
    <div
      className="group flex items-start gap-4 p-4 rounded-xl transition-colors cursor-pointer"
      style={{
        background: 'rgba(255,255,255,0.02)',
        border: '1px solid rgba(255,255,255,0.05)',
        opacity: isUnread ? 1 : 0.55,
      }}
      onClick={onOpen}
    >
      {isUnread && (
        <span
          className="mt-2 flex-shrink-0"
          style={{ width: 6, height: 6, borderRadius: '50%', background: '#0d9488', marginLeft: -2 }}
        />
      )}
      <div
        className="flex-shrink-0 flex items-center justify-center rounded-[10px] text-base"
        style={{
          width: 40, height: 40,
          background: isNews
            ? 'linear-gradient(135deg,rgba(99,102,241,0.2),rgba(168,85,247,0.12))'
            : 'linear-gradient(135deg,rgba(13,148,136,0.18),rgba(6,182,212,0.1))',
          border: isNews ? '1px solid rgba(99,102,241,0.25)' : '1px solid rgba(45,212,191,0.18)',
        }}
      >
        {isNews ? '📰' : '🧠'}
      </div>
      <div className="flex-1 min-w-0">
        <div
          className="text-[10px] font-semibold uppercase tracking-wide mb-0.5"
          style={{ color: isNews ? 'rgba(167,139,250,0.7)' : 'rgba(45,212,191,0.6)' }}
        >
          {isNews ? 'AI News Digest' : 'Topic Brief'}
        </div>
        <div className="text-[14px] font-semibold truncate" style={{ color: 'rgba(255,255,255,0.88)' }}>
          {brief.title}
        </div>
        <div className="text-[12px] mt-0.5" style={{ color: 'rgba(255,255,255,0.3)' }}>
          {timeAgo(new Date(brief.generatedAt).getTime())}
        </div>
      </div>
      <button
        onClick={(e) => { e.stopPropagation(); onDelete(brief.id) }}
        className="flex-shrink-0 opacity-0 group-hover:opacity-100 p-1.5 rounded-lg transition-opacity"
        style={{ color: 'rgba(255,255,255,0.3)' }}
        aria-label="Delete brief"
      >
        <Trash2 size={14} />
      </button>
    </div>
  )
}

function BriefsTab() {
  const { briefs, deleteBrief, markBriefRead } = useStore()
  const [activeBrief, setActiveBrief]         = useState(null)

  const sorted      = allBriefsSorted(briefs)
  const topicBriefs = sorted.filter((b) => b.type !== 'news_digest')
  const newsDigests = sorted.filter((b) => b.type === 'news_digest')

  function openBrief(b) {
    markBriefRead(b.id)
    setActiveBrief(b)
  }

  return (
    <div>
      {sorted.length === 0 && (
        <div
          className="flex flex-col items-center justify-center py-20 text-center rounded-2xl"
          style={{ border: '1px dashed rgba(255,255,255,0.07)' }}
        >
          <BookOpen size={32} style={{ color: 'rgba(255,255,255,0.15)', marginBottom: 12 }} />
          <p className="text-sm" style={{ color: 'rgba(255,255,255,0.25)' }}>
            No briefs yet — generate one from a topic or let the daily digest run.
          </p>
        </div>
      )}

      {newsDigests.length > 0 && (
        <section className="mb-8">
          <div className="flex items-center gap-2 mb-3">
            <Newspaper size={14} style={{ color: 'rgba(167,139,250,0.7)' }} />
            <h2
              className="text-[11px] font-semibold uppercase tracking-widest"
              style={{ color: 'rgba(167,139,250,0.7)' }}
            >
              News Digests
            </h2>
          </div>
          <div className="flex flex-col gap-2">
            {newsDigests.map((b) => (
              <BriefRow key={b.id} brief={b} onOpen={() => openBrief(b)} onDelete={deleteBrief} />
            ))}
          </div>
        </section>
      )}

      {topicBriefs.length > 0 && (
        <section>
          <div className="flex items-center gap-2 mb-3">
            <BookOpen size={14} style={{ color: 'rgba(45,212,191,0.6)' }} />
            <h2
              className="text-[11px] font-semibold uppercase tracking-widest"
              style={{ color: 'rgba(45,212,191,0.6)' }}
            >
              Topic Briefs
            </h2>
          </div>
          <div className="flex flex-col gap-2">
            {topicBriefs.map((b) => (
              <BriefRow key={b.id} brief={b} onOpen={() => openBrief(b)} onDelete={deleteBrief} />
            ))}
          </div>
        </section>
      )}

      <BriefModal
        brief={activeBrief}
        onClose={() => setActiveBrief(null)}
        onRefresh={null}
        refreshing={false}
      />
    </div>
  )
}

// ── Delivery Log tab ──────────────────────────────────────────────────────────
function DeliveryLogTab() {
  const [page, setPage]     = useState({ deliveries: [], hasMore: false, nextCursor: null })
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
            {d.errorMessage && (
              <span className="text-red-400/70 truncate max-w-[200px]">{d.errorMessage}</span>
            )}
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
  const [emHost, setEmHost] = useState('')
  const [emPort, setEmPort] = useState('587')
  const [emUser, setEmUser] = useState('')
  const [emPass, setEmPass] = useState('')
  const [emFrom, setEmFrom] = useState('')
  const [emTo,   setEmTo  ] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})

  useEffect(() => {
    api.getChannels().then(async ({ channels: chs }) => {
      const tgCh = chs.find((c) => c.channelType === 'telegram')
      if (tgCh && tgCh.connectionState !== 'connected') {
        try {
          const stored  = JSON.parse(localStorage.getItem('fm_mcp_integrations') ?? '[]')
          const tgInteg = stored.find((i) => i.id === 'integ_telegram')
          if (tgInteg?.status === 'connected' && tgInteg.config?.token && tgInteg.config?.chatId) {
            await api.updateChannel('telegram', {
              enabled: true,
              config: { token: tgInteg.config.token, chatId: tgInteg.config.chatId },
            })
            const { channels: synced } = await api.getChannels()
            setChannels(synced)
            chs = synced
          }
        } catch {}
      }
      setChannels(chs)
      const em = chs.find((c) => c.channelType === 'email')
      if (em?.config) {
        setEmHost(em.config.smtpHost ?? ''); setEmPort(String(em.config.smtpPort ?? 587))
        setEmUser(em.config.smtpUser ?? ''); setEmPass(em.config.smtpPass ?? '')
        setEmFrom(em.config.fromAddress ?? ''); setEmTo(em.config.toAddress ?? '')
      }
    }).catch(() => {})
  }, [])

  function validateEmail() {
    const errors = {}
    if (!emHost.trim()) errors.emHost = 'SMTP host required'
    if (!emPort || isNaN(Number(emPort))) errors.emPort = 'Port must be a number'
    if (!emUser.trim()) errors.emUser = 'Username required'
    if (!emPass) errors.emPass = 'Password required'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emFrom)) errors.emFrom = 'Invalid from address'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emTo)) errors.emTo = 'Invalid to address'
    return errors
  }

  async function handleTest(type) {
    setTesting((t) => ({ ...t, [type]: true }))
    try {
      const res = await api.testChannel(type)
      setTestResult((r) => ({
        ...r,
        [type]: { success: res.ok, detail: res.error ?? null, at: Date.now() },
      }))
    } catch (err) {
      setTestResult((r) => ({
        ...r,
        [type]: { success: false, detail: err.message ?? null, at: Date.now() },
      }))
    } finally {
      setTesting((t) => ({ ...t, [type]: false }))
    }
  }

  async function saveEmail() {
    const errors = validateEmail()
    if (Object.keys(errors).length) { setFieldErrors(errors); return }
    setFieldErrors({})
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
    } catch (err) { showToast({ severity: 'error', title: 'Save failed', body: err.message }) }
    finally { setSaving((s) => ({ ...s, email: false })) }
  }

  const inputCls = 'w-full text-xs bg-white/[0.04] border border-white/10 rounded px-3 py-2 text-white/80 placeholder:text-white/30 outline-none focus:border-white/20'

  return (
    <div className="space-y-4">
      {channels.map((ch) => (
        <div key={ch.id} className="rounded-xl border border-white/10 p-4">
          <div className="flex items-center gap-2 mb-3">
            {ch.connectionState === 'connected'
              ? <Wifi size={14} className="text-green-400" />
              : <WifiOff size={14} className="text-white/30" />}
            <span className="text-sm font-medium capitalize">{ch.channelType.replace('_', '-')}</span>
            <span className={`ml-auto text-xs px-2 py-0.5 rounded-full ${
              ch.connectionState === 'connected'
                ? 'bg-green-500/10 text-green-400'
                : 'bg-white/[0.04] text-white/30'
            }`}>
              {ch.connectionState}
            </span>
          </div>

          {ch.channelType === 'telegram' && ch.connectionState !== 'connected' && (
            <p className="text-xs text-white/40 mb-3">
              Set up your bot token and chat ID in{' '}
              <Link to="/connections/integ_telegram" className="text-white/60 underline underline-offset-2 hover:text-white/90 transition-colors">
                Connections →
              </Link>
            </p>
          )}

          {ch.channelType === 'email' && (
            <div className="space-y-2 mb-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <input value={emHost} onChange={(e) => { setEmHost(e.target.value); setFieldErrors((fe) => ({ ...fe, emHost: undefined })) }} placeholder="SMTP host (smtp.gmail.com)" className={inputCls} />
                  {fieldErrors.emHost && <p className="text-[11px] text-red-400 mt-0.5 pl-1">{fieldErrors.emHost}</p>}
                </div>
                <div>
                  <input value={emPort} onChange={(e) => { setEmPort(e.target.value); setFieldErrors((fe) => ({ ...fe, emPort: undefined })) }} placeholder="Port (587)" className={inputCls} type="number" />
                  {fieldErrors.emPort && <p className="text-[11px] text-red-400 mt-0.5 pl-1">{fieldErrors.emPort}</p>}
                </div>
              </div>
              <div>
                <input value={emUser} onChange={(e) => { setEmUser(e.target.value); setFieldErrors((fe) => ({ ...fe, emUser: undefined })) }} placeholder="SMTP username" className={inputCls} />
                {fieldErrors.emUser && <p className="text-[11px] text-red-400 mt-0.5 pl-1">{fieldErrors.emUser}</p>}
              </div>
              <div>
                <input value={emPass} onChange={(e) => { setEmPass(e.target.value); setFieldErrors((fe) => ({ ...fe, emPass: undefined })) }} placeholder="SMTP password" type="password" className={inputCls} />
                {fieldErrors.emPass && <p className="text-[11px] text-red-400 mt-0.5 pl-1">{fieldErrors.emPass}</p>}
              </div>
              <div>
                <input value={emFrom} onChange={(e) => { setEmFrom(e.target.value); setFieldErrors((fe) => ({ ...fe, emFrom: undefined })) }} placeholder="From address (alerts@example.com)" className={inputCls} />
                {fieldErrors.emFrom && <p className="text-[11px] text-red-400 mt-0.5 pl-1">{fieldErrors.emFrom}</p>}
              </div>
              <div>
                <input value={emTo}   onChange={(e) => { setEmTo(e.target.value);   setFieldErrors((fe) => ({ ...fe, emTo: undefined })) }} placeholder="To address (me@example.com)" className={inputCls} />
                {fieldErrors.emTo && <p className="text-[11px] text-red-400 mt-0.5 pl-1">{fieldErrors.emTo}</p>}
              </div>
              <button
                onClick={saveEmail}
                disabled={saving.email}
                className="btn btn-primary text-xs px-4 py-1.5 disabled:opacity-40"
              >
                {saving.email ? 'Saving…' : 'Save Email'}
              </button>
              {testResult[ch.channelType] && (
                <div className={`mt-3 p-3 rounded-lg border ${
                  testResult[ch.channelType].success
                    ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-rose-400/30 bg-rose-500/10 text-rose-200'
                }`}>
                  <div className="text-body-strong flex items-center gap-2">
                    {testResult[ch.channelType].success ? <Check size={14}/> : <AlertCircle size={14}/>}
                    {testResult[ch.channelType].success ? 'Test succeeded' : 'Test failed'}
                  </div>
                  {testResult[ch.channelType].detail && (
                    <div className="text-caption mt-1 font-mono">{testResult[ch.channelType].detail}</div>
                  )}
                  <div className="text-caption mt-1 text-white/40">
                    Tested {timeAgo(testResult[ch.channelType].at)}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              onClick={() => handleTest(ch.channelType)}
              disabled={testing[ch.channelType]}
              className="flex items-center gap-1 text-xs text-white/50 hover:text-white/80 transition-colors disabled:opacity-40"
            >
              <TestTube2 size={12} />
              {testing[ch.channelType] ? 'Sending…' : 'Send test'}
            </button>
            {ch.channelType !== 'email' && testResult[ch.channelType] && (
              <span className={`text-xs ${testResult[ch.channelType].success ? 'text-green-400' : 'text-red-400'}`}>
                {testResult[ch.channelType].success ? '✓ Sent' : `✗ ${testResult[ch.channelType].detail ?? 'error'}`}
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
  const [prefs, setPrefs]   = useState(null)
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
    const current  = existing?.[channel] ?? (channel === 'inAppEnabled')
    const patch    = { eventType, [channel]: !current }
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
                const ep       = prefs.eventPreferences.find((p) => p.eventType === et)
                const inApp    = ep?.inAppEnabled    ?? true
                const telegram = ep?.telegramEnabled ?? false
                const email    = ep?.emailEnabled    ?? false
                return (
                  <tr key={et} className="border-b border-white/[0.04] last:border-0">
                    <td className="px-4 py-2.5 text-white/65 font-mono">{et}</td>
                    <td className="px-3 py-2.5 text-center">
                      <input type="checkbox" checked={inApp}    onChange={() => toggleEventPref(et, 'inAppEnabled')}    className="accent-teal-500" />
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <input type="checkbox" checked={telegram} onChange={() => toggleEventPref(et, 'telegramEnabled')} className="accent-teal-500" />
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <input type="checkbox" checked={email}    onChange={() => toggleEventPref(et, 'emailEnabled')}    className="accent-teal-500" />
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
  const [policy, setPolicy] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saved,  setSaved]  = useState(false)

  useEffect(() => {
    api.getPreferences().then(({ policy: p }) => setPolicy(p)).catch(() => {})
  }, [])

  async function handleSave() {
    if (!policy) return
    setSaving(true)
    try {
      await api.updatePolicy({
        quietHoursStart:              policy.quietHoursStart  || null,
        quietHoursEnd:                policy.quietHoursEnd    || null,
        quietHoursTimezone:           policy.quietHoursTimezone || null,
        allowCriticalDuringQuietHours: policy.allowCriticalDuringQuietHours,
      })
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    } catch (err) { showToast({ severity: 'error', title: 'Save failed', body: err.message }) }
    finally { setSaving(false) }
  }

  function update(key, value) { setPolicy((p) => ({ ...p, [key]: value })) }

  if (!policy) return <p className="text-xs text-white/30 py-8 text-center">Loading…</p>

  const inputCls = 'bg-white/[0.04] border border-white/10 rounded px-3 py-2 text-xs text-white/80 outline-none focus:border-white/20'
  const isEnabled = Boolean(policy.quietHoursStart && policy.quietHoursEnd)

  return (
    <div className="space-y-6 max-w-md">
      <p className="text-xs text-white/40">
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

// ── Settings dropdown ─────────────────────────────────────────────────────────
function SettingsMenu({ activeTab, onSelect }) {
  const [open, setOpen] = useState(false)
  const btnRef  = useRef(null)
  const menuRef = useRef(null)
  const isActive = SETTINGS_TABS.includes(activeTab)

  useEffect(() => {
    if (!open) return
    function onDown(e) {
      if (!menuRef.current?.contains(e.target) && !btnRef.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  return (
    <div className="relative">
      <button
        ref={btnRef}
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
          isActive || open
            ? 'bg-white/[0.08] text-white/80'
            : 'text-white/40 hover:bg-white/[0.04] hover:text-white/60'
        }`}
      >
        <Settings size={13} />
        <span>{isActive ? TAB_LABELS[activeTab] : 'Settings'}</span>
        <ChevronDown
          size={11}
          style={{ transition: 'transform 0.15s', transform: open ? 'rotate(180deg)' : 'rotate(0deg)' }}
        />
      </button>

      {open && (
        <div
          ref={menuRef}
          className="absolute right-0 top-full mt-1.5 rounded-xl overflow-hidden z-50"
          style={{
            background: '#0b0e1a',
            border: '1px solid rgba(255,255,255,0.10)',
            boxShadow: '0 16px 40px rgba(0,0,0,0.65)',
            minWidth: 228,
          }}
        >
          {/* Dropdown header */}
          <div
            className="px-4 py-2.5 border-b"
            style={{ borderColor: 'rgba(255,255,255,0.06)' }}
          >
            <span
              className="text-[10px] font-semibold uppercase tracking-widest"
              style={{ color: 'rgba(255,255,255,0.28)' }}
            >
              Alert Settings
            </span>
          </div>

          {/* Items */}
          {SETTINGS_ITEMS.map(({ id, label, Icon, desc }, i) => {
            const active = activeTab === id
            return (
              <button
                key={id}
                onClick={() => { onSelect(id); setOpen(false) }}
                className="w-full flex items-center gap-3 px-4 py-3 transition-colors hover:bg-white/[0.04]"
                style={{
                  borderBottom: i < SETTINGS_ITEMS.length - 1
                    ? '1px solid rgba(255,255,255,0.04)'
                    : 'none',
                }}
              >
                <span
                  className="flex-shrink-0 flex items-center justify-center rounded-lg"
                  style={{
                    width: 30, height: 30,
                    background: active ? 'rgba(45,212,191,0.1)' : 'rgba(255,255,255,0.04)',
                    border: `1px solid ${active ? 'rgba(45,212,191,0.2)' : 'rgba(255,255,255,0.08)'}`,
                  }}
                >
                  <Icon size={13} style={{ color: active ? '#2dd4bf' : 'rgba(255,255,255,0.4)' }} />
                </span>
                <div className="flex-1 text-left min-w-0">
                  <div
                    className="text-[13px] font-medium"
                    style={{ color: active ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.65)' }}
                  >
                    {label}
                  </div>
                  <div className="text-[11px]" style={{ color: 'rgba(255,255,255,0.28)' }}>
                    {desc}
                  </div>
                </div>
                {active && (
                  <ChevronRight size={12} className="flex-shrink-0" style={{ color: '#2dd4bf' }} />
                )}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ── Page shell ────────────────────────────────────────────────────────────────
export default function Alerts({ defaultTab = null }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab') ?? 'alerts'

  const { briefs } = useStore()
  const unreadBriefs = unreadBriefCount(briefs)

  function selectTab(t) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('tab', t)
      return next
    }, { replace: true })
  }

  return (
    <div className="p-6 max-w-3xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-3 mb-6">
        <Bell size={18} className="text-teal-400" aria-hidden="true" />
        <h1 className="text-lg font-semibold">Alerts &amp; Messaging</h1>
        <div className="ml-auto">
          <SettingsMenu activeTab={tab} onSelect={selectTab} />
        </div>
      </div>

      {/* Content tab bar */}
      <div className="flex items-end mb-6 border-b border-white/[0.06]">
        {CONTENT_TABS.map((t) => {
          const badge = t === 'briefs' ? unreadBriefs : 0
          return (
            <button
              key={t}
              onClick={() => selectTab(t)}
              className={`flex items-center gap-1.5 px-4 py-2 text-sm transition-colors rounded-t-lg -mb-px border-b-2 ${
                tab === t
                  ? 'text-white border-teal-400'
                  : 'text-white/40 border-transparent hover:text-white/70'
              }`}
            >
              {TAB_ICONS[t] && <TAB_ICONS[t] size={12} />}
              {TAB_LABELS[t]}
              {badge > 0 && (
                <span
                  className="text-[9px] font-bold px-1.5 py-0.5 rounded-full leading-none"
                  style={{
                    background: 'linear-gradient(135deg,#0d9488,#6366f1)',
                    color: '#fff',
                    minWidth: 16,
                    textAlign: 'center',
                  }}
                >
                  {badge > 99 ? '99+' : badge}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* Panel content */}
      {tab === 'alerts'       && <AlertsTab />}
      {tab === 'briefs'       && <BriefsTab />}
      {tab === 'delivery-log' && <DeliveryLogTab />}
      {tab === 'channels'     && <ChannelsTab />}
      {tab === 'preferences'  && <PreferencesTab />}
      {tab === 'quiet-hours'  && <QuietHoursTab />}
    </div>
  )
}
