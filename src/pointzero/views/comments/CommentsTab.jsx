// src/pointzero/views/comments/CommentsTab.jsx — the Comments tab beside
// Project audit (user, 2026-12-09: "build comments"). Open threads first,
// grouped by where they are; each names its place, quotes what it said when
// the comment was made, and has Show me, Reply and Resolve. Resolved threads
// stay, under Resolved.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { MessageSquare, MessageSquarePlus, Crosshair, Reply, Check, RotateCcw } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextArea } from '../../design/components/Field.jsx'
import { EmptyState } from '../../design/components/Misc.jsx'
import { ChoiceChips } from '../../design/components/Tag.jsx'
import { KeyCaps } from '../../design/components/KeyCaps.jsx'
import { threadsOf, filterThreads, groupByWhere, replyTo, resolveThread, reopenThread, FILTERS, TEXT_MAX } from '../../core/comments.js'
import { OWNER, initials, loadTeam } from '../../core/team.js'
import { MentionPicker, MentionText } from './mentions.jsx'
import { showToast } from '../../ui/toastStore.js'
import { showMe } from '../copilot/guideStore.js'
import { subscribeComments, getComments, startCommentMode, commitComments } from './commentStore.js'

const when = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  const today = new Date().toDateString() === d.toDateString()
  return today ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { day: 'numeric', month: 'short' })
}
const who = (by) => (by === 'you' ? 'You' : by)

function Thread({ t, focused, team = [] }) {
  const [replying, setReplying] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const ref = useRef(null)
  useEffect(() => { if (focused) { ref.current?.scrollIntoView?.({ block: 'nearest' }); ref.current?.focus?.() } }, [focused])

  async function run(op, ok) {
    setBusy(true)
    const done = await commitComments(op)
    setBusy(false)
    if (done.error) showToast({ severity: 'error', title: 'Not saved', body: done.error })
    else if (ok) showToast({ severity: 'success', title: ok, durationMs: 2500 })
    return !done.error
  }

  const resolved = t.status === 'resolved'
  return (
    <li ref={ref} tabIndex={-1} data-pz-id="comments.thread" data-pz-entity-id={t.id}
      className={`flex flex-col gap-2.5 rounded-xs border bg-page p-3 outline-none ${focused ? 'border-action' : 'border-line'}`}>
      <p className="text-caption font-semibold text-heading">{t.label}</p>
      {t.quote && <p className="rounded-xs bg-tray px-2.5 py-1.5 text-caption font-normal text-ink-soft">When commented: “{t.quote}”</p>}
      <ul className="flex flex-col gap-2.5">
        {t.messages.map((m) => (
          <li key={m.id} className="flex gap-2">
            <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-pill bg-primary-soft text-caption font-semibold text-heading">
              {initials(m.by === 'you' ? OWNER.name : m.by)}
            </span>
            <div className="flex min-w-0 flex-col">
              <p className="text-caption font-normal text-ink-soft"><span className="font-semibold text-heading">{who(m.by)}</span>, <time dateTime={m.at}>{when(m.at)}</time></p>
              <p className="whitespace-pre-wrap break-words text-body text-ink"><MentionText text={m.text} /></p>
            </div>
          </li>
        ))}
      </ul>
      {resolved && <p className="text-caption font-normal text-ink-soft">Resolved {when(t.resolvedAt)}</p>}
      {replying && (
        <div className="flex flex-col gap-2">
          <TextArea pzId="comments.thread.reply.text" label="Reply" rows={2} maxLength={TEXT_MAX} value={text} autoFocus
            onChange={(e) => setText(e.target.value)}
            hint="Type @ to mention someone invited to this project."
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setReplying(false) } }} />
          <MentionPicker pzId="comments.thread.reply.mention" text={text} team={team} onPick={setText} />
          <div className="flex gap-2">
            <Button pzId="comments.thread.reply.post" variant="primary" size="sm" disabled={busy || !text.trim()}
              onClick={async () => { if (await run((it) => replyTo(it, t.id, text), null)) { setText(''); setReplying(false) } }}>Post reply</Button>
            <Button pzId="comments.thread.reply.cancel" variant="tertiary" size="sm" onClick={() => setReplying(false)}>Cancel</Button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button pzId="comments.thread.show-me" data-pz-entity-id={t.id} variant="tertiary" size="sm" icon={Crosshair}
          onClick={() => showMe(t.anchor, { entity: t.entity, label: t.label })}>Show me</Button>
        {!replying && <Button pzId="comments.thread.reply" data-pz-entity-id={t.id} variant="tertiary" size="sm" icon={Reply} onClick={() => setReplying(true)}>Reply</Button>}
        {resolved
          ? <Button pzId="comments.thread.reopen" data-pz-entity-id={t.id} variant="secondary" size="sm" icon={RotateCcw} disabled={busy} onClick={() => run((it) => reopenThread(it, t.id), 'Reopened')}>Reopen</Button>
          : <Button pzId="comments.thread.resolve" data-pz-entity-id={t.id} variant="secondary" size="sm" icon={Check} disabled={busy} onClick={() => run((it) => resolveThread(it, t.id), 'Resolved')}>Resolve</Button>}
      </div>
    </li>
  )
}

export default function CommentsTab({ host }) {
  const c = useSyncExternalStore((fn) => subscribeComments(() => fn()), getComments)
  const all = threadsOf(host?.commentsItem?.())
  // The people invited to this project, to @ in a reply.
  const team = loadTeam(host?.commentsItem?.()?.id)
  const [filter, setFilter] = useState('open')
  // A pin opens its thread: switch to the list that has it.
  const focusId = c.focus?.id ?? null
  const [seenFocus, setSeenFocus] = useState(null)
  if (c.focus && c.focus !== seenFocus) {
    setSeenFocus(c.focus)
    const t = all.find((x) => x.id === focusId)
    if (t) setFilter(t.status === 'resolved' ? 'resolved' : 'open')
  }
  const list = filterThreads(all, filter, OWNER.name)
  const count = (id) => filterThreads(all, id, OWNER.name).length

  return (
    <div className="flex flex-col gap-4" data-pz-id="comments.tab">
      <div className="flex flex-wrap items-center gap-2">
        <Button pzId="comments.add" variant="secondary" size="sm" icon={MessageSquarePlus} onClick={startCommentMode}>Add a comment</Button>
        <span className="flex items-center gap-1.5 text-caption font-normal text-ink-soft">or press <KeyCaps keys="C" /></span>
      </div>
      {all.length > 0 && (
        <ChoiceChips pzId="comments.filter" label="Show" value={filter} onChange={setFilter}
          options={FILTERS.map((f) => ({ value: f.id, label: `${f.label} ${count(f.id)}` }))} />
      )}
      {!all.length ? (
        <EmptyState icon={MessageSquare} title="No comments on this project yet"
          action={<Button pzId="comments.empty.add" variant="primary" size="sm" icon={MessageSquarePlus} onClick={startCommentMode}>Add a comment</Button>}>
          Comments are notes for you and your team about any section, fact or field. They never change the project or count as evidence.
        </EmptyState>
      ) : !list.length ? (
        <EmptyState icon={MessageSquare} title={filter === 'resolved' ? 'Nothing resolved yet' : filter === 'mentions' ? 'No comments mention you' : 'No open comments'}
          action={<Button pzId="comments.empty.all" variant="secondary" size="sm" onClick={() => setFilter(filter === 'open' ? 'resolved' : 'open')}>{filter === 'open' ? 'Show resolved' : 'Show open'}</Button>}>
          {filter === 'mentions' ? `A comment shows here when someone writes @${OWNER.name.split(' ')[0]} in it.` : 'Everything is in the other list.'}
        </EmptyState>
      ) : groupByWhere(list).map(([where, threads]) => (
        <section key={where} aria-label={where} className="flex flex-col gap-2">
          <h3 className="text-body font-semibold text-heading">{where}</h3>
          <ul className="flex flex-col gap-2.5">
            {threads.map((t) => <Thread key={t.id} t={t} focused={t.id === focusId} team={team} />)}
          </ul>
        </section>
      ))}
    </div>
  )
}
