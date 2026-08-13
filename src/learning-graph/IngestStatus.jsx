// src/learning-graph/IngestStatus.jsx
//
// "Is FlowAgent actually doing anything?"
//
// A quiet feed has two completely different causes: nothing happened, or
// nothing is running. For a long time the second was true here and the panel
// above could not tell you — it reported an empty graph perfectly honestly
// while the loop that fills it had never once executed. This line separates
// the two, so silence can be trusted.

import { useEffect, useState } from 'react'
import { Activity, AlertTriangle, Globe, PauseCircle } from 'lucide-react'
import { learningGraphApi, relativeTime } from './api.js'

/** "in 24 minutes" / "any moment now". Due-in-the-past means the tick simply
 *  has not come round yet, which is normal, not a fault. */
function dueIn(iso) {
  if (!iso) return null
  const ms = Date.parse(iso) - Date.now()
  if (!Number.isFinite(ms)) return null
  if (ms <= 60_000) return 'any moment now'
  const mins = Math.round(ms / 60_000)
  if (mins < 60) return `in ${mins} min`
  const hrs = Math.round(mins / 60)
  if (hrs < 48) return `in ${hrs} hr${hrs === 1 ? '' : 's'}`
  return `in ${Math.round(hrs / 24)} days`
}

export default function IngestStatus() {
  const [state, setState] = useState({ status: 'loading' })

  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const d = await learningGraphApi.getProducerStatus()
        if (alive) setState({ status: 'ok', ...d })
      } catch (e) {
        // A 404 means this daemon predates the ingest loop — say so rather
        // than implying it is running.
        if (alive) setState({ status: e?.status === 404 ? 'absent' : 'error', error: e?.message })
      }
    }
    load()
    const t = setInterval(load, 60_000)
    return () => { alive = false; clearInterval(t) }
  }, [])

  if (state.status === 'loading') return null

  if (state.status === 'error' || state.status === 'absent') {
    return (
      <Row icon={AlertTriangle} tone="#f59e0b">
        {state.status === 'absent'
          ? 'This daemon has no ingest loop — restart FlowAgent to pick it up.'
          : `Could not reach the ingest loop${state.error ? ` — ${state.error}` : ''}.`}
      </Row>
    )
  }

  const jobs = state.jobs ?? []
  const ingest = jobs.find((j) => j.id === 'ingest')
  const scout = jobs.find((j) => j.id === 'idea-scout')
  const researchJob = jobs.find((j) => j.id === 'research')
  const last = state.lastIngest
  const lastResearch = state.lastResearch

  if (!ingest) {
    return <Row icon={PauseCircle} tone="#9ca3af">Nothing is scheduled to run on its own.</Row>
  }

  const failing = ingest.failures > 0 && !ingest.lastOkAt
  const tone = failing ? '#f87171' : '#34d399'

  return (
    <div className="space-y-1">
      <Row icon={failing ? AlertTriangle : Activity} tone={tone}>
        {ingest.lastRunAt ? (
          <>
            Checked for new material <span className="text-white/70">{relativeTime(ingest.lastRunAt)}</span>
            {ingest.nextDueAt && <span className="text-white/30"> · next {dueIn(ingest.nextDueAt)}</span>}
          </>
        ) : (
          <>Scheduled, but has not run yet <span className="text-white/30">· starting shortly after launch</span></>
        )}
      </Row>

      {last && (
        <p className="text-[11px] text-white/40 pl-[18px]">
          Last pass: {last.summary}
        </p>
      )}

      {failing && ingest.lastError && (
        <p className="text-[11px] text-red-300/70 pl-[18px]">{ingest.lastError}</p>
      )}

      {researchJob && (
        <>
          <Row icon={lastResearch?.searchBroken ? AlertTriangle : Globe}
               tone={lastResearch?.searchBroken ? '#f87171' : '#7dd3fc'}>
            {researchJob.lastRunAt ? (
              <>
                Searched the web <span className="text-white/70">{relativeTime(researchJob.lastRunAt)}</span>
                {researchJob.nextDueAt && <span className="text-white/30"> · next {dueIn(researchJob.nextDueAt)}</span>}
              </>
            ) : (
              <>Web research scheduled, first pass shortly after launch</>
            )}
          </Row>
          {lastResearch && (
            // A broken search must never read as a quiet week — that is the
            // whole reason the service reports the two states separately.
            <p className={`text-[11px] pl-[18px] ${lastResearch.searchBroken ? 'text-red-300/70' : 'text-white/40'}`}>
              {lastResearch.summary}
            </p>
          )}
        </>
      )}

      {scout && (
        <p className="text-[11px] text-white/35 pl-[18px]">
          Idea Scout {scout.lastRunAt
            ? <>last scouted {relativeTime(scout.lastRunAt)}{scout.nextDueAt && <> · again {dueIn(scout.nextDueAt)}</>}</>
            : <>has not scouted yet</>}
        </p>
      )}
    </div>
  )
}

function Row({ icon: Icon, tone, children }) {
  return (
    <p className="flex items-start gap-1.5 text-[11.5px] text-white/50">
      <Icon size={11} style={{ color: tone }} className="flex-shrink-0 mt-[2px]" aria-hidden="true" />
      <span>{children}</span>
    </p>
  )
}
