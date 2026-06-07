// src/lib/share/shareDialogState.js
// Tiny event helper so deeply-nested rows can open the single ShareDialog
// mounted in AppShell — mirrors openChatWithMessage in src/lib/chatPanelState.js.

export const SHARE_OPEN_EVENT = 'fm-share-open'

/** Open the share dialog for an item. payload = { item, slice }. */
export function openShareDialog(payload) {
  window.dispatchEvent(new CustomEvent(SHARE_OPEN_EVENT, { detail: payload }))
}
