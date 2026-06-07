// src/components/share/SharedInboxTab.jsx
import { Inbox, Check, X, User } from 'lucide-react'
import { useStoreSelector, useStoreActions } from '../../store/useStore.js'
import ShareIdentityBar from './ShareIdentityBar.jsx'

const TYPE_LABEL = {
  userTopics: 'Topic', documents: 'Document', manualContent: 'Saved URL',
  memoryEntries: 'Memory', briefs: 'Brief',
}

function timeAgo(ms) {
  const d = Date.now() - ms
  if (d < 60_000) return 'just now'
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h ago`
  return `${Math.floor(d / 86_400_000)}d ago`
}

export default function SharedInboxTab() {
  const inboxShares = useStoreSelector((s) => s.inboxShares)
  const { acceptInboxShare, dismissInboxShare } = useStoreActions()

  const pending = Object.values(inboxShares || {})
    .filter((e) => e.status === 'pending')
    .sort((a, b) => b.receivedAt - a.receivedAt)

  return (
    <div>
      <ShareIdentityBar />
      {pending.length === 0 ? (
        <div className="py-16 flex flex-col items-center gap-3 text-center">
          <Inbox size={28} className="text-white/15" />
          <div className={'text-[13px] font-medium text-white/50'}>Nothing shared with you yet</div>
          <div className={'text-[11px] text-white/30 max-w-sm leading-relaxed'}>{'When someone uses “Share this!” to send you a topic or document, it shows up here for you to accept.'}</div>
        </div>
      ) : (
        <div className="space-y-2">
          {pending.map((e) => {
            const title = e.data?.title || e.data?.name || e.data?.url || 'Untitled'
            return (
              <div key={e.id} className="flex items-start gap-3 px-4 py-3 rounded-lg border border-white/[0.06] bg-white/[0.02]">
                <User size={16} className="text-white/40 mt-0.5 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-white/85 truncate">{title}</p>
                  <p className="text-[11px] text-white/40 mt-0.5">
                    {TYPE_LABEL[e.table] || 'Item'} &middot; from {e.sender} &middot; {timeAgo(e.receivedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <button onClick={() => acceptInboxShare(e.id)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium"
                    style={{ background: 'rgba(45,212,191,0.15)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.25)' }}>
                    <Check size={12} /> Accept
                  </button>
                  <button onClick={() => dismissInboxShare(e.id)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] text-white/40 hover:text-white/70">
                    <X size={12} /> Dismiss
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
