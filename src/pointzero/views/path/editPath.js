// src/pointzero/views/path/editPath.js — opens the Outputs panel's path
// editor from anywhere in a project (user, 2026-12-08: "Never have an empty
// state without a resolution"). "Not in your path" states call it, so the
// control that resolves them is right there. OutputsPanel listens.

export const EDIT_PATH_EVENT = 'pz-edit-path'

export function openEditPath() {
  window.dispatchEvent(new Event(EDIT_PATH_EVENT))
}
