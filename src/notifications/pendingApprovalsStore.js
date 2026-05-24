// src/notifications/pendingApprovalsStore.js
// Module-level Map so pending approval resolve callbacks survive React tree
// unmount/remount across navigation (e.g., user accidentally navigates away).
// Imported by both ApprovalDialogProvider and NotificationTray.
export const pendingApprovalsStore = new Map()
