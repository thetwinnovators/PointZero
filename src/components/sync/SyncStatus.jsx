// src/components/sync/SyncStatus.jsx
// Compact status pills for the Shared KB sync loop + peer presence.
// Mount once in TopBar (right side). Shows nothing relevant if VITE_SHARE_WORKER_URL is unset.

import { useEffect, useState } from 'react'
import { onSyncEvent, emitSyncEvent, SyncEvent } from '../../lib/sync/syncStatus.bus.js'

const CONFIGURED = Boolean(import.meta.env.VITE_SHARE_WORKER_URL)

// How long before a peer is considered "online" vs "recently seen" vs hidden
const ONLINE_MS  = 2  * 60_000   // < 2 min  → green  "Bro"
const RECENT_MS  = 15 * 60_000   // < 15 min → yellow "Bro 5m ago"
// Older than RECENT_MS → not shown

function relativeTime(ms) {
  const s = Math.floor((Date.now() - ms) / 1000)
  if (s < 5)   return 'just now'
  if (s < 60)  return `${s}s ago`
  if (s < 120) return '1m ago'
  return `${Math.floor(s / 60)}m ago`
}

function friendlyName(instance, label) {
  const raw = label || instance || 'Peer'
  return raw.charAt(0).toUpperCase() + raw.slice(1)
}

// ── Peer presence pill ────────────────────────────────────────────────────────

function PeerPill({ peer, now }) {
  const age    = now - peer.last_seen
  const online = age < ONLINE_MS
  const recent = age < RECENT_MS
  if (!recent) return null

  const name = friendlyName(peer.instance, peer.label)
  const title = online
    ? `${name} is online`
    : `${name} was active ${relativeTime(peer.last_seen)}`

  return (
    <div
      className="hidden sm:flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] select-none"
      title={title}
      style={online
        ? { background: 'rgba(74,222,128,0.10)', color: '#4ade80', border: '1px solid rgba(74,222,128,0.22)' }
        : { background: 'rgba(250,204,21,0.08)', color: '#facc15', border: '1px solid rgba(250,204,21,0.18)' }
      }
    >
      <span style={{ fontSize: 10, lineHeight: 1 }}>{online ? '●' : '◑'}</span>
      <span>
        {name}
        {!online && <span style={{ opacity: 0.6 }}> · {relativeTime(peer.last_seen)}</span>}
      </span>
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export default function SyncStatus() {
  const [phase,    setPhase]    = useState('idle')  // 'idle' | 'syncing' | 'ok' | 'error'
  const [lastOkAt, setLastOkAt] = useState(null)
  const [peers,    setPeers]    = useState([])
  // Ticker forces re-render so relative timestamps stay fresh
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!CONFIGURED) return
    return onSyncEvent((event, detail) => {
      switch (event) {
        case SyncEvent.PUSH_START:
        case SyncEvent.PULL_START:
          setPhase('syncing')
          break
        case SyncEvent.PULL_OK:
        case SyncEvent.PUSH_OK:
          setPhase('ok')
          setLastOkAt(Date.now())
          break
        case SyncEvent.PULL_ERROR:
        case SyncEvent.PUSH_ERROR:
          setPhase('error')
          break
        case SyncEvent.PRESENCE_UPDATE:
          setPeers(Array.isArray(detail) ? detail : [])
          break
        default:
          break
      }
    })
  }, [])

  // Keep all relative times fresh every 15 s
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(id)
  }, [])

  // ── Sync status pill ───────────────────────────────────────────────────────

  let syncPill

  if (!CONFIGURED) {
    syncPill = (
      <div
        className="hidden sm:flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] select-none"
        style={{ color: 'rgba(255,255,255,0.22)' }}
        title="Shared KB not configured — set VITE_SHARE_WORKER_URL in .env.local to enable sharing with bro."
      >
        <span>🌥</span>
        <span>Share</span>
      </div>
    )
  } else if (phase === 'syncing') {
    syncPill = (
      <div
        className="hidden sm:flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] select-none"
        style={{
          background: 'rgba(168,85,247,0.12)',
          color: '#a855f7',
          border: '1px solid rgba(168,85,247,0.2)',
          animation: 'pulse 1.5s ease-in-out infinite',
        }}
      >
        <span>🟣</span>
        <span>Syncing…</span>
      </div>
    )
  } else if (phase === 'error') {
    syncPill = (
      <button
        className="hidden sm:flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] transition-opacity hover:opacity-75"
        style={{
          background: 'rgba(248,113,113,0.12)',
          color: '#f87171',
          border: '1px solid rgba(248,113,113,0.2)',
          cursor: 'pointer',
        }}
        title="Sync failed — click to retry"
        onClick={() => {
          setPhase('idle')
          emitSyncEvent(SyncEvent.RETRY)
        }}
      >
        <span>🔴</span>
        <span>Sync error · retry</span>
      </button>
    )
  } else if (phase === 'ok' && lastOkAt) {
    syncPill = (
      <div
        className="hidden sm:flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] select-none"
        style={{
          background: 'rgba(45,212,191,0.08)',
          color: '#2dd4bf',
          border: '1px solid rgba(45,212,191,0.18)',
        }}
        title={`Last synced ${new Date(lastOkAt).toLocaleTimeString()}`}
      >
        <span style={{ fontSize: 10, lineHeight: 1 }}>●</span>
        <span>Synced {relativeTime(lastOkAt)}</span>
      </div>
    )
  } else {
    // idle + configured
    syncPill = (
      <div
        className="hidden sm:flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] select-none"
        style={{ color: 'rgba(255,255,255,0.28)' }}
        title="Shared KB configured — waiting for first sync tick."
      >
        <span>🌥</span>
        <span>Share</span>
      </div>
    )
  }

  return (
    <>
      {peers.map(peer => (
        <PeerPill key={peer.instance} peer={peer} now={now} />
      ))}
      {syncPill}
    </>
  )
}
