// src/components/smart-paste/SmartPastePopover.jsx
// Contextual action popover that appears when content is pasted anywhere in the app.
// Classifies content via regex and offers type-specific actions (save, navigate, etc.)

import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  X, Globe, Code, DollarSign, FileText,
  Bookmark, ExternalLink, MessageSquare,
} from 'lucide-react'
import { addDocumentDirect } from '../../store/directDocumentStorage.js'
import { addVentureFlowItemDirect } from '../../venture-flow/directVentureFlowStorage.js'
import { getChatPanelState, subscribeChatPanel } from '../../lib/chatPanelState.js'

// ── Classification ─────────────────────────────────────────────────────────────

const URL_RE    = /https?:\/\/[^\s]+/
const TICKER_RE = /^\$?([A-Z]{1,5})$/
const CODE_KEYS = ['function ', 'const ', 'let ', 'var ', 'import ', 'export ',
                   'class ', ' => ', '<?php', '#include', 'def ', '  return ']

function classify(text) {
  const t = text.trim()
  if (URL_RE.test(t))                                          return 'url'
  if (TICKER_RE.test(t))                                       return 'ticker'
  if (t.startsWith('```') || CODE_KEYS.some(k => t.includes(k))) return 'code'
  return 'text'
}

function extractUrl(text) {
  const m = text.match(URL_RE)
  return m ? m[0] : text.trim()
}

// ── Sub-component ──────────────────────────────────────────────────────────────

function ActionBtn({ icon: Icon, label, onClick, loading = false, accent }) {
  return (
    <button
      onClick={onClick}
      disabled={loading}
      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors disabled:opacity-40 hover:bg-white/[0.07]"
      style={{ color: accent ?? 'rgba(255,255,255,0.6)' }}
    >
      <Icon size={11} />
      <span className="hover:text-white">{label}</span>
    </button>
  )
}

// ── Main component ─────────────────────────────────────────────────────────────

const TYPE_META = {
  url:    { label: 'URL detected',     Icon: Globe,       color: '#06b6d4' },
  code:   { label: 'Code detected',    Icon: Code,        color: '#a855f7' },
  ticker: { label: 'Ticker detected',  Icon: DollarSign,  color: '#10b981' },
  text:   { label: 'Text pasted',      Icon: FileText,    color: '#6366f1' },
}

export default function SmartPastePopover({ text, onClose }) {
  const navigate       = useNavigate()
  const type           = classify(text)
  const [saving,  setSaving]  = useState(false)
  const [saved,   setSaved]   = useState(false)
  const [error,   setError]   = useState(null)

  const { label, Icon, color } = TYPE_META[type]
  const preview = text.length > 80 ? `${text.slice(0, 80)}…` : text

  // Sit just to the LEFT of the chat panel so it never sits on top of it. When the
  // chat is open we offset by its width; otherwise it rests in the corner.
  const [chatPanel, setChatPanel] = useState(getChatPanelState())
  useEffect(() => subscribeChatPanel(setChatPanel), [])
  const rightOffset = chatPanel.open ? chatPanel.sideWidth + 24 : 24

  // Escape closes
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Auto-dismiss after 12 s
  useEffect(() => {
    const t = setTimeout(onClose, 12_000)
    return () => clearTimeout(t)
  }, [onClose])

  async function saveToKB() {
    setSaving(true); setError(null)
    try {
      const url = type === 'url' ? extractUrl(text) : null
      addDocumentDirect({
        title:             url ?? text.slice(0, 60),
        plainText:         text,
        normalizedMarkdown: text,
        sourceType:        'pasted',
        tags:              [type],
      })
      setSaved(true)
      setTimeout(onClose, 1_200)
    } catch {
      setError('Save failed')
    } finally {
      setSaving(false)
    }
  }

  async function openInVentureFlow() {
    setSaving(true)
    try {
      await addVentureFlowItemDirect({
        title:            extractUrl(text) || text.slice(0, 60),
        problemStatement: text,
        source:           'smart-paste',
      })
      navigate('/venture-flow')
      onClose()
    } catch {
      setError('Could not add to Venture Flow')
    } finally {
      setSaving(false)
    }
  }

  function chatWith(prompt) {
    sessionStorage.setItem('fm.chat.prefill', prompt)
    navigate('/chat')
    onClose()
  }

  return (
    <div
      className="fixed bottom-6 z-[9999] w-72 rounded-xl shadow-2xl overflow-hidden"
      style={{
        right:         rightOffset,
        transition:    'right 200ms ease',
        background:    'rgba(13,15,26,0.97)',
        border:        '1px solid rgba(255,255,255,0.1)',
        backdropFilter: 'blur(24px)',
      }}
    >
      {/* Shimmer accent line */}
      <div
        className="absolute top-0 left-[10%] right-[10%] h-px pointer-events-none"
        style={{ background: `linear-gradient(90deg, transparent, ${color}70, transparent)` }}
      />

      {/* Header */}
      <div className="flex items-center justify-between px-4 pt-3.5 pb-2">
        <div className="flex items-center gap-2">
          <Icon size={13} style={{ color }} />
          <span className="text-[12px] font-semibold" style={{ color: 'rgba(255,255,255,0.75)' }}>
            {label}
          </span>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded hover:bg-white/[0.06] transition-colors text-white/30 hover:text-white/60"
          aria-label="Dismiss"
        >
          <X size={12} />
        </button>
      </div>

      {/* Preview */}
      <div
        className="mx-4 mb-3 px-3 py-2 rounded-lg text-[11px] text-white/45 leading-relaxed font-mono break-all"
        style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}
      >
        {preview}
      </div>

      {error && <p className="px-4 pb-1 text-[11px] text-rose-400">{error}</p>}

      {/* Actions */}
      <div className="px-4 pb-3.5 flex flex-wrap gap-1">

        {type === 'url' && (<>
          <ActionBtn icon={Bookmark}     label={saved ? 'Saved ✓' : 'Save to KB'}    onClick={saveToKB}                                      loading={saving} accent={color} />
          <ActionBtn icon={ExternalLink} label="Venture Flow"                         onClick={openInVentureFlow}                              loading={saving} />
          <ActionBtn icon={Globe}        label="Open URL"                             onClick={() => { window.open(extractUrl(text), '_blank', 'noopener,noreferrer'); onClose() }} />
        </>)}

        {type === 'code' && (<>
          <ActionBtn icon={MessageSquare} label="Explain"    onClick={() => chatWith(`Explain this code:\n\`\`\`\n${text}\n\`\`\``)} />
          <ActionBtn icon={MessageSquare} label="Find bugs"  onClick={() => chatWith(`Find bugs in this code:\n\`\`\`\n${text}\n\`\`\``)} />
          <ActionBtn icon={Bookmark}      label={saved ? 'Saved ✓' : 'Save to KB'} onClick={saveToKB} loading={saving} />
        </>)}

        {type === 'ticker' && (<>
          <ActionBtn icon={DollarSign}    label="Flow Trade"  onClick={() => { navigate('/flow-trade');                                   onClose() }} accent={color} />
          <ActionBtn icon={FileText}      label="Research"    onClick={() => { navigate(`/search?q=${encodeURIComponent(text.trim())}`); onClose() }} />
        </>)}

        {type === 'text' && (<>
          <ActionBtn icon={Bookmark}      label={saved ? 'Saved ✓' : 'Save to KB'} onClick={saveToKB}             loading={saving} accent={color} />
          <ActionBtn icon={MessageSquare} label="Chat about this"                   onClick={() => chatWith(text)} />
        </>)}

      </div>
    </div>
  )
}
