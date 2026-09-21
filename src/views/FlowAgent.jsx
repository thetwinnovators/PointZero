import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Maximize2, Minimize2, LayoutDashboard, Tag } from 'lucide-react'
import FlowGraph from '../components/flow/FlowGraph.jsx'
import WhatFlowAILearned from '../learning-graph/WhatFlowAILearned.jsx'
import PipelineStrip from '../components/flow/PipelineStrip.jsx'
import GlassSidebar from '../components/flow/GlassSidebar.jsx'
import KpiRow from '../components/flow/KpiRow.jsx'
import VideoPlayerModal from '../components/content/VideoPlayerModal.jsx'
import ArticleReader from '../components/content/ArticleReader.jsx'
import NodeVoicePanel from '../components/flow/NodeVoicePanel.jsx'
import { useGraph } from '../store/useGraph.js'
import { useSeed } from '../store/useSeed.js'
import { useStoreSelector } from '../store/useStore.js'
import { subscribeVoicePlaying } from '../lib/voice/player.js'


const LABELS_KEY = 'flowagent.graph.showLabels'

/**
 * Compact on/off switch, sized for the network toolbar. Same teal-on /
 * grey-off semantics and the same `role="switch"` contract as the settings
 * toggles, at the scale of a 12-unit-tall bar.
 */
function MiniToggle({ on, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-[14px] w-[26px] shrink-0 rounded-full transition-colors ${
        on ? 'bg-[rgba(45,212,191,0.55)]' : 'bg-[rgba(255,255,255,0.14)]'
      }`}
    >
      <span
        className={`absolute top-[2px] h-[10px] w-[10px] rounded-full bg-white transition-all ${
          on ? 'left-[14px]' : 'left-[2px]'
        }`}
      />
    </button>
  )
}

export default function FlowAgent() {
  const navigate = useNavigate()
  const { nodes, edges } = useGraph()
  const { topics, content, contentById } = useSeed()
  const saves         = useStoreSelector(s => s.saves)
  const follows       = useStoreSelector(s => s.follows)
  const documents     = useStoreSelector(s => s.documents)
  const userTopics    = useStoreSelector(s => s.userTopics)
  const manualContent = useStoreSelector(s => s.manualContent)
  const memoryEntries = useStoreSelector(s => s.memoryEntries)

  const [selectedNodeId, setSelectedNodeId] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')

  // A display preference, so it survives navigating away and back. Default
  // off: at this node count the labels overlap into a solid block of text and
  // hide the topology the graph exists to show. Nothing is lost by starting
  // clean — the switch is in the toolbar and hovering any node still names it.
  const [showLabels, setShowLabels] = useState(() => {
    try { return localStorage.getItem(LABELS_KEY) === 'true' } catch { return false }
  })
  useEffect(() => {
    try { localStorage.setItem(LABELS_KEY, String(showLabels)) } catch { /* private mode / quota */ }
  }, [showLabels])

  const [openVideo, setOpenVideo] = useState(null)
  const [openArticle, setOpenArticle] = useState(null)

  // True while the assistant's voice is currently speaking — drives the soft
  // glow / flicker on the graph edges so the network "breathes" with the AI.
  const [voiceActive, setVoiceActive] = useState(false)
  useEffect(() => subscribeVoicePlaying(setVoiceActive), [])

  // Fullscreen state machine: idle → expanding → full → shrinking → idle
  const FS_DURATION = 420
  const networkRef = useRef(null)
  const [fsPhase, setFsPhase] = useState('idle')
  const [capturedRect, setCapturedRect] = useState(null)
  const isFs = fsPhase !== 'idle'

  function enterFullscreen() {
    if (fsPhase !== 'idle') return
    const el = networkRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setCapturedRect({
      top: r.top,
      left: r.left,
      right: window.innerWidth - r.right,
      bottom: window.innerHeight - r.bottom,
    })
    setFsPhase('expanding')
    requestAnimationFrame(() => {
      requestAnimationFrame(() => setFsPhase('full'))
    })
  }

  function exitFullscreen() {
    if (fsPhase !== 'full') return
    setFsPhase('shrinking')
    setTimeout(() => {
      setFsPhase('idle')
      setCapturedRect(null)
    }, FS_DURATION)
  }

  useEffect(() => {
    if (fsPhase !== 'full') return
    function onKey(e) { if (e.key === 'Escape') exitFullscreen() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fsPhase])

  const fsTransition = `top ${FS_DURATION}ms cubic-bezier(0.4, 0, 0.2, 1), left ${FS_DURATION}ms cubic-bezier(0.4, 0, 0.2, 1), right ${FS_DURATION}ms cubic-bezier(0.4, 0, 0.2, 1), bottom ${FS_DURATION}ms cubic-bezier(0.4, 0, 0.2, 1), border-radius ${FS_DURATION}ms cubic-bezier(0.4, 0, 0.2, 1)`

  const networkStyle = !isFs
    ? {
        position: 'relative',
        width: '100%',
        height: '100%',
        background: '#05070f',
        borderColor: 'var(--color-bg-glass-strong)',
        borderRadius: 'var(--radius-xl)',
        boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)',
      }
    : {
        position: 'fixed',
        zIndex: 100,
        background: '#05070f',
        borderColor: 'var(--color-bg-glass-strong)',
        boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)',
        transition: fsTransition,
        ...(fsPhase === 'full'
          ? { top: 0, left: 0, right: 0, bottom: 0, borderRadius: 0 }
          : {
              top: capturedRect?.top ?? 0,
              left: capturedRect?.left ?? 0,
              right: capturedRect?.right ?? 0,
              bottom: capturedRect?.bottom ?? 0,
              borderRadius: 'var(--radius-xl)',
            }),
      }

  function onNodeClick(id) {
    setSelectedNodeId(id || null)
  }

  function onPrimaryAction(node) {
    if (!node) return
    if (node.type === 'video') {
      setOpenVideo(contentById(node.id))
      return
    }
    if (node.type === 'article') {
      setOpenArticle(contentById(node.id))
      return
    }
    if (node.type === 'social_post') {
      const item = contentById(node.id)
      if (item?.url) window.open(item.url, '_blank', 'noopener,noreferrer')
    }
  }

  const followedCount = Object.keys(follows).length
  const savedCount = Object.keys(saves).length
  const userDocs = Object.values(documents || {})
  const userTopicCount = Object.keys(userTopics || {}).length
  const totalTopics = topics.length + userTopicCount
  const videos   = content.filter((c) => c.type === 'video').length   + userDocs.filter((d) => d.type === 'video').length
  const articles = content.filter((c) => c.type === 'article').length + userDocs.filter((d) => d.type === 'article').length
  const posts    = content.filter((c) => c.type === 'social_post').length + userDocs.filter((d) => d.type === 'social_post').length
  // Documents & PDFs — uploaded/pasted files (sourceType: upload | ai_summary | web)
  const docCount = userDocs.length
  const pdfCount = userDocs.filter((d) => d.mimeType === 'application/pdf').length
  const totalContent = content.length + userDocs.length

  // Distinct platforms / source types across seed content + user docs.
  const sourcePlatforms = new Set(
    [...content, ...userDocs].map((c) => c.platform ?? c.sourceType ?? c.source).filter(Boolean)
  )
  const sourceCount = sourcePlatforms.size
  const sourceSub   = sourceCount > 0 ? [...sourcePlatforms].slice(0, 3).join(' · ') : undefined

  const kpis = [
    { label: 'Followed topics', value: followedCount, live: true, sub: `of ${totalTopics}`, spark: followedCount / Math.max(1, totalTopics), color: '#d946ef' },
    { label: 'Total content',   value: totalContent,  live: userDocs.length > 0, spark: Math.min(1, totalContent / 50),                     color: '#14b8a6' },
    { label: 'Saved items',     value: savedCount,    live: true, spark: Math.min(1, savedCount / Math.max(1, totalContent)),                color: '#a855f7' },
    { label: 'Sources tracked', value: sourceCount, sub: sourceSub, spark: Math.min(1, sourceCount / 5),                                    color: '#06b6d4' },
    { label: 'Videos',          value: videos,   live: userDocs.some((d) => d.type === 'video'),        spark: videos   / Math.max(1, totalContent), color: '#ec4899' },
    { label: 'Articles',        value: articles, live: userDocs.some((d) => d.type === 'article'),      spark: articles / Math.max(1, totalContent), color: '#6366f1' },
    { label: 'Posts',           value: posts,    live: userDocs.some((d) => d.type === 'social_post'),  spark: posts    / Math.max(1, totalContent), color: '#8b5cf6' },
    { label: 'Docs & PDFs',     value: docCount, live: docCount > 0, sub: pdfCount > 0 ? `${pdfCount} PDF${pdfCount !== 1 ? 's' : ''}` : undefined, spark: Math.min(1, docCount / 20), color: '#f97316' },
  ]

  const retainCount = savedCount + Object.keys(memoryEntries || {}).length
  const hasUserData =
    Object.keys(userTopics || {}).length > 0 ||
    Object.keys(documents || {}).length > 0 ||
    Object.keys(manualContent || {}).length > 0

  return (
    <div className="p-6 space-y-6">
      <header className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
            <LayoutDashboard size={20} className="text-[color:var(--color-topic)]" /> Flow Graph
          </h1>
          <p className="text-sm text-[color:var(--color-text-secondary)] mt-1 max-w-2xl">
            The relational context network for your topic intelligence — typed, weighted, and learning from what you save and view.
          </p>
        </div>
        <span className="chip border-[color:var(--color-creator)]/40 bg-[color:var(--color-creator)]/10 text-[color:var(--color-creator)]">
          <span className="w-1.5 h-1.5 rounded-full bg-[color:var(--color-creator)] animate-pulse" />
          {hasUserData ? 'Live · personal' : 'Live · seed'}
        </span>
      </header>

      <div className="relative" style={{ height: '55vh', minHeight: 380 }}>
        <div
          ref={networkRef}
          className="flex flex-col overflow-hidden border"
          style={networkStyle}
        >
          <GlassSidebar
            nodes={nodes}
            edges={edges}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            selectedNodeId={selectedNodeId}
            setSelectedNodeId={setSelectedNodeId}
            onPrimaryAction={onPrimaryAction}
          />
          <div className="px-6 h-12 border-b flex items-center justify-between flex-shrink-0" style={{ borderColor: 'var(--color-bg-glass-strong)', background: 'rgba(255,255,255,0.02)' }}>
            <h2 className="text-[13px] font-semibold text-white/70 tracking-wide">Network</h2>
            <div className="flex items-center gap-3">
              <span className="text-[10px] text-white/30">Drag to rotate · Shift+drag to pan · Click a node to inspect</span>
              <label className="flex items-center gap-1.5 cursor-pointer select-none" title={showLabels ? 'Hide node labels' : 'Show node labels'}>
                <Tag size={11} className={showLabels ? 'text-white/55' : 'text-white/25'} />
                <span className={`text-[10px] ${showLabels ? 'text-white/55' : 'text-white/25'}`}>Labels</span>
                <MiniToggle on={showLabels} onChange={setShowLabels} label="Show node labels" />
              </label>
              <button
                onClick={isFs ? exitFullscreen : enterFullscreen}
                className="text-white/40 hover:text-white/80 transition-colors p-1 rounded hover:bg-white/5"
                aria-label={isFs ? 'Exit fullscreen' : 'Enter fullscreen'}
              >
                {fsPhase === 'full' ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
            </div>
          </div>
          <div className="flex-1 min-h-0 relative">
            <FlowGraph
              nodes={nodes}
              edges={edges}
              selectedNodeId={selectedNodeId}
              onNodeClick={onNodeClick}
              voiceActive={voiceActive}
              showLabels={showLabels}
            />
            {/* Voice + closed-captions panel — appears on the right whenever
                a node is selected. Auto-speaks if Voice responses are enabled. */}
            <NodeVoicePanel
              node={selectedNodeId ? nodes.find((n) => n.id === selectedNodeId) : null}
              autoplay
              onClose={() => setSelectedNodeId(null)}
            />
          </div>
        </div>
      </div>

      <PipelineStrip counts={{ discover: followedCount, parse: totalContent, classify: edges.length, retain: retainCount }} />

      <KpiRow items={kpis} />

      {/* The graph shows what FlowAgent believes; this shows what it learned.
          Both belong on this page — a knowledge view with no record of change
          cannot demonstrate that anything is being learned at all.

          It sits last because it is a log: the graph and the live counts above
          are the state of things now, and this is the record of how they got
          there. Reading downwards goes from what is true to why. */}
      <div className="mt-4">
        <WhatFlowAILearned onFocusNode={(id) => setSelectedNodeId(id)} />
      </div>

      <VideoPlayerModal item={openVideo} onClose={() => setOpenVideo(null)} />
      <ArticleReader item={openArticle} onClose={() => setOpenArticle(null)} />
    </div>
  )
}
