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
  Plug,
} from 'lucide-react'
import { getProviderStatus } from '../../lib/mediaGeneration.js'
import { useStore } from '../../store/useStore.js'
import { useMCPIntegrations } from '../hooks/useMCPIntegrations.js'
import { ConnectionsSubNav } from '../components/ConnectionsSubNav.js'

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
        use: 'Explain a topic or concept',
        prompts: [
          'Give me a quick overview of how AI agent infrastructure is evolving',
          'What are the key trends shaping the creator economy right now?',
          'Explain the difference between RAG and fine-tuning for LLMs',
        ],
        approval: null,
      },
      {
        use: 'Summarise and synthesise research',
        prompts: [
          'Summarise the key signals from my AI infrastructure topic this week',
          'What patterns are emerging across my saved articles?',
          'Distil the most important takeaways from my recent research saves',
        ],
        approval: null,
      },
      {
        use: 'Analyse an opportunity or idea',
        prompts: [
          'What are the strongest market signals for building in the AI automation space?',
          'Analyse this startup idea — what are the risks and opportunities?',
          'What would make this topic worth investing more research time in?',
        ],
        approval: null,
      },
      {
        use: 'Draft content from research',
        prompts: [
          'Turn my latest research signals into a LinkedIn post draft',
          'Write a 3-sentence insight summary I can post on X',
          'Draft a short thread about the trends I\'ve been tracking this week',
        ],
        approval: null,
      },
      {
        use: 'Plan next steps',
        prompts: [
          'Based on my research, what should I focus on building next?',
          'Recommend 3 topics I should start tracking based on my current interests',
          'What actions should I take from this week\'s research findings?',
        ],
        approval: null,
      },
      {
        use: 'Evaluate a workflow or process',
        prompts: [
          'Review my weekly content workflow and suggest improvements',
          'Is there a faster way to turn research signals into published posts?',
          'How can I make my research-to-action pipeline more efficient?',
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
        use: 'Send yourself a daily research digest',
        prompts: [
          'Send me a Telegram digest of my top research signals from the last 24 hours',
          'Message me a summary of what I\'ve saved and tracked this week',
          'Push a morning brief with my top 3 topic highlights to Telegram',
        ],
        approval: true,
      },
      {
        use: 'Get notified on key events',
        prompts: [
          'Alert me on Telegram when a new signal matches my AI infrastructure topic',
          'Notify me when a workflow finishes running',
          'Message me when this research sweep is complete',
        ],
        approval: true,
      },
      {
        use: 'Push content drafts for review',
        prompts: [
          'Send the LinkedIn post draft to my Telegram for review',
          'Push today\'s content ideas to Telegram so I can approve from my phone',
          'Send me the top 5 articles from my research queue on Telegram',
        ],
        approval: true,
      },
      {
        use: 'Share a link or document',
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
    sublabel: 'Live trading data from your FlowAgent daemon',
    badge: 'Connected',
    items: [
      {
        use: 'Check research status',
        prompts: [
          'What topics am I currently tracking?',
          'Show me signals from the last 24 hours across all topics',
          'Which of my topics has the most new content today?',
        ],
        approval: false,
      },
      {
        use: 'Trigger a research sweep',
        prompts: [
          'Run a fresh scan on my AI infrastructure topic',
          'Kick off a new research sweep for my saved topics',
          'Rescan and show me any new high-signal content from this week',
        ],
        approval: true,
      },
      {
        use: 'Review saved content',
        prompts: [
          'What have I saved to my knowledge base recently?',
          'Show me the last 10 articles I bookmarked',
          'Which saved items have I not reviewed yet?',
        ],
        approval: false,
      },
      {
        use: 'Check system health',
        prompts: [
          'Is the local daemon running and connected?',
          'Show me the last 5 workflow execution results',
          'Are there any failed background jobs I should know about?',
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
          'Search the web for the latest developments in AI agent frameworks',
          'Find recent coverage of the topics I\'m currently tracking',
          'Look up what\'s trending in the creator tools space right now',
        ],
        approval: false,
      },
      {
        use: 'Code execution',
        prompts: [
          'Run this Python snippet and show me the output',
          'Analyse this dataset and summarise the key patterns',
          'Calculate and chart the distribution of this data: [paste data]',
        ],
        approval: true,
      },
      {
        use: 'File read and write',
        prompts: [
          'Read my research notes file and extract the key action items',
          'Save today\'s research digest to a markdown file',
          'Load my content ideas file and help me prioritise them',
        ],
        approval: false,
      },
      {
        use: 'Generate a video (InVideo)',
        prompts: [
          'Generate a video from this script: [paste your script]',
          'Create a short explainer video about my research topic',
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
      'Focus on practical tools and products, not theory',
      'Show me contrarian perspectives alongside mainstream coverage',
    ],
  },
  {
    use: 'Define a personal rule',
    prompts: [
      'Always ask me to review content before publishing anywhere',
      'Summarise articles in 3 bullet points unless I ask for more detail',
      "Never suggest posting more than once per day on any platform",
    ],
  },
  {
    use: 'Save a personal fact',
    prompts: [
      'My primary audience is founders and indie hackers',
      'I build in public and document my process on LinkedIn',
      'My main research focus areas are AI tools, automation, and creator tech',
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
    use: 'Set a content tone',
    prompts: [
      'Write all posts in a direct, first-person founder voice',
      'Avoid jargon — write as if explaining to a smart non-technical reader',
      'Keep LinkedIn posts under 200 words and lead with the insight',
    ],
  },
]

const COMING_SOON = [
  {
    icon: '🤝',
    label: 'LinkedIn',
    items: ['Post thought leadership content', 'Draft responses to inbound messages', 'Monitor topic trends in your feed'],
  },
  {
    icon: '🗂️',
    label: 'Notion',
    items: ['Save research to a database', 'Create pages from AI-generated content', 'Search and retrieve notes'],
  },
  {
    icon: '🎙️',
    label: 'Transcription',
    items: ['Transcribe voice memos and meetings', 'Extract action items from recordings', 'Convert audio to searchable notes'],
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
              style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--color-bg-glass-strong)' }}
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
                  style={{ color: copiedIdx === i ? '#86efac' : 'rgba(255,255,255,0.35)', background: 'var(--color-bg-glass-strong)' }}
                >
                  {copiedIdx === i ? <Check size={10} /> : <Copy size={10} />}
                </button>
                <button
                  onClick={(e) => handleTry(e, p)}
                  className="flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-md transition-colors"
                  style={{ color: 'var(--color-info)', background: 'rgba(165,180,252,0.08)' }}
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
    <div className={`rounded-lg ${bg} overflow-hidden`}>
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
  const [hasHiggsfield, setHasHiggsfield] = useState(false)
  const [hasFalai,      setHasFalai     ] = useState(false)
  const { integrations } = useMCPIntegrations()

  useEffect(() => {
    getProviderStatus().then((s) => {
      setHasHiggsfield(s.higgsfield)
      setHasFalai(s.falai)
    })
  }, [])

  const hasBuffer = integrations.some((i) => i.id === 'integ_buffer' && i.status === 'connected')

  const activeSections = [
    ...WORKING_SECTIONS,
    ...(hasHiggsfield ? [HIGGSFIELD_SECTION] : []),
    ...(hasFalai      ? [FALAI_SECTION]      : []),
    ...(hasBuffer     ? [BUFFER_SECTION]     : []),
  ]

  return (
    <div className="p-6">
      {/* Standard Connections header */}
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
          <Plug size={20} className="text-[color:var(--color-creator)]" />
          Connections
        </h1>
        <p className="text-[13px] text-white/45 mt-1">
          Connect tools and services to FlowAgent. Run actions from chat, research canvases, and Telegram.
        </p>
      </div>

      <ConnectionsSubNav />

      <div className="max-w-4xl">
      {/* hero */}
      <div className="mb-8">
        <div className="flex items-center gap-2.5 mb-1.5">
          <Sparkles size={18} className="text-purple-400" />
          <h2 className="text-[18px] font-semibold text-white">Flow AI — What Can It Do For You?</h2>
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
        <div className="rounded-lg bg-violet-500/5 overflow-hidden">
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
          <span className="text-[11px] text-white/35">— in development</span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {COMING_SOON.map((cs) => (
            <div
              key={cs.label}
              className="rounded-lg bg-white/[0.02] p-4"
            >
              <div className="flex items-center gap-2 mb-3">
                <span className="text-[18px]">{cs.icon}</span>
                <div>
                  <div className="text-[12px] font-semibold text-white/70">{cs.label}</div>
                  <div className="flex items-center gap-1 mt-0.5">
                    <Lock size={9} className="text-white/25" />
                    <span className="text-[10px] text-white/25">Coming soon</span>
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
            <div key={level} className={`rounded-lg ${bg} p-4`}>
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
    </div>
  )
}
