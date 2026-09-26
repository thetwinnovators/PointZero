import { useState, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Plus, Bookmark, BookmarkX, Database, Sparkles, Link as LinkIcon, Brain, Pin, Network } from 'lucide-react'
import { useSeed } from '../store/useSeed.js'
import { useStoreSelector, useStoreActions } from '../store/useStore.js'
import MemoryEntryCard from '../components/memory/MemoryEntryCard.jsx'
import MemoryAddForm from '../components/memory/MemoryAddForm.jsx'
import SavedItemsGrid from '../components/memory/SavedItemsGrid.jsx'
import AddedUrlsGrid from '../components/memory/AddedUrlsGrid.jsx'
import BackupPanel from '../components/memory/BackupPanel.jsx'
import KnowledgeOverview from '../components/memory/KnowledgeOverview.jsx'
import ContextMap from '../components/memory/ContextMap.jsx'
import UrlIngestModal from '../components/ingest/UrlIngestModal.jsx'
import { useConfirm } from '../components/ui/ConfirmProvider.jsx'
import TabBar from '../components/ui/TabBar.jsx'
import MemoryCenterPanel from '../flow-memory/MemoryCenterPanel.jsx'
import { Button } from '../components/ui/Button.jsx'
import { usePublishFocus, usePublishViewState } from '../context/RouteContextProvider.jsx'
import { useInViewCards } from '../hooks/useInViewCards.js'

// Two kinds of context sit here. Everything except `flowai` is what the human
// saved; `flowai` is what FlowAI asked to keep and the human approved. Same
// shelf, different author — which is exactly why they belong together.
const TABS = [
  { id: 'overview', label: 'Overview'          },
  { id: 'context',  label: 'Context' },
  { id: 'saved',    label: 'Saved items'       },
  { id: 'added',    label: 'Added URLs'        },
  { id: 'followed', label: 'Followed topics'   },
  { id: 'memory',   label: 'Memory entries'    },
  { id: 'sources',  label: 'Source preferences' },
  { id: 'flowai',   label: 'Memory Center'     },
]

const CATEGORY_FILTERS = [
  { id: 'all',            label: 'All'            },
  { id: 'topic_rule',     label: 'Topic Rules'    },
  { id: 'source_pref',    label: 'Source Prefs'   },
  { id: 'research_focus', label: 'Research Focus' },
  { id: 'personal_stack', label: 'Personal Stack' },
]

export default function Memory() {
  const { topics, seedMemory } = useSeed()
  const saves         = useStoreSelector(s => s.saves)
  const follows       = useStoreSelector(s => s.follows)
  const memoryEntries = useStoreSelector(s => s.memoryEntries)
  const userTopics    = useStoreSelector(s => s.userTopics)
  const manualContent = useStoreSelector(s => s.manualContent)
  const documents     = useStoreSelector(s => s.documents)
  const searches      = useStoreSelector(s => s.searches)
  const userNotes     = useStoreSelector(s => s.userNotes)
  const { toggleFollow, addMemory, deleteMemory, isMemoryDismissed, removeUserTopic, pinMemoryAsIdentity, forgetMemory, restoreMemory } = useStoreActions()

  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab') || 'overview'
  function setTab(value) {
    // Preserve the Memory Center's own sub-tab and focus params so a deep link
    // into a specific memory survives a tab change.
    setSearchParams((prev) => {
      const next = new URLSearchParams()
      next.set('tab', value)
      for (const key of ['mtab', 'focus']) {
        const v = prev.get(key)
        if (v && value === 'flowai') next.set(key, v)
      }
      return next
    }, { replace: true })
  }

  usePublishFocus({
    type: null,
    id: null,
    label: null,
    snippet: null,
  }, [])

  usePublishViewState({
    activeTab: tab,
    memoryCount: memoryEntries?.length ?? 0,
  }, [tab, memoryEntries?.length])

  const memoryRef = useRef(null)
  useInViewCards(memoryRef)

  const [showAdd, setShowAdd] = useState(false)
  const [showIngest, setShowIngest] = useState(false)
  const [catFilter, setCatFilter] = useState('all')
  const confirm = useConfirm()

  async function askDeleteMemory(id) {
    const entry = allMemory.find((m) => m.id === id)
    const isSeed = String(id).startsWith('mem_seed_')
    const ok = await confirm({
      title: isSeed ? 'Hide this memory entry?' : 'Delete this memory entry?',
      message: isSeed
        ? 'This is a seeded entry — hiding it removes it from your view. You can restore it by clearing your local data.'
        : `"${entry?.content?.slice(0, 80) || 'This entry'}${entry?.content?.length > 80 ? '…' : ''}" will be permanently removed.`,
      confirmLabel: isSeed ? 'Hide' : 'Delete',
      danger: true,
    })
    if (ok) deleteMemory(id)
  }

  async function askRemoveUserTopic(t) {
    const ok = await confirm({
      title: `Remove "${t.name}"?`,
      message: 'This stops tracking the topic. Any URLs you added to it stay in Memory > Added URLs but lose this topic label.',
      confirmLabel: 'Remove topic',
      danger: true,
    })
    if (ok) removeUserTopic(t.id)
  }

  async function askUnfollow(t) {
    const ok = await confirm({
      title: `Unfollow "${t.name}"?`,
      message: 'You can re-follow it any time from the Topics page.',
      confirmLabel: 'Unfollow',
    })
    if (ok) toggleFollow(t.id)
  }

  const followedSeed = topics.filter((t) => follows[t.id])
  const userTopicList = Object.values(userTopics)
  const allFollowed = [
    ...followedSeed.map((t) => ({ ...t, _kind: 'seed' })),
    ...userTopicList.map((t) => ({ ...t, _kind: 'user' })),
  ]
  const visibleSeedMemory = (seedMemory || []).filter((m) => !isMemoryDismissed(m.id))
  const allMemory      = [...visibleSeedMemory, ...Object.values(memoryEntries)]
  const allEntries     = allMemory
  const identityMemory = allMemory.filter((m) => m.isIdentityPinned === true && m.forgotten !== true)
  const workingMemory  = allMemory.filter((m) => !m.isIdentityPinned && m.forgotten !== true)
  const filteredWorking = catFilter === 'all'
    ? workingMemory
    : workingMemory.filter((m) => m.category === catFilter)
  const pinnedCount = identityMemory.length

  function onAddSubmit(data) {
    addMemory(data)
    setShowAdd(false)
  }

  const savedCount = Object.keys(saves).length
  const followedTotal = followedSeed.length + userTopicList.length
  const addedCount = Object.keys(manualContent || {}).length

  return (
    <div className="p-6">
      <header className="mb-6 flex items-start justify-between gap-4 fm-fade-up" style={{ '--fm-delay': '0ms' }}>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
            <Brain size={20} className="text-[color:var(--color-topic)]" /> Knowledge Base
          </h1>
          <p className="text-sm text-[color:var(--color-text-secondary)] mt-1">
            What you've saved, followed, and the rules shaping your map.
          </p>
        </div>
        <Button variant="secondary" size="sm" icon={LinkIcon} className="flex-shrink-0" onClick={() => setShowIngest(true)}>
          Add URL
        </Button>
      </header>

      <TabBar
        landmark="knowledge-base"
        tabs={TABS.map(t => ({
          ...t,
          count:
            t.id === 'saved'    ? savedCount :
            t.id === 'added'    ? addedCount :
            t.id === 'followed' ? followedTotal :
            t.id === 'memory'   ? allMemory.filter(m => m.forgotten !== true).length :
            undefined,
        }))}
        value={tab}
        onChange={setTab}
        className="mb-6 flex-wrap -mx-6 px-6 flex-shrink-0"
      />

      {tab === 'flowai' && <MemoryCenterPanel />}

      {tab === 'overview' && <KnowledgeOverview />}

      {tab === 'saved' && <SavedItemsGrid />}

      {tab === 'added' && <AddedUrlsGrid />}

      {tab === 'followed' && (
        followedTotal === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="w-12 h-12 rounded-full bg-[color:var(--color-bg-glass-strong)] border border-[color:var(--color-border-default)] flex items-center justify-center mb-4">
              <Bookmark size={20} className="text-[color:var(--color-text-tertiary)]" />
            </div>
            <h3 className="text-base font-semibold">Not following any topics yet</h3>
            <p className="text-sm text-[color:var(--color-text-tertiary)] mt-2">
              Find one in <Link to="/topics" className="underline text-white">/topics</Link>.
            </p>
          </div>
        ) : (
            <ul className="flex flex-col gap-px max-w-[760px]">
              {allFollowed.map((t, idx) => {
                const isFirst = idx === 0
                const isLast  = idx === allFollowed.length - 1
                const radius  = isFirst && isLast
                  ? 'rounded-lg'
                  : isFirst
                    ? 'rounded-t-xl rounded-b-none'
                    : isLast
                      ? 'rounded-t-none rounded-b-xl'
                      : 'rounded-none'
                return (
                  <li key={t.id} className={`fm-fade-up bg-white/[0.03] hover:bg-white/[0.07] transition-colors p-4 flex items-center justify-between ${radius}`} style={{ '--fm-delay': `${idx * 35}ms` }}>
                    <Link to={`/topic/${t.slug}`} className="flex items-center gap-3 hover:underline flex-1 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-[color:var(--color-topic)] flex-shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate inline-flex items-center gap-2">
                          {t.name}
                          {t._kind === 'user' && (
                            <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wide font-medium text-[color:var(--color-creator)] px-1.5 py-0.5 rounded border border-[color:var(--color-creator)]/30 bg-[color:var(--color-creator)]/10">
                              <Sparkles size={9} /> saved
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[color:var(--color-text-tertiary)] truncate">{t.summary}</div>
                      </div>
                    </Link>
                    {t._kind === 'seed' ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={BookmarkX}
                        className="flex-shrink-0"
                        aria-label="Unfollow"
                        onClick={() => askUnfollow(t)}
                      >
                        Unfollow
                      </Button>
                    ) : (
                      <Button
                        variant="danger"
                        size="sm"
                        className="flex-shrink-0"
                        onClick={() => askRemoveUserTopic(t)}
                      >
                        Remove
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          )
      )}

      {tab === 'memory' && (
        <div ref={memoryRef} className="space-y-6">
          {/* ── Working Memory ───────────────────────────────────────────── */}
          <div>
            <div className="flex items-center justify-between gap-4 flex-wrap mb-3">
              <h3 className="text-sm font-semibold text-[color:var(--color-text-secondary)]">
                Working Memory
              </h3>
              <div className="flex items-center gap-2 flex-wrap" data-fm-feature="memory-filters">
                {CATEGORY_FILTERS.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setCatFilter(c.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                      catFilter === c.id
                        ? 'bg-[color:var(--color-topic)]/15 border-[color:var(--color-topic)]/40 text-[color:var(--color-topic)]'
                        : 'border-[color:var(--color-border-subtle)] text-[color:var(--color-text-secondary)] hover:bg-white/5'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <Button variant="primary" size="sm" icon={Plus} onClick={() => setShowAdd((v) => !v)}>
                Add memory
              </Button>
            </div>

            {showAdd ? <MemoryAddForm onSubmit={onAddSubmit} onCancel={() => setShowAdd(false)} /> : null}

            {filteredWorking.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <div className="w-12 h-12 rounded-full bg-[color:var(--color-bg-glass-strong)] border border-[color:var(--color-border-default)] flex items-center justify-center mb-3">
                  <Database size={20} className="text-[color:var(--color-text-tertiary)]" />
                </div>
                <p className="text-sm text-[color:var(--color-text-tertiary)] max-w-md">
                  No memory entries in this category. Add a rule, source preference, research focus, or stack note above.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,300px)] gap-3">
                {filteredWorking.map((entry) => (
                  <MemoryEntryCard
                    key={entry.id}
                    entry={entry}
                    onDelete={askDeleteMemory}
                    onPin={pinMemoryAsIdentity}
                    onForget={forgetMemory}
                    onRestore={restoreMemory}
                  />
                ))}
              </div>
            )}
          </div>

          {/* ── Identity Memory ──────────────────────────────────────────── */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-[color:var(--color-text-secondary)] flex items-center gap-1.5">
                <Pin size={13} className="text-[color:var(--color-topic)]" />
                Identity Memory
                <span className="text-xs text-white/30 font-normal">({pinnedCount} / 8)</span>
              </h3>
              {pinnedCount >= 8 && (
                <span className="text-[10px] text-amber-400/70">
                  Soft cap reached — unpin an entry to add more
                </span>
              )}
            </div>
            {identityMemory.length === 0 ? (
              <p className="text-xs text-[color:var(--color-text-tertiary)] py-3">
                No identity memory pinned yet. Pin entries below to always include them in AI context.
              </p>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,300px)] gap-3">
                {identityMemory.map((entry) => (
                  <MemoryEntryCard
                    key={entry.id}
                    entry={entry}
                    onDelete={askDeleteMemory}
                    onPin={pinMemoryAsIdentity}
                    onForget={forgetMemory}
                    onRestore={restoreMemory}
                  />
                ))}
              </div>
            )}
          </div>

          {/* ── Forgotten memories (audit trail) ─────────────────────────── */}
          {(() => {
            const forgottenEntries = allEntries.filter(e => e.forgotten === true)
            if (forgottenEntries.length === 0) return null
            return (
              <details className="mt-6">
                <summary className="text-[11px] text-white/30 cursor-pointer select-none hover:text-white/50 transition-colors">
                  Forgotten ({forgottenEntries.length}) — kept for audit, excluded from AI context
                </summary>
                <div className="grid grid-cols-[repeat(auto-fill,300px)] gap-3 mt-3">
                  {forgottenEntries.map((entry) => (
                    <MemoryEntryCard
                      key={entry.id}
                      entry={entry}
                      onRestore={restoreMemory}
                    />
                  ))}
                </div>
              </details>
            )
          })()}
        </div>
      )}

      {tab === 'sources' && <BackupPanel />}

      {tab === 'context' && (
        <ContextMap
          identityMemory={identityMemory}
          workingMemory={workingMemory}
          followedTotal={followedTotal}
          savedCount={savedCount}
          addedCount={addedCount}
          documentCount={Object.keys(documents).length}
          searchCount={Object.keys(searches).length}
          noteCount={Object.keys(userNotes).length}
        />
      )}

      <UrlIngestModal open={showIngest} onClose={() => setShowIngest(false)} />
    </div>
  )
}
