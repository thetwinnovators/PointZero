// src/pointzero/views/team/claudeHooks.js: React hooks for the Claude
// protection of client projects (user, 2026-12-20): The Settings switch, read
// live, and the project's files for the masked preview.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { protectClients, subscribeProtect, dropBlockedClaude } from '../../core/claudeProtect.js'
import { listAttachments } from '../../core/api.js'
import { ATTACHMENTS_CHANGED, subscribeFileKnowledge } from '../../core/fileKnowledge.js'
import { recordTeam } from '../../core/teamActivity.js'
import { showToast } from '../../ui/toastStore.js'

/** Whether client projects are protected from Claude; updates when Settings changes it. */
export function useProtectClients() {
  return useSyncExternalStore(subscribeProtect, protectClients, protectClients)
}

const NONE = []

/**
 * The project's files as `{ id, name }`, listed again whenever they change: The
 * files panel remembers their notes after each upload, delete or read
 * (rememberFiles), and Do it for me sends ATTACHMENTS_CHANGED. Empty while the
 * first list loads, and when it fails; a later failure keeps the last list.
 */
export function useProjectFiles(projectId) {
  // Kept with the project it belongs to, so another project starts empty.
  const [got, setGot] = useState({ projectId: null, files: [] })
  const [changed, setChanged] = useState(0)
  useEffect(() => {
    if (!projectId) return undefined
    const bump = () => setChanged((n) => n + 1)
    const onEvent = (e) => { if (!e?.detail?.sprintId || e.detail.sprintId === projectId) bump() }
    const off = subscribeFileKnowledge(bump)
    window.addEventListener(ATTACHMENTS_CHANGED, onEvent)
    return () => { off(); window.removeEventListener(ATTACHMENTS_CHANGED, onEvent) }
  }, [projectId])
  useEffect(() => {
    let live = true
    if (!projectId) return undefined
    listAttachments(projectId)
      .then((r) => {
        const list = Array.isArray(r?.attachments) ? r.attachments : []
        if (live) setGot({ projectId, files: list.filter(Boolean).map((a) => ({ id: a.id, name: a.name })) })
      })
      .catch(() => { if (live) setGot((cur) => (cur.projectId === projectId ? cur : { projectId, files: [] })) })
    return () => { live = false }
  }, [projectId, changed])
  return projectId && got.projectId === projectId ? got.files : NONE
}

/**
 * Drops the Claude connection from a client project that Claude may not read:
 * Anonymize off while the protection is on. Runs when the project opens too, so
 * a protection switched on while away is applied. Each member keeps their own
 * access; only the Claude link goes.
 */
export function useClaudeGuard(item, members, saveMembers) {
  const protect = useProtectClients()
  const anonymized = item?.anonymize?.enabled
  // Members already handled. StrictMode runs the effect twice on one stale list; this keeps a drop to once.
  const handled = useRef(new Set())
  useEffect(() => {
    if (!item || !Array.isArray(members)) return
    // A member who is no longer connected can be dropped again after reconnecting.
    for (const id of [...handled.current]) if (!members.some((m) => m.id === id && m.claude)) handled.current.delete(id)
    const { members: next, dropped: all } = dropBlockedClaude(item, members, { protect })
    const dropped = all.filter((m) => !handled.current.has(m.id))
    if (!dropped.length) return
    for (const m of dropped) handled.current.add(m.id)
    saveMembers(next)
    for (const m of dropped) {
      recordTeam(item.id, {
        actor: 'team', who: m.name, colour: m.colour, photo: m.photo, via: 'claude', where: 'Share',
        title: 'Claude disconnected',
        body: `Anonymize was turned off in this client project, so PointZero disconnected Claude from ${m.name}'s account.`,
      })
      showToast({
        severity: 'success',
        title: `Claude disconnected from ${m.name}'s account`,
        body: `Anonymize is off in this client project, so Claude cannot read it. ${m.name}'s own access is unchanged.`,
        durationMs: 6000,
      })
    }
  }, [anonymized, protect, members]) // eslint-disable-line react-hooks/exhaustive-deps
}
