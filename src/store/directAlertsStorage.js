// src/store/directAlertsStorage.js
// Post a workflow-originated alert to the in-app Alerts surface.
// Tries the daemon emit endpoint first; falls back to a local queue
// (flowagent.localAlerts) that the Alerts view can optionally read.

import { emit } from '../notifications/notificationsApi.js'

const LOCAL_KEY = 'flowagent.localAlerts'

/**
 * Add an in-app alert. Best-effort — failures are silenced.
 * @param {{ icon?: string, title: string, body?: string, deepLink?: string, severity?: string, workflowId?: string }} data
 */
export async function addAlert(data) {
  const alert = {
    eventType:   'workflow.notification',
    severity:    data.severity  ?? 'info',
    title:       data.title     ?? 'Workflow complete',
    body:        data.body      ?? '',
    deepLink:    data.deepLink  ?? null,
    workflowId:  data.workflowId ?? null,
    timestamp:   Date.now(),
  }

  // Try daemon first
  try {
    await emit(alert)
    return
  } catch {}

  // Daemon offline — queue locally
  try {
    const existing = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]')
    const next = [{ ...alert, id: `la_${Date.now().toString(36)}` }, ...existing].slice(0, 50)
    localStorage.setItem(LOCAL_KEY, JSON.stringify(next))
    // Dispatch synthetic storage event so any listening components pick it up
    window.dispatchEvent(new StorageEvent('storage', {
      key:         LOCAL_KEY,
      newValue:    JSON.stringify(next),
      storageArea: localStorage,
    }))
  } catch {}
}
