/**
 * MCPUseCasesPage — Flow AI use cases reference page. v2
 *
 * Shows what Flow AI can do right now (no integration, Telegram, Daemon, Docker),
 * what Memory enables, what's coming in Phase 3, and how the approval model works.
 */

import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Sparkles,
  MessageCircle,
  Monitor,
  Container,
  Brain,
  Clock,
  CheckCircle2,
  AlertCircle,
  ChevronRight,
  Lock,
  Eye,
  Send,
  Pencil,
  Video,
  Image,
  Copy,
  Check,
} from 'lucide-react'
import { isConnected as higgsfieldConnected, onHiggsfieldKeyChange } from '../../lib/higgsfieldConfig.js'
import { FAL_CONFIG, onFalKeyChange } from '../../lib/falConfig.js'
import { useStore } from '../../store/useStore.js'
import { useMCPIntegrations } from '../hooks/useMCPIntegrations.js'

// ─── data ─────────────────────────────────────────────────────────────────────

const WORKING_SECTIONS = [
  {
    id: 'reasoning',
    icon: Sparkles,
    color: 'text-purple-400',
    bg: 'bg-purple-500/5',
    border: 'border-purple-500/20',
    label: 'Reasoning & Research',
    sublabel: 'No integrations required — just chat',
    badge: null,
    items: [
      {
        use: 'Explain a signal or strategy',
        prompts: [
          'What does VWAP Reclaim mean and when is it reliable?',
          'Explain the 3-8-13 EMA setup and how to use it for entries',
          "What's the difference between a bull flag and a pennant?",
        ],
        approval: null,
      },
      {
        use: 'Summarise a topic or concept',
        prompts: [
          'Summarise what I should know about options flow before market open',
          'Give me a quick overview of how AI agent infrastructure is evolving',
          'What do I need to understand about the current macro environment?',
        ],
        approval: null,
      },
      {
        use: 'Break down news impact',
        prompts: [
          'How does a Fed rate hold affect tech stocks short-term?',
          'NVDA just beat earnings — what sectors does this lift?',
          'Tariffs were raised on semiconductors — how does this affect my AI topic?',
        ],
        approval: null,
      },
      {
        use: 'Compare two tickers',
        prompts: [
          'Compare NVDA vs AMD momentum setups right now',
          'Which looks stronger technically — MSFT or GOOGL this week?',
          'Compare the risk/reward of TSLA vs RIVN for a swing trade',
        ],
        approval: null,
      },
      {
        use: 'Draft a trading plan',
        prompts: [
          'Help me build a rules-based plan for ORB breakouts',
          'Create a simple morning routine checklist before I start trading',
          'Draft a position sizing framework for a $50k account',
        ],
        approval: null,
      },
      {
        use: 'Explain a pending order',
        prompts: [
          'Why is my QQQ bracket order still pending?',
          'My limit order didn\'t fill during the spike — what happened?',
          'What\'s the difference between a stop-limit and a stop-market order?',
        ],
        approval: null,
      },
      {
        use: 'Debug a signal',
        prompts: [
          'My AMZN signal fired but the order didn\'t fill — what happened?',
          'The scanner triggered but price moved before I could enter — how do I fix this?',
          'My trailing stop moved too early — how should I have set it up?',
        ],
        approval: null,
      },
    ],
  },
  {
    id: 'telegram',
    icon: MessageCircle,
    color: 'text-sky-400',
    bg: 'bg-sky-500/5',
    border: 'border-sky-500/20',
    label: 'Telegram',
    sublabel: 'Send messages and reports to your Telegram',
    badge: 'Connected',
    items: [
      {
        use: 'Send yourself a daily summary',
        prompts: [
          'Send me a Telegram with today\'s open positions and P&L',
          'Message me my top 3 signals from today\'s scan',
          'Send a Telegram digest of my AI topic alerts from the last 24 hours',
        ],
        approval: true,
      },
      {
        use: 'Alert on a trade outcome',
        prompts: [
          'Message me on Telegram when this trade closes',
          'Alert me on Telegram if NVDA drops more than 2% today',
          'Notify me when my pending order fills',
        ],
        approval: true,
      },
      {
        use: 'Push a research digest',
        prompts: [
          'Summarise my AI topic signals and send to Telegram',
          'Send me the top 5 articles in my FlowMap research queue',
          'Push a morning brief with today\'s key market catalysts to Telegram',
        ],
        approval: true,
      },
      {
        use: 'Send a document link',
        prompts: [
          'Forward this article to my Telegram',
          'Send a link to this analysis to my Telegram channel',
          'Message me the URL of the current page on Telegram',
        ],
        approval: true,
      },
    ],
  },
  {
    id: 'daemon',
    icon: Monitor,
    color: 'text-emerald-400',
    bg: 'bg-emerald-500/5',
    border: 'border-emerald-500/20',
    label: 'Local Daemon',
    sublabel: 'Live trading data from your FlowMap daemon',
    badge: 'Connected',
    items: [
      {
        use: 'Check open positions',
        prompts: [
          'What positions do I have open right now?',
          'Show me my current exposure by sector',
          'Which of my positions is the biggest winner today?',
        ],
        approval: false,
      },
      {
        use: 'Check daily P&L',
        prompts: [
          'How am I doing today? Show my P&L',
          'What\'s my biggest winner and loser today?',
          'Show me my realised vs unrealised P&L',
        ],
        approval: false,
      },
      {
        use: 'View pending orders',
        prompts: [
          'What orders are still pending?',
          'Show me all my limit orders that haven\'t filled',
          'Are any of my stop-losses at risk of being triggered today?',
        ],
        approval: false,
      },
      {
        use: 'Cancel a pending order',
        prompts: [
          'Cancel my QQQ bracket order',
          'Remove all my pending limit orders on TSLA',
          'Cancel the stop order I placed this morning',
        ],
        approval: true,
      },
      {
        use: 'Trigger a research sweep',
        prompts: [
          'Run a fresh scan on my AI topic',
          'Kick off a new research sweep for semiconductor stocks',
          'Rescan my watchlist and show me new signals',
        ],
        approval: true,
      },
      {
        use: 'Check watchlist',
        prompts: [
          "What's on my watchlist?",
          'Which watchlist stocks are up more than 2% today?',
          'Any earnings coming up for my watchlist tickers?',
        ],
        approval: false,
      },
    ],
  },
  {
    id: 'docker',
    icon: Container,
    color: 'text-orange-400',
    bg: 'bg-orange-500/5',
    border: 'border-orange-500/20',
    label: 'Docker MCP Servers',
    sublabel: 'Dynamic — discovers tools at runtime',
    badge: 'Connected',
    items: [
      {
        use: 'Web search',
        prompts: [
          'Search the web for the latest news on AI infrastructure stocks',
          'Find recent analyst upgrades and downgrades for semiconductor ETFs',
          "Look up today's key economic data releases",
        ],
        approval: false,
      },
      {
        use: 'Code execution',
        prompts: [
          'Run this Python snippet and show me the output',
          'Calculate the Sharpe ratio for these 20 trades: [paste data]',
          'Plot my P&L curve for the past month',
        ],
        approval: true,
      },
      {
        use: 'Database queries',
        prompts: [
          'Query the local DB for signals from the last 7 days',
          'Show me the top 10 signals by score this week',
          'How many trades have I made in each sector this month?',
        ],
        approval: false,
      },
      {
        use: 'File I/O',
        prompts: [
          'Read my exported trades CSV and calculate net P&L',
          'Save today\'s research digest to a markdown file',
          'Load my watchlist file and show me all tickers',
        ],
        approval: false,
      },
      {
        use: 'Generate a video (InVideo)',
        prompts: [
          'Generate a video from this script: [paste your script]',
          'Create a short explainer video about my AI signals strategy',
          "Make a 30-second summary video of this week's top stories",
        ],
        approval: true,
      },
    ],
    note: 'Available tools depend on which Docker MCP servers you have running. Flow AI discovers them automatically.',
  },
]

const HIGGSFIELD_SECTION = {
  id: 'higgsfield',
  icon: Video,
  color: 'text-pink-400',
  bg: 'bg-pink-500/5',
  border: 'border-pink-500/20',
  label: 'Higgsfield AI',
  sublabel: 'Image and video generation from Flow AI',
  badge: 'Connected',
  items: [
    {
      use: 'Generate an image from a topic',
      prompts: [
        'Generate a cover image for my AI infrastructure research topic',
        'Create a dramatic image representing the semiconductor supply chain',
        'Make an image that visualises exponential AI growth',
      ],
      approval: true,
    },
    {
      use: 'Create a text-to-video clip',
      prompts: [
        'Make a short video showing the growth of AI chip stocks in 2025',
        'Generate a 5-second cinematic clip of a trading floor at market open',
        'Create a looping animation representing data flowing through a neural network',
      ],
      approval: true,
    },
    {
      use: 'Animate a chart or screenshot',
      prompts: [
        'Turn this candlestick screenshot into a short video',
        'Animate this chart image into a zooming video',
      ],
      approval: true,
    },
    {
      use: 'Check generation progress',
      prompts: [
        "What's the status of my last Higgsfield job?",
        'Show me my recent Higgsfield generations',
      ],
      approval: false,
    },
  ],
  note: undefined,
}

const FALAI_SECTION = {
  id: 'falai',
  icon: Image,
  color: 'text-violet-400',
  bg: 'bg-violet-500/5',
  border: 'border-violet-500/20',
  label: 'Fal.ai',
  sublabel: 'Wan 2.1 video generation — text-to-video and image-to-video',
  badge: 'Connected',
  items: [
    {
      use: 'Generate a video from a prompt',
      prompts: [
        'Generate a 5-second video of a trading floor during a market crash',
        'Create a short cinematic clip of a futuristic data centre',
        'Make a video of glowing financial charts scrolling across screens',
      ],
      approval: true,
    },
    {
      use: 'Animate an image into video',
      prompts: [
        'Convert this chart image to a looping video animation',
        'Animate this screenshot with a slow zoom and light motion',
      ],
      approval: true,
    },
    {
      use: 'Check a video job',
      prompts: [
        'Is my Fal.ai video generation done yet?',
        'Show me the status of my last Fal.ai job',
      ],
      approval: false,
    },
  ],
  note: undefined,
}

const BUFFER_SECTION = {
  id: 'buffer',
  icon: Send,
  color: 'text-blue-400',
  bg: 'bg-blue-500/5',
  border: 'border-blue-500/20',
  label: 'Buffer',
  sublabel: 'Schedule and publish social posts from any workflow',
  badge: 'Connected',
  note: undefined,
  items: [
    {
      use: 'Schedule a post from research',
      prompts: [
        'Turn my latest AI infrastructure signal into a LinkedIn post and queue it in Buffer',
        'Draft a tweet thread from this topic summary and schedule it for tomorrow morning',
        'Take this research highlight and schedule it as an Instagram caption in Buffer',
      ],
      approval: true,
    },
    {
      use: 'Check your post queue',
      prompts: [
        "What posts do I have scheduled in Buffer this week?",
        'Show me my pending Buffer queue for LinkedIn',
        'How many posts are queued across my Buffer profiles?',
      ],
      approval: false,
    },
    {
      use: 'Publish an insight immediately',
      prompts: [
        'Publish this market observation to my Twitter profile right now',
        'Send this one-liner to LinkedIn immediately — no queue',
        'Post this breaking signal to my Buffer profile now',
      ],
      approval: true,
    },
    {
      use: 'Delete a queued post',
      prompts: [
        'Remove the last post I queued in Buffer',
        "Delete the LinkedIn post I scheduled for Friday — it's no longer relevant",
        'Clear all queued Buffer posts for this week',
      ],
      approval: true,
    },
  ],
}

const MEMORY_ITEMS = [
  {
    use: 'Set a research preference',
    prompts: [
      'Always prioritise AI/automation signals over other topics',
      'Focus on US tech stocks only — ignore international markets',
      'Show me both bullish and bearish perspectives for every topic',
    ],
  },
  {
    use: 'Define a personal rule',
    prompts: [
      'Never suggest trades with more than 2% account risk',
      'Always remind me to check earnings dates before suggesting entries',
      "Don't recommend trades in the last 30 minutes of market close",
    ],
  },
  {
    use: 'Save a personal fact',
    prompts: [
      'My paper account balance is $100,000',
      'I trade on a 15-minute timeframe primarily',
      'My broker is Alpaca Paper Trading',
    ],
  },
  {
    use: 'Store a stack preference',
    prompts: [
      'I prefer React + TypeScript for any code you write',
      'Use Python for all data analysis scripts',
      'Keep code examples concise — I understand the basics',
    ],
  },
  {
    use: 'Save a trading rule',
    prompts: [
      'I only trade during the first 90 minutes of market open',
      'I never hold positions overnight',
      "I only trade stocks with average daily volume above 1 million",
    ],
  },
]

const COMING_SOON = [
  {
    icon: '📧',
    label: 'Gmail',
    items: ['Search your inbox by topic or sender', 'Draft and send emails (with your approval)', 'Summarise email threads'],
  },
  {
    icon: '📅',
    label: 'Google Calendar',
    items: ['List upcoming events', 'Create new events from AI suggestions', 'Cancel events'],
  },
  {
    icon: '📄',
    label: 'Google Docs',
    items: ['Read a document', 'Append notes or summaries to an existing doc', 'Create a new doc from AI output'],
  },
  {
    icon: '💾',
    label: 'Google Drive',
    items: ['List files in a folder', 'Upload a file or AI-generated content', 'Organise into folders'],
  },
  {
    icon: '🎨',
    label: 'Figma',
    items: ['Inspect layers, frames, and file structure', 'Read comments on a file', 'Extract design tokens'],
  },
]

const APPROVAL_TIERS = [
  {
    Icon: Eye,
    color: 'text-emerald-400',
    bg: 'bg-emerald-500/5',
    border: 'border-emerald-500/20',
    level: 'Read',
    examples: 'Checking positions, searching content, reading docs',
    behaviour: 'Runs automatically',
  },
  {
    Icon: Pencil,
    color: 'text-amber-400',
    bg: 'bg-amber-500/5',
    border: 'border-amber-500/20',
    level: 'Write',
    examples: 'Creating events, saving articles, editing docs',
    behaviour: 'Asks for your approval',
  },
  {
    Icon: Send,
    color: 'text-red-400',
    bg: 'bg-red-500/5',
    border: 'border-red-500/20',
    level: 'Publish',
    examples: 'Sending messages, cancelling orders, triggering research',
    behaviour: 'Asks for your approval',
  },
]

// ─── sub-components ───────────────────────────────────────────────────────────

function ApprovalPill({ approval }: { approval: boolean | null }) {
  if (approval === null) return null
  if (approval) {
    return (
      <span className="flex items-center gap-1 text-[10px] font-medium text-amber-400/80 whitespace-nowrap">
        <AlertCircle size={10} />
        Approval
      </span>
    )
  }
  return (
    <span className="flex items-center gap-1 text-[10px] font-medium text-emerald-400/80 whitespace-nowrap">
      <CheckCircle2 size={10} />
      Auto
    </span>
  )
}

function UseCaseRow({ use, prompts, approval }: { use: string; prompts: string[]; approval: boolean | null }) {
  const [open, setOpen] = useState(false)
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null)
  const navigate = useNavigate()
  const { createConversation } = useStore()

  function handleTry(e: React.MouseEvent, prompt: string) {
    e.stopPropagation()
    const conv = createConversation()
    navigate(`/chat/${conv.id}`, { state: { autoSend: prompt } })
  }

  function handleCopy(e: React.MouseEvent, prompt: string, idx: number) {
    e.stopPropagation()
    navigator.clipboard.writeText(prompt)
    setCopiedIdx(idx)
    setTimeout(() => setCopiedIdx(null), 1500)
  }

  return (
    <div className="border-b border-white/[0.04] last:border-0">
      {/* Clickable header row */}
      <button
        onClick={() => setOpen((v) => !v)}
        className="group w-full flex items-start gap-3 py-2.5 text-left cursor-pointer rounded-lg"
      >
        <ChevronRight
          size={12}
          className={`mt-[3px] flex-shrink-0 transition-all duration-150 ${open ? 'rotate-90 text-white/50' : 'text-white/20 group-hover:text-white/40'}`}
        />
        <div className="flex-1 min-w-0">
          <div className="text-[13px] text-white/80 font-medium leading-snug">{use}</div>
          {!open && (
            <div className="mt-0.5 text-[11px] text-white/35 italic truncate">"{prompts[0]}"</div>
          )}
        </div>
        <ApprovalPill approval={approval} />
      </button>

      {/* Expanded prompts — each with Copy + Try buttons */}
      {open && (
        <div className="pb-3 pl-5 pr-1 space-y-1.5">
          {prompts.map((p, i) => (
            <div
              key={i}
              className="group/prompt flex items-start gap-2 rounded-lg px-3 py-2.5"
              style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}
            >
              <Sparkles size={10} className="mt-[3px] flex-shrink-0 text-indigo-400/30 group-hover/prompt:text-indigo-400/60 transition-colors" />
              <p className="flex-1 min-w-0 text-[12px] leading-relaxed italic" style={{ color: 'rgba(255,255,255,0.55)' }}>
                "{p}"
              </p>
              <div className="flex-shrink-0 flex items-center gap-1.5 opacity-0 group-hover/prompt:opacity-100 transition-opacity">
                <button
                  onClick={(e) => handleCopy(e, p, i)}
                  title="Copy prompt"
                  className="flex items-center justify-center w-6 h-6 rounded-md transition-colors"
                  style={{ color: copiedIdx === i ? '#86efac' : 'rgba(255,255,255,0.35)', background: 'rgba(255,255,255,0.06)' }}
                >
                  {copiedIdx === i ? <Check size={10} /> : <Copy size={10} />}
                </button>
                <button
                  onClick={(e) => handleTry(e, p)}
                  className="flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-md transition-colors"
                  style={{ color: '#a5b4fc', background: 'rgba(165,180,252,0.08)' }}
                >
                  Try →
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function SectionCard({
  icon: Icon, color, bg, border, label, sublabel, badge, items, note,
}: typeof WORKING_SECTIONS[0]) {
  return (
    <div className={`rounded-xl ${bg} overflow-hidden`}>
      {/* header */}
      <div className="flex items-center gap-3 px-5 py-4 border-b border-white/[0.06]">
        <div className={`p-2 rounded-lg ${bg}`}>
          <Icon size={18} className={color} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[16px] font-semibold text-white">{label}</span>
            {badge && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                {badge}
              </span>
            )}
          </div>
          <div className="text-[12px] text-white/40 mt-0.5">{sublabel}</div>
        </div>
      </div>

      {/* rows */}
      <div className="px-4 py-1">
        {items.map((item) => (
          <UseCaseRow key={item.use} {...item} />
        ))}
      </div>

      {/* note */}
      {note && (
        <div className="px-4 pb-3">
          <p className="text-[11px] text-white/35 italic">{note}</p>
        </div>
      )}
    </div>
  )
}

// ─── page ─────────────────────────────────────────────────────────────────────

export default function MCPUseCasesPage() {
  const [hasHiggsfield, setHasHiggsfield] = useState(() => higgsfieldConnected())
  const [hasFalai,      setHasFalai     ] = useState(() => Boolean(FAL_CONFIG.key))
  const { integrations } = useMCPIntegrations()

  useEffect(() => {
    const u1 = onHiggsfieldKeyChange(() => setHasHiggsfield(higgsfieldConnected()))
    const u2 = onFalKeyChange((k)          => setHasFalai(Boolean(k)))
    return () => { u1(); u2() }
  }, [])

  const hasBuffer = integrations.some((i) => i.id === 'integ_buffer' && i.status === 'connected')

  const activeSections = [
    ...WORKING_SECTIONS,
    ...(hasHiggsfield ? [HIGGSFIELD_SECTION] : []),
    ...(hasFalai      ? [FALAI_SECTION]      : []),
    ...(hasBuffer     ? [BUFFER_SECTION]     : []),
  ]

  return (
    <div className="p-6 max-w-4xl mx-auto">
      {/* hero */}
      <div className="mb-8">
        <div className="flex items-center gap-2.5 mb-1.5">
          <Sparkles size={18} className="text-purple-400" />
          <h1 className="text-[18px] font-semibold text-white">Flow AI — What Can It Do For You?</h1>
        </div>
        <p className="text-[13px] text-white/45 leading-relaxed max-w-2xl">
          A complete reference of every task Flow AI can handle today, what integrations each one needs,
          and whether it will ask for your approval before acting.
        </p>
      </div>

      {/* ── WORKING TODAY ── */}
      <section className="mb-10">
        <div className="flex items-center gap-2 mb-4">
          <CheckCircle2 size={14} className="text-emerald-400" />
          <h2 className="text-[13px] font-semibold text-white uppercase tracking-wider">Working Today</h2>
        </div>
        <div className="grid gap-4">
          {activeSections.map((s) => (
            <SectionCard key={s.id} {...s} />
          ))}
        </div>
      </section>

      {/* ── MEMORY ── */}
      <section className="mb-10">
        <div className="flex items-center gap-2 mb-4">
          <Brain size={14} className="text-violet-400" />
          <h2 className="text-[13px] font-semibold text-white uppercase tracking-wider">Memory</h2>
          <span className="text-[11px] text-white/35">— persists across every conversation</span>
        </div>
        <div className="rounded-xl bg-violet-500/5 overflow-hidden">
          <div className="flex items-center gap-3 px-5 py-4 border-b border-white/[0.06]">
            <div className="p-2 rounded-lg bg-violet-500/5">
              <Brain size={18} className="text-violet-400" />
            </div>
            <div>
              <span className="text-[16px] font-semibold text-white">Persistent Context</span>
              <p className="text-[12px] text-white/40 mt-0.5">Tell Flow AI something once — it remembers forever</p>
            </div>
          </div>
          <div className="px-4 py-1">
            {MEMORY_ITEMS.map((item) => (
              <UseCaseRow key={item.use} use={item.use} prompts={item.prompts} approval={null} />
            ))}
          </div>
          <div className="px-4 pb-3">
            <p className="text-[11px] text-white/35 italic">
              Memory is categorised automatically (research_focus, personal_rule, behavior…) and injected into every AI response.
            </p>
          </div>
        </div>
      </section>

      {/* ── COMING SOON ── */}
      <section className="mb-10">
        <div className="flex items-center gap-2 mb-4">
          <Clock size={14} className="text-white/40" />
          <h2 className="text-[13px] font-semibold text-white uppercase tracking-wider">Coming Soon</h2>
          <span className="text-[11px] text-white/35">— Phase 3, needs OAuth</span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {COMING_SOON.map((cs) => (
            <div
              key={cs.label}
              className="rounded-xl bg-white/[0.02] p-4"
            >
              <div className="flex items-center gap-2 mb-3">
                <span className="text-[18px]">{cs.icon}</span>
                <div>
                  <div className="text-[12px] font-semibold text-white/70">{cs.label}</div>
                  <div className="flex items-center gap-1 mt-0.5">
                    <Lock size={9} className="text-white/25" />
                    <span className="text-[10px] text-white/25">OAuth required</span>
                  </div>
                </div>
              </div>
              <ul className="space-y-1.5">
                {cs.items.map((item) => (
                  <li key={item} className="flex items-start gap-1.5">
                    <span className="mt-[5px] w-1 h-1 rounded-full bg-white/20 flex-shrink-0" />
                    <span className="text-[11px] text-white/40 leading-snug">{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* ── APPROVAL MODEL ── */}
      <section className="mb-8">
        <div className="flex items-center gap-2 mb-4">
          <Lock size={14} className="text-white/40" />
          <h2 className="text-[13px] font-semibold text-white uppercase tracking-wider">How Approval Works</h2>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {APPROVAL_TIERS.map(({ Icon, color, bg, border, level, examples, behaviour }) => (
            <div key={level} className={`rounded-xl ${bg} p-4`}>
              <div className="flex items-center gap-2 mb-2">
                <Icon size={14} className={color} />
                <span className={`text-[13px] font-semibold ${color}`}>{level}</span>
              </div>
              <p className="text-[11px] text-white/50 leading-snug mb-2">{examples}</p>
              <div className="text-[11px] font-medium text-white/70">{behaviour}</div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[11px] text-white/35 leading-relaxed">
          You see a confirmation prompt before anything is written or sent. You can always say no.
          All tool calls are logged in the MCP execution history. Maximum 15 reasoning steps per turn.
        </p>
      </section>
    </div>
  )
}
