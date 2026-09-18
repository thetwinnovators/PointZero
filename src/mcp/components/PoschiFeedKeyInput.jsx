// src/mcp/components/PoschiFeedKeyInput.jsx
//
// Saving the Poschi agent-feed credential.
//
// ── Why this writes to connections.json and not to localStorage ──────────────
//
// The daemon is what reads the feed, not the browser. It reads
// ~/.flowagent/connections.json, so that is where the key has to land — a key
// saved in the browser would leave the card showing Connected while every pull
// reported the feed unconfigured.
//
// ── Read-only is the default, and it is a real choice ────────────────────────
//
// The feed mints per-agent credentials. A key without `--write` can read the
// feed and gets a 403 on claim, release and resolve. Those three write to
// POSCHI's database and appear in their admin panel under this agent's name,
// so the checkbox below is off unless somebody turns it on, and the copy says
// what turning it on means rather than leaving it as jargon.

import { useEffect, useState } from 'react'
import { Key, ExternalLink } from 'lucide-react'
import { announceConnectionsChanged } from '../../lib/connectionsSync.js'

const DEFAULT_URL = 'https://lnqkfdrykuhgfgcjahbm.supabase.co/functions/v1/agent-error-feed'

export function PoschiFeedKeyInput({ onSaved }) {
  const [key, setKey] = useState('')
  const [agent, setAgent] = useState('flowagent-local')
  const [url, setUrl] = useState(DEFAULT_URL)
  const [allowWrite, setAllowWrite] = useState(false)
  const [scheduledPull, setScheduledPull] = useState(true)
  const [show, setShow] = useState(false)
  const [saved, setSaved] = useState(false)
  const [hasKey, setHasKey] = useState(false)
  const [busy, setBusy] = useState(false)

  // The stored key is never read back into the field. It is printed once by the
  // mint script and only its sha256 lives in Poschi's database; showing a value
  // here would suggest it can be recovered, and it cannot.
  useEffect(() => {
    let alive = true
    fetch('/api/connections')
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then((d) => {
        if (!alive) return
        const e = d?.poschi_agent_feed
        if (!e) return
        setHasKey(Boolean(e.key))
        if (e.agent) setAgent(e.agent)
        if (e.url) setUrl(e.url)
        setAllowWrite(e.allowWrite === true)
        setScheduledPull(e.scheduledPull !== false)
      })
    return () => { alive = false }
  }, [])

  async function save() {
    setBusy(true)
    try {
      await fetch('/api/connections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          poschi_agent_feed: {
            key: key.trim(),
            agent: agent.trim() || 'flowagent-local',
            url: url.trim() || DEFAULT_URL,
            // Written as a real boolean rather than omitted, so turning write
            // access OFF again actually turns it off.
            allowWrite: Boolean(allowWrite),
            scheduledPull: Boolean(scheduledPull),
          },
        }),
      })
      setHasKey(true)
      setKey('')
      setSaved(true)
      // The card that opened this modal reads /api/connections; without this it
      // would still say "Not connected" over a key that works.
      announceConnectionsChanged()
      setTimeout(() => { setSaved(false); onSaved?.() }, 1500)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="mt-4 space-y-3 rounded-lg border px-4 py-4"
      style={{ background: 'rgba(124,175,108,0.06)', borderColor: 'rgba(124,175,108,0.22)' }}
    >
      <div className="flex items-center gap-2">
        <Key size={12} className="flex-shrink-0 text-emerald-400" />
        <span className="text-[12px] font-semibold text-emerald-300">
          {hasKey ? 'A key is stored — paste a new one to rotate' : 'Paste the agent key'}
        </span>
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <input
            type={show ? 'text' : 'password'}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={hasKey ? 'New key (leave blank to keep the current one)…' : 'Agent key…'}
            className="w-full rounded-lg border border-white/[0.09] bg-white/[0.04] px-3 py-2 pr-10
              font-mono text-[12px] text-white/75 placeholder-white/20 outline-none
              transition-colors focus:border-emerald-500/40"
          />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-white/25
              transition-colors hover:text-white/55"
          >
            {show ? 'hide' : 'show'}
          </button>
        </div>
        <button
          onClick={save}
          disabled={busy || saved || (!key.trim() && !hasKey)}
          className={`flex-shrink-0 rounded-lg border px-4 py-2 text-[12px] font-semibold
            transition-all disabled:opacity-50 ${saved
              ? 'border-teal-500/40 bg-teal-500/15 text-teal-300'
              : 'border-emerald-500/30 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20'}`}
        >
          {saved ? 'Saved ✓' : 'Save'}
        </button>
      </div>

      <div className="flex gap-2">
        <label className="flex-1">
          <span className="text-[10px] uppercase tracking-wide text-white/30">Agent name</span>
          <input
            value={agent}
            onChange={(e) => setAgent(e.target.value)}
            placeholder="flowagent-local"
            className="mt-1 w-full rounded-lg border border-white/[0.09] bg-white/[0.04] px-3 py-1.5
              font-mono text-[11px] text-white/70 outline-none focus:border-emerald-500/40"
          />
        </label>
        <label className="flex-[2]">
          <span className="text-[10px] uppercase tracking-wide text-white/30">Feed URL</span>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="mt-1 w-full rounded-lg border border-white/[0.09] bg-white/[0.04] px-3 py-1.5
              font-mono text-[11px] text-white/70 outline-none focus:border-emerald-500/40"
          />
        </label>
      </div>

      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={scheduledPull}
          onChange={(e) => setScheduledPull(e.target.checked)}
          className="mt-0.5 accent-emerald-500"
        />
        <span className="text-[11px] leading-relaxed text-white/45">
          Pull every 30 minutes.{' '}
          <span className="text-white/30">
            The daemon reads the feed on a timer and refreshes the worklist. It only ever reads —
            claiming and resolving stay manual. Turn this off and the list updates only when you pull.
          </span>
        </span>
      </label>

      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={allowWrite}
          onChange={(e) => setAllowWrite(e.target.checked)}
          className="mt-0.5 accent-emerald-500"
        />
        <span className="text-[11px] leading-relaxed text-white/45">
          This key can claim and resolve issues.{' '}
          <span className="text-white/30">
            Leave this off unless you minted the key with <code className="font-mono">--write</code>.
            Claiming and resolving write to Poschi’s database and show in their admin panel under this
            agent’s name; reading the feed needs neither.
          </span>
        </span>
      </label>

      <p className="text-[11px] leading-relaxed text-white/30">
        Saved to <code className="font-mono text-white/45">~/.flowagent/connections.json</code>, which is
        where the daemon reads it — the browser does not call the feed. The key is printed once by the
        mint script and only its hash is stored by Poschi, so it cannot be read back here.
      </p>

      <a
        href="https://supabase.com/dashboard"
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-[11px] text-emerald-300/70 transition-colors
          hover:text-emerald-300"
      >
        Mint one with <code className="font-mono">node scripts/mint-agent-credential.mjs &lt;name&gt;</code>
        <ExternalLink size={10} />
      </a>
    </div>
  )
}
