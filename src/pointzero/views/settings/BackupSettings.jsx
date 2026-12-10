// src/pointzero/views/settings/BackupSettings.jsx — Settings → Backups (roadmap 0c).
//
// When the last backup was made, where backups are kept, Back up now, and
// the list of backups with a Restore for each. A restore checks the backup
// first and asks before it replaces anything; afterwards the app must be
// reloaded, so nothing still open writes the old data back.

import { useEffect, useRef, useState } from 'react'
import { Archive, AlertTriangle, CheckCircle2, RotateCcw, X, Lock, RefreshCw } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { Section } from '../sprint/parts.jsx'
import { EmptyState } from '../../design/components/Misc.jsx'
import { listBackups, createBackup, checkBackup, restoreBackup } from '../../core/api.js'
import { showToast } from '../../ui/toastStore.js'
import { when, size, plural } from './backupFormat.js'

const KIND = { daily: 'Daily', manual: 'Back up now', 'before-restore': 'Before a restore' }

function RestoreDialog({ backup, onClose, onRestored, onChooseAnother }) {
  const [check, setCheck] = useState(null)
  const [error, setError] = useState(null)
  const [restoring, setRestoring] = useState(false)
  const [done, setDone] = useState(null)

  useEffect(() => {
    let live = true
    checkBackup(backup.id).then((c) => { if (live) setCheck(c) }).catch((e) => { if (live) setError(`${e?.message ?? e}`) })
    return () => { live = false }
  }, [backup.id])

  async function restore() {
    setRestoring(true); setError(null)
    try { const r = await restoreBackup(backup.id); setDone(r); onRestored() } catch (e) { setError(`${e?.message ?? e}`) } finally { setRestoring(false) }
  }

  // Once restored, the only way on is a reload: the open page still holds the old projects.
  const close = done ? () => window.location.reload() : onClose
  const failed = !done && check && !check.ok
  const asking = !done && !failed && !(check === null && !error)
  // Each step's buttons in the footer, the main action last (user, 2026-12-10).
  const footer = done ? (
    <Button pzId="settings.backups.reload" variant="primary" icon={RotateCcw} onClick={() => window.location.reload()}>Reload PointZero</Button>
  ) : failed ? (<>
    <Button pzId="settings.backups.restore.cancel" variant="tertiary" onClick={onClose}>Close</Button>
    <Button pzId="settings.backups.restore.another" variant="primary" icon={RotateCcw} onClick={onChooseAnother}>Choose another backup</Button>
  </>) : asking ? (<>
    <Button pzId="settings.backups.restore.cancel" variant="tertiary" onClick={onClose} disabled={restoring}>Cancel</Button>
    <Button pzId="settings.backups.restore.confirm" variant="primary" icon={RotateCcw} loading={restoring} disabled={!check || restoring} onClick={restore}>Replace with this backup</Button>
  </>) : null
  return (
    <Dialog open pzId="settings.backups.restore.dialog" width="max-w-[560px]" onClose={close}
      title={done ? 'Backup restored' : `Restore the backup of ${when(backup.createdAt)}?`}
      close={<Button pzId="settings.backups.restore.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={close} />}
      footer={footer}>
      {done ? (
        <>
          <p className="flex items-start gap-2 text-body text-ink" role="status">
            <CheckCircle2 size={16} strokeWidth={1.5} className="mt-1 flex-shrink-0 text-build" aria-hidden="true" />
            <span>Your projects are now as they were on {when(done.restoredFrom.createdAt)}. Reload PointZero to see them.</span>
          </p>
          <p className="text-body text-ink">Your data from just before the restore is kept as the backup of {when(done.safetyBackup.createdAt)}, so you can go back to it.</p>
        </>
      ) : check === null && !error ? (
        <p className="text-body text-ink" role="status">Checking the backup…</p>
      ) : check && !check.ok ? (
        <>
          <p role="alert" className="flex items-start gap-2 text-body text-ink">
            <AlertTriangle size={16} strokeWidth={1.5} className="mt-1 flex-shrink-0 text-drop-accent" aria-hidden="true" />
            <span>This backup cannot be restored. Nothing was changed.</span>
          </p>
          <ul className="flex list-disc flex-col gap-1 pl-6 text-body text-ink">{check.problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </>
      ) : (
        <>
          {check && (
            <p className="flex items-start gap-2 text-body text-ink">
              <CheckCircle2 size={16} strokeWidth={1.5} className="mt-1 flex-shrink-0 text-build" aria-hidden="true" />
              <span>The backup opens and passes its checks: {plural(check.projects ?? 0, 'project', 'projects')}.</span>
            </p>
          )}
          <p className="text-body text-ink">
            <span className="font-semibold">This replaces all your current projects and attached files</span> with the ones from {when(backup.createdAt)}. Nothing is merged. Work done since then is not in this backup.
          </p>
          <p className="flex items-start gap-2 text-body text-ink">
            <Lock size={16} strokeWidth={1.5} className="mt-1 flex-shrink-0" aria-hidden="true" />
            <span>First, PointZero backs up your current data, so you can undo the restore.</span>
          </p>
          {error && <p role="alert" className="rounded-sm border border-drop-accent bg-drop-tint px-3 py-2 text-body text-ink">{error}</p>}
        </>
      )}
    </Dialog>
  )
}

export default function BackupSettings() {
  const [s, setS] = useState(null)
  const [error, setError] = useState(null)
  const [making, setMaking] = useState(false)
  const [restoring, setRestoring] = useState(null)

  const [loading, setLoading] = useState(false)
  const listRef = useRef(null)

  const load = () => listBackups().then((r) => { setS(r); setError(null) }).catch((e) => setError(`${e?.message ?? e}. Is the PointZero server running?`))
  useEffect(() => { load() }, [])
  const retry = () => { setLoading(true); load().finally(() => setLoading(false)) }

  // From a backup that failed its check: close the dialog and put focus on the list.
  function chooseAnother() {
    setRestoring(null)
    requestAnimationFrame(() => {
      const el = listRef.current
      if (!el) return
      el.scrollIntoView?.({ block: 'nearest' })
      el.querySelector('button')?.focus()
    })
  }

  async function backUpNow() {
    setMaking(true); setError(null)
    try {
      const b = await createBackup()
      await load()
      showToast({ severity: 'success', title: 'Backup made', body: `${plural(b.projects, 'project', 'projects')}, ${plural(b.files, 'file', 'files')}.`, durationMs: 3500 })
    } catch (e) { setError(`${e?.message ?? e}`) } finally { setMaking(false) }
  }

  const backUpButton = (
    <Button pzId="settings.backups.now" variant="secondary" icon={Archive} loading={making} disabled={making || !s} onClick={backUpNow} className="self-start">Back up now</Button>
  )

  return (
    <Section id="settings-backups" title="Backups" icon={Archive}
      description={`Copies of your projects and attached files, kept on this computer only. PointZero makes one a day, one when you click Back up now, and one before any restore, and keeps the last ${s?.keep ?? 7} of each.`}>
      {s && (
        <div className="flex flex-col gap-1">
          <p className="text-body text-ink" role="status">
            <span className="font-semibold">Last backup: </span>{s.lastBackupAt ? when(s.lastBackupAt) : 'none yet'}
            {!s.daily && <span>. The daily backup is off on this computer: the PointZero server was started with POINTZERO_BACKUP=off. Start it without that setting to turn the daily backup on. Back up now still works.</span>}
          </p>
          <p className="break-all text-body text-ink"><span className="font-semibold">Kept in: </span>{s.folder}</p>
        </div>
      )}
      {(!s || s.backups.length > 0) && backUpButton}
      {error && <p role="alert" className="flex items-start gap-1.5 text-body text-ink"><AlertTriangle size={16} strokeWidth={1.5} className="mt-1 flex-shrink-0 text-drop-accent" aria-hidden="true" />{error}</p>}
      {error && !s && (
        <Button pzId="settings.backups.retry" variant="secondary" size="sm" icon={RefreshCw} loading={loading} disabled={loading} onClick={retry} className="self-start">Try again</Button>
      )}

      {/* No backups yet: the empty list offers the backup (user, 2026-12-09: no dead ends). */}
      {s && s.backups.length === 0 && (
        <EmptyState icon={Archive} title="No backups yet" action={backUpButton}>
          A backup copies every project and its files into the folder above, so you can restore them later.
        </EmptyState>
      )}
      {s && s.backups.length > 0 && (
        <ul ref={listRef} className="flex flex-col divide-y divide-line border-y border-line" aria-label="Backups">
          {s.backups.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-body font-semibold text-ink">{when(b.createdAt)}</span>
                <span className="text-body text-ink-soft">{KIND[b.kind] ?? b.kind} · {plural(b.projects, 'project', 'projects')} · {plural(b.files, 'file', 'files')} · {size(b.bytes)}</span>
              </div>
              <Button pzId="settings.backups.restore" data-pz-entity-id={b.id} variant="tertiary" size="sm" icon={RotateCcw} onClick={() => setRestoring(b)}
                aria-label={`Restore the backup of ${when(b.createdAt)}`}>Restore…</Button>
            </li>
          ))}
        </ul>
      )}
      {restoring && <RestoreDialog backup={restoring} onClose={() => setRestoring(null)} onRestored={load} onChooseAnother={chooseAnother} />}
    </Section>
  )
}
