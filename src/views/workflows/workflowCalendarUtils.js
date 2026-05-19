// src/views/workflows/workflowCalendarUtils.js
// Expands scheduled workflow definitions into calendar event objects.

import { WORKFLOWS } from './workflowData.js'
import { getEnabledScheduleIds } from './workflowStorage.js'
import { getExecutions } from './executionStorage.js'

// ── Schedule string parser ─────────────────────────────────────────────────────

const DOW = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }

function parseSchedule(schedule) {
  if (!schedule) return null
  // "Daily at 07:30"
  const daily = schedule.match(/^Daily at (\d{2}):(\d{2})$/)
  if (daily) return { type: 'daily', hour: +daily[1], minute: +daily[2] }
  // "Weekly · Sun 10:00"
  const weekly = schedule.match(/^Weekly · (\w{3}) (\d{2}):(\d{2})$/)
  if (weekly) return { type: 'weekly', dayOfWeek: DOW[weekly[1]] ?? 0, hour: +weekly[2], minute: +weekly[3] }
  return null
}

// ── Main export ────────────────────────────────────────────────────────────────

/**
 * Returns calendar-compatible event objects for all enabled scheduled workflows
 * that fall within [from, to) (both timestamps in ms).
 */
export function getWorkflowCalendarEvents(from, to) {
  const defaults   = WORKFLOWS.filter((w) => w.isEnabled).map((w) => w.id)
  const enabledIds = getEnabledScheduleIds(defaults)
  const executions = getExecutions()

  const scheduled = WORKFLOWS.filter(
    (w) => w.triggerType === 'Scheduled' && enabledIds.includes(w.id) && w.schedule,
  )

  const events = []

  for (const wf of scheduled) {
    const parsed = parseSchedule(wf.schedule)
    if (!parsed) continue

    // Most recent execution for this workflow (for status colour)
    const lastExec = executions.find((e) => e.workflowId === wf.id) ?? null

    const cursor = new Date(from)
    cursor.setHours(0, 0, 0, 0)

    while (cursor.getTime() < to) {
      const match =
        parsed.type === 'daily' ||
        (parsed.type === 'weekly' && cursor.getDay() === parsed.dayOfWeek)

      if (match) {
        const d = new Date(cursor)
        d.setHours(parsed.hour, parsed.minute, 0, 0)
        if (d.getTime() >= from && d.getTime() < to) {
          events.push({
            id:          `wf_${wf.id}_${d.getTime()}`,
            title:       wf.name,
            nextRunAt:   d.toISOString(),
            isWorkflow:  true,
            workflowId:  wf.id,
            schedule:    wf.schedule,
            latestRun:   lastExec ? { status: lastExec.status } : null,
          })
        }
      }

      cursor.setDate(cursor.getDate() + 1)
    }
  }

  return events
}
