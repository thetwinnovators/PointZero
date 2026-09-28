import { useState, useRef, useEffect } from 'react'
import { Terminal, Play, Loader, Eye } from 'lucide-react'
import DaemonStatusPill from '../components/DaemonStatusPill.jsx'
import PageHeader from '../components/ui/PageHeader.jsx'
import HowItWorks from '../components/ui/HowItWorks.jsx'
import { localMCPStorage } from '../mcp/storage/localMCPStorage.js'
import { getProvider } from '../mcp/services/mcpToolRegistry.js'
import { saveLocal } from '../lib/storage/saveLocal.js'

const CMD_HISTORY_KEY = 'fm_terminal_cmd_history'
const MAX_CMD_HISTORY = 100

function HistoryLine({ entry }) {
  if (entry.type === 'input') {
    return <div className="font-mono text-[12px] text-white/85">{entry.text}</div>
  }
  if (entry.type === 'stderr') {
    return <div className="font-mono text-[12px] text-red-300/85 whitespace-pre-wrap">{entry.text}</div>
  }
  if (entry.type === 'error') {
    return <div className="font-mono text-[12px] text-red-300/85">! {entry.text}</div>
  }
  return <div className="font-mono text-[12px] text-white/70 whitespace-pre-wrap">{entry.text}</div>
}

export default function TerminalControlView() {
  const [command, setCommand] = useState('')
  const [history, setHistory] = useState([])
  const [running, setRunning] = useState(false)
  const bottomRef = useRef(null)
  const [cmdHistory,    setCmdHistory   ] = useState(() => {
    try {
      const raw = localStorage.getItem(CMD_HISTORY_KEY)
      return raw ? JSON.parse(raw) : []
    } catch { return [] }
  })
  const [cmdHistoryIdx, setCmdHistoryIdx] = useState(-1)
  const cmdBufferRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [history])

  async function handleRun() {
    if (!command.trim() || running) return
    const cmd = command.trim()
    // Persist command to history
    const newHist = [cmd, ...cmdHistory].slice(0, MAX_CMD_HISTORY)
    setCmdHistory(newHist)
    setCmdHistoryIdx(-1)
    cmdBufferRef.current = null
    // Command history is a convenience; a default empty list is fine.
    saveLocal(CMD_HISTORY_KEY, newHist)
    setCommand('')
    setRunning(true)
    setHistory((h) => [...h, { type: 'input', text: `$ ${cmd}` }])

    try {
      const tools = localMCPStorage.listTools()
      const execTool = tools.find((t) => t.toolName === 'system.exec')
      if (!execTool) {
        setHistory((h) => [...h, { type: 'error', text: 'system.exec tool unavailable. Is the daemon running?' }])
        return
      }

      const integration = localMCPStorage.getIntegration(execTool.integrationId)
      if (!integration) {
        setHistory((h) => [...h, { type: 'error', text: 'Local integration not found.' }])
        return
      }

      const provider = getProvider(integration.type)
      if (!provider) {
        setHistory((h) => [...h, { type: 'error', text: 'No provider for integration type: ' + integration.type }])
        return
      }

      const [bin, ...args] = cmd.split(/\s+/)
      const result = await provider.executeTool({
        integration,
        tool: execTool,
        input: { command: bin, args },
      })

      if (result.success) {
        const out = result.output ?? {}
        if (out.stdout) {
          setHistory((h) => [...h, { type: 'stdout', text: String(out.stdout) }])
        }
        if (out.stderr) {
          setHistory((h) => [...h, { type: 'stderr', text: String(out.stderr) }])
        }
        if (!out.stdout && !out.stderr) {
          setHistory((h) => [...h, { type: 'stdout', text: '(no output)' }])
        }
      } else {
        setHistory((h) => [...h, { type: 'error', text: result.error ?? 'unknown error' }])
      }
    } catch (err) {
      setHistory((h) => [...h, { type: 'error', text: err?.message ?? String(err) }])
    } finally {
      setRunning(false)
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter') { handleRun(); return }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (cmdHistoryIdx === -1) cmdBufferRef.current = command
      const newIdx = Math.min(cmdHistoryIdx + 1, cmdHistory.length - 1)
      if (newIdx >= 0) { setCmdHistoryIdx(newIdx); setCommand(cmdHistory[newIdx]) }
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (cmdHistoryIdx <= 0) {
        setCmdHistoryIdx(-1)
        setCommand(cmdBufferRef.current ?? '')
      } else {
        const newIdx = cmdHistoryIdx - 1
        setCmdHistoryIdx(newIdx)
        setCommand(cmdHistory[newIdx])
      }
    }
  }

  return (
    <div className="p-6 max-w-3xl flex flex-col gap-4">
      <div className="flex items-center gap-3 flex-wrap">
        <PageHeader
          icon={Terminal}
          title="Terminal Control"
        />
        <div className="ml-auto">
          <HowItWorks
            pageKey="operator"
            title="How Operator Terminal works"
            oneLiner="Run allowlisted shell commands on your local machine — safe, logged, and reversible."
            steps={[
              { icon: Terminal, title: 'Type command',  body: 'Enter a command from the allowlist: python, node, npm, git, or curl.' },
              { icon: Play,     title: 'Run it',        body: 'The daemon executes the command in your workspace root and captures all output.' },
              { icon: Eye,      title: 'Review output', body: 'stdout and stderr are shown inline. Errors are highlighted in red.' },
            ]}
            caveats={[
              'Only allowlisted commands run — use Workspace Roots in Settings to configure the working directory.',
              'Commands run as the daemon user — check file permissions if edits fail.',
            ]}
          />
        </div>
      </div>
      <DaemonStatusPill feature="Operator" />
      <p className="text-[13px] text-white/45">
        Run allowlisted commands via the operator daemon. Output is captured to the panel below — commands run in the daemon workspace.
      </p>

      <div className="rounded-lg border border-white/8 overflow-hidden flex flex-col min-h-[320px] max-h-[540px]">
        <div className="flex-1 overflow-auto p-4 flex flex-col gap-1 bg-black/30">
          {history.length === 0 && (
            <div className="text-[12px] text-white/25 font-mono">Ready. Type a command below and press Run.</div>
          )}
          {history.map((entry, i) => (
            <HistoryLine key={i} entry={entry} />
          ))}
          <div ref={bottomRef} />
        </div>

        <div className="flex items-center gap-2 px-3 py-2 border-t border-white/8 bg-white/3">
          <span className="text-emerald-300 font-mono text-[13px]">$</span>
          <input
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="git status, node --version, npm list…"
            className="flex-1 bg-transparent outline-none text-[13px] font-mono text-white/85 placeholder:text-white/25"
            autoFocus
          />
          <button
            onClick={handleRun}
            disabled={running || !command.trim()}
            className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/25 text-emerald-200 text-[12px] hover:bg-emerald-500/25 disabled:opacity-40 transition-colors"
          >
            {running ? <Loader size={12} className="animate-spin" /> : <Play size={12} />}
            <span>Run</span>
          </button>
        </div>

        {/* Persistent allowlist footer — always visible so users know what's safe to run */}
        <div className="px-3 py-1.5 border-t border-white/[0.05] bg-black/20 text-[11px] font-mono text-white/40 select-none">
          Allowlist: python · python3 · node · npm · git · curl
        </div>
      </div>
    </div>
  )
}
