// src/mcp/components/ConnectionModal.jsx
//
// Opened when any card on the Connections page is clicked. When the tool is NOT
// connected it shows how to connect it; when connected it shows the tool's
// "What Flow AI can do" content with copyable / try-able example prompts.
// Content comes from src/mcp/connectionContent.js, keyed by item.key.

import { useState, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { Sparkles, Copy, Check, ArrowRight, ExternalLink, Plug, Terminal, Key } from 'lucide-react'
import { Modal } from '../../components/ui/Modal.jsx'
import { getConnectionContent } from '../connectionContent.js'
import { getMassiveApiKey, setMassiveApiKey } from '../../flow-trade/massiveDataLayer.js'
import { getTickblazeBridgeUrl, setTickblazeBridgeUrl } from '../../components/settings/useApiServices.jsx'
import { flowTradeApi } from '../../flow-trade/api.js'
import { PoschiFeedKeyInput } from './PoschiFeedKeyInput.jsx'
import { GithubTokenInput } from './GithubTokenInput.jsx'
import { GithubConnectionDetails } from './GithubConnectionDetails.jsx'

function CmdBlock({ cmd }) {
  const [copied, setCopied] = useState(false)
  const copy = useCallback(() => {
    navigator.clipboard.writeText(cmd).catch(() => {
      const el = Object.assign(document.createElement('textarea'), { value: cmd, style: 'position:fixed;opacity:0' })
      document.body.appendChild(el); el.select(); document.execCommand('copy'); document.body.removeChild(el)
    })
    setCopied(true); setTimeout(() => setCopied(false), 2000)
  }, [cmd])
  return (
    <div className="mt-2 flex items-start gap-2 rounded-lg px-3 py-2.5" style={{ background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(52,211,153,0.18)', boxShadow: 'inset 0 1px 0 rgba(52,211,153,0.06)' }}>
      <Terminal size={11} className="text-emerald-500/60 flex-shrink-0 mt-0.5" />
      <code className="flex-1 text-[11.5px] font-mono text-emerald-300/80 select-all tracking-wide whitespace-pre-wrap break-all leading-relaxed">{cmd}</code>
      <button onClick={copy} className="flex-shrink-0 p-1 rounded text-white/25 hover:text-emerald-400 transition-colors" title="Copy command">
        {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
      </button>
    </div>
  )
}

function StatusBadge({ connected }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-[12px] font-medium ${connected ? 'text-teal-300' : 'text-white/40'}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-teal-400' : 'bg-white/30'}`} />
      {connected ? 'Connected' : 'Not connected'}
    </span>
  )
}

function PromptRow({ prompt, onTry, onCopy, copied }) {
  return (
    <div
      className="group flex items-start gap-2.5 rounded-lg px-3 py-2.5"
      style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--color-bg-glass-strong)' }}
    >
      <Sparkles size={13} className="mt-[3px] flex-shrink-0 text-[color:var(--color-creator)]/40" />
      <p className="min-w-0 flex-1 text-[13px] italic leading-relaxed text-white/65">&ldquo;{prompt}&rdquo;</p>
      <div className="flex flex-shrink-0 items-center gap-1.5 opacity-0 transition-opacity group-hover:opacity-100">
        <button
          type="button"
          onClick={onCopy}
          title="Copy prompt"
          className="flex h-7 w-7 items-center justify-center rounded-md bg-white/[0.06] text-white/40 transition-colors hover:text-white/80"
        >
          {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
        </button>
        <button
          type="button"
          onClick={onTry}
          className="flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[12px] font-medium text-[#5eead4] transition-colors hover:bg-[rgba(45,212,191,0.12)]"
        >
          Try <ArrowRight size={12} />
        </button>
      </div>
    </div>
  )
}

// ── Inline URL input for Tickblaze bridge ─────────────────────────────────────
function TickblazeBridgeInput({ onSaved }) {
  const [url,   setUrl]   = useState(() => getTickblazeBridgeUrl())
  const [saved, setSaved] = useState(false)

  function save() {
    setTickblazeBridgeUrl(url.trim())
    setSaved(true)
    setTimeout(() => { setSaved(false); onSaved?.() }, 1500)
  }

  const hasUrl = Boolean(getTickblazeBridgeUrl())
  return (
    <div
      className="mt-4 rounded-lg border px-4 py-4 space-y-3"
      style={{ background: 'rgba(16,185,129,0.06)', borderColor: 'rgba(16,185,129,0.20)' }}
    >
      <div className="flex items-center gap-2">
        <Key size={12} className="text-emerald-400 flex-shrink-0" />
        <span className="text-[12px] font-semibold text-emerald-300">
          {hasUrl ? 'Bridge URL saved — update below' : 'Enter your Tickblaze bridge URL'}
        </span>
      </div>
      <div className="flex gap-2">
        <input
          type="url"
          value={url}
          onChange={e => setUrl(e.target.value)}
          placeholder="http://localhost:7890"
          className="flex-1 rounded-lg border border-white/[0.09] bg-white/[0.04] px-3 py-2 text-[12px] font-mono text-white/75 placeholder-white/20 outline-none focus:border-emerald-500/40 transition-colors"
        />
        <button
          onClick={save}
          disabled={!url.trim() || saved}
          className={`flex-shrink-0 rounded-lg border px-4 py-2 text-[12px] font-semibold transition-all disabled:opacity-50 ${
            saved
              ? 'border-teal-500/40 bg-teal-500/15 text-teal-300'
              : 'border-emerald-500/30 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20'
          }`}
        >
          {saved ? 'Saved ✓' : 'Save'}
        </button>
      </div>
      <p className="text-[11px] text-white/30 leading-relaxed">
        Start the bridge with <code className="font-mono text-white/45">npm start</code> inside <code className="font-mono text-white/45">apps/tickblaze-bridge</code>.
      </p>
    </div>
  )
}

// ── Inline key input for Massive (localStorage, no restart needed) ─────────────
function MassiveKeyInput({ onSaved }) {
  const [key,   setKey]   = useState(() => getMassiveApiKey())
  const [saved, setSaved] = useState(false)
  const [show,  setShow]  = useState(false)

  function save() {
    setMassiveApiKey(key.trim())
    setSaved(true)
    setTimeout(() => { setSaved(false); onSaved?.() }, 1500)
  }

  const hasKey = Boolean(getMassiveApiKey())
  return (
    <div
      className="mt-4 rounded-lg border px-4 py-4 space-y-3"
      style={{ background: 'rgba(14,165,233,0.06)', borderColor: 'rgba(14,165,233,0.20)' }}
    >
      <div className="flex items-center gap-2">
        <Key size={12} className="text-sky-400 flex-shrink-0" />
        <span className="text-[12px] font-semibold text-sky-300">
          {hasKey ? 'API key saved — update below' : 'Paste your Polygon API key'}
        </span>
      </div>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <input
            type={show ? 'text' : 'password'}
            value={key}
            onChange={e => setKey(e.target.value)}
            placeholder="Polygon API key…"
            className="w-full rounded-lg border border-white/[0.09] bg-white/[0.04] px-3 py-2 pr-10 text-[12px] font-mono text-white/75 placeholder-white/20 outline-none focus:border-sky-500/40 transition-colors"
          />
          <button
            type="button"
            onClick={() => setShow(s => !s)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-white/25 hover:text-white/55 transition-colors"
          >
            {show ? 'hide' : 'show'}
          </button>
        </div>
        <button
          onClick={save}
          disabled={!key.trim() || saved}
          className={`flex-shrink-0 rounded-lg border px-4 py-2 text-[12px] font-semibold transition-all disabled:opacity-50 ${
            saved
              ? 'border-teal-500/40 bg-teal-500/15 text-teal-300'
              : 'border-sky-500/30 bg-sky-500/12 text-sky-300 hover:bg-sky-500/20'
          }`}
        >
          {saved ? 'Saved ✓' : 'Save'}
        </button>
      </div>
      <p className="text-[11px] text-white/30 leading-relaxed">
        Stored in your browser only — never sent to any server.
      </p>
    </div>
  )
}

// ── Inline credential input for Alpaca (posts to daemon, writes env.json) ─────
function AlpacaCredentialsInput({ onSaved }) {
  const [key,    setKey]    = useState('')
  const [secret, setSecret] = useState('')
  const [show,   setShow]   = useState(false)
  const [status, setStatus] = useState(null) // { ok, message }

  async function save() {
    if (!key.trim() || !secret.trim()) return
    try {
      await flowTradeApi.saveCredentials(key.trim(), secret.trim())
      setStatus({ ok: true, message: 'Saved & reconnected ✓' })
      setTimeout(() => { setStatus(null); onSaved?.() }, 1800)
    } catch (e) {
      setStatus({ ok: false, message: e.message || 'Save failed' })
      setTimeout(() => setStatus(null), 3000)
    }
  }

  return (
    <div
      className="mt-4 rounded-lg border px-4 py-4 space-y-3"
      style={{ background: 'rgba(16,185,129,0.06)', borderColor: 'rgba(16,185,129,0.20)' }}
    >
      <div className="flex items-center gap-2">
        <Key size={12} className="text-emerald-400 flex-shrink-0" />
        <span className="text-[12px] font-semibold text-emerald-300">Enter your Alpaca API credentials</span>
      </div>
      <input
        type="text"
        value={key}
        onChange={e => setKey(e.target.value)}
        placeholder="API Key ID (e.g. PKVBNX…)"
        className="w-full rounded-lg border border-white/[0.09] bg-white/[0.04] px-3 py-2 text-[12px] font-mono text-white/75 placeholder-white/20 outline-none focus:border-emerald-500/40 transition-colors"
      />
      <div className="relative">
        <input
          type={show ? 'text' : 'password'}
          value={secret}
          onChange={e => setSecret(e.target.value)}
          placeholder="API Secret Key"
          className="w-full rounded-lg border border-white/[0.09] bg-white/[0.04] px-3 py-2 pr-12 text-[12px] font-mono text-white/75 placeholder-white/20 outline-none focus:border-emerald-500/40 transition-colors"
        />
        <button
          type="button"
          onClick={() => setShow(s => !s)}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-white/25 hover:text-white/55 transition-colors"
        >
          {show ? 'hide' : 'show'}
        </button>
      </div>
      <div className="flex items-center gap-3">
        <button
          onClick={save}
          disabled={!key.trim() || !secret.trim() || status?.ok}
          className={`rounded-lg border px-4 py-2 text-[12px] font-semibold transition-all disabled:opacity-50 ${
            status?.ok
              ? 'border-teal-500/40 bg-teal-500/15 text-teal-300'
              : 'border-emerald-500/30 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20'
          }`}
        >
          {status?.ok ? 'Saved ✓' : 'Save & connect'}
        </button>
        {status && !status.ok && (
          <span className="text-[11px] text-red-400">{status.message}</span>
        )}
      </div>
      <p className="text-[11px] text-white/30 leading-relaxed">
        Saved to <code className="font-mono text-white/45">env.json</code> — the daemon reconnects automatically. Keys stay local, never leave your machine.
      </p>
    </div>
  )
}

/**
 * Services that take a credential inline, rather than through a detail page.
 *
 * Keyed rather than spelled out per branch. The chain of `item.key === …` this
 * replaces lived only in the not-connected branch, so once a service WAS
 * connected there was no way to rotate its credential from here — the form was
 * on the one screen you could no longer reach.
 */
/**
 * Services that can say something about themselves beyond a dot.
 *
 * Shown at the top of the connected view, because somebody opening a card that
 * already says Connected is there for the detail behind it — who it
 * authenticated as, what it can reach, and how to take it away again.
 */
const CONNECTION_DETAILS = {
  github: GithubConnectionDetails,
}

const CREDENTIAL_INPUTS = {
  poschi_errors: PoschiFeedKeyInput,
  github: GithubTokenInput,
  massive: MassiveKeyInput,
  tickblaze: TickblazeBridgeInput,
  alpaca: AlpacaCredentialsInput,
}

export default function ConnectionModal({ item, onClose }) {
  const navigate = useNavigate()
  const [copied, setCopied] = useState(null)

  if (!item) return null
  const content = getConnectionContent(item.key)
  const connected = item.connected === true

  function tryPrompt(prompt) {
    window.dispatchEvent(new CustomEvent('fm-chat-inject', { detail: { message: prompt } }))
    onClose?.()
  }
  function copyPrompt(prompt, copyId) {
    try { navigator.clipboard.writeText(prompt) } catch { /* clipboard unavailable */ }
    setCopied(copyId)
    setTimeout(() => setCopied((c) => (c === copyId ? null : c)), 1500)
  }
  function openDetail() {
    if (!item.detailRoute) return
    onClose?.()
    navigate(item.detailRoute)
  }

  const title = (
    <span className="flex min-w-0 items-center gap-2.5">
      {item.icon ? (
        <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-md bg-white/[0.06]">
          {item.icon}
        </span>
      ) : null}
      <span className="truncate">{item.name}</span>
      <StatusBadge connected={connected} />
    </span>
  )

  const CredentialInput = CREDENTIAL_INPUTS[item.key]
  const Details = CONNECTION_DETAILS[item.key]

  return (
    <Modal open onClose={onClose} title={title} size="2xl">
      {item.description ? (
        <p className="-mt-1 mb-5 text-[13px] leading-relaxed text-white/55">{item.description}</p>
      ) : null}

      {/* ── Connected: the detail first, then what it enables ──────────── */}
      {connected && Details ? <Details onDisconnected={onClose} /> : null}

      {connected && content ? (
        <div>
          <div className="mb-3 flex items-center gap-2">
            <Sparkles size={15} className="text-[color:var(--color-creator)]" />
            <h3 className="text-[13px] font-semibold uppercase tracking-wider text-white/60">What Flow AI can do</h3>
          </div>
          {content.capabilities.intro ? (
            <p className="mb-5 text-[13px] leading-relaxed text-white/55">{content.capabilities.intro}</p>
          ) : null}
          <div className="space-y-5">
            {content.capabilities.useCases.map((uc, ui) => (
              <div key={ui}>
                <div className="mb-2 text-[13px] font-semibold text-white/85">{uc.title}</div>
                <div className="space-y-1.5">
                  {uc.prompts.map((p, pi) => {
                    const copyId = `${ui}:${pi}`
                    return (
                      <PromptRow
                        key={pi}
                        prompt={p}
                        copied={copied === copyId}
                        onTry={() => tryPrompt(p)}
                        onCopy={() => copyPrompt(p, copyId)}
                      />
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Rotating a credential is something you do while it still works —
              an expiring token, a scope that turned out to be wrong. Folded
              away because it is not what most people opened this for. */}
          {CredentialInput ? (
            <details className="mt-6 border-t border-[color:var(--color-border-faint)] pt-4">
              <summary className="cursor-pointer list-none text-[12px] text-white/45
                transition-colors hover:text-white/75">
                Update or replace this credential
              </summary>
              <CredentialInput onSaved={onClose} />
            </details>
          ) : null}
        </div>
      ) : null}

      {/* ── Not connected: How to connect ──────────────────────────────── */}
      {!connected && content ? (
        <div>
          <div className="mb-3 flex items-center gap-2">
            <Plug size={15} className="text-[color:var(--color-creator)]" />
            <h3 className="text-[13px] font-semibold uppercase tracking-wider text-white/60">How to connect</h3>
          </div>
          {content.connect.intro ? (
            <p className="mb-5 text-[13px] leading-relaxed text-white/55">{content.connect.intro}</p>
          ) : null}
          <ol className="space-y-3.5">
            {content.connect.steps.map((step, i) => (
              <li key={i} className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border border-[color:var(--color-creator)]/25 bg-[color:var(--color-creator)]/15 text-[11px] font-bold text-[color:var(--color-creator)]">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-white/85">{step.title}</p>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-white/50">{step.body}</p>
                  {step.cmd ? <CmdBlock cmd={step.cmd} /> : null}
                </div>
              </li>
            ))}
          </ol>
          {CredentialInput ? <CredentialInput onSaved={onClose} /> : null}

          {content.connect.note ? (
            <p className="mt-5 rounded-lg border border-white/[0.07] bg-white/[0.03] px-3 py-2.5 text-[12.5px] leading-relaxed text-white/45">
              {content.connect.note}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* ── Fallback when no authored content ──────────────────────────── */}
      {!content ? (
        <p className="text-[13px] leading-relaxed text-white/55">
          {connected
            ? 'This connection is active. Open the detail page to see the tools Flow AI can use.'
            : 'Open the detail page to set up this connection.'}
        </p>
      ) : null}

      {/* ── Footer action: full setup / detail page (MCP integrations) ─── */}
      {item.detailRoute ? (
        <div className="mt-6 flex justify-end border-t border-[color:var(--color-border-faint)] pt-4">
          <button aria-label="Open detail"
            type="button"
            onClick={openDetail}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3.5 py-2 text-[13px] font-medium text-white/80 transition-colors hover:border-[rgba(45,212,191,0.4)] hover:text-[#5eead4]"
          >
            {connected ? 'Open detail page' : 'Open full setup'}
            <ExternalLink size={13} />
          </button>
        </div>
      ) : null}
    </Modal>
  )
}
