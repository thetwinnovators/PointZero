// src/pointzero/views/path/editPath.js — opens the Outputs panel's path
// editor from anywhere in a project (user, 2026-12-08: "Never have an empty
// state without a resolution"). "Not in your path" states call it, so the
// control that resolves them is right there. OutputsPanel listens.

export const EDIT_PATH_EVENT = 'pz-edit-path'

export function openEditPath() {
  window.dispatchEvent(new Event(EDIT_PATH_EVENT))
}

/** .0 resumes its run (doitStore.js): the Outputs panel closes, unless you are editing the path. */
export const CLOSE_PATH_EVENT = 'pz-close-path'
export function closeEditPath() {
  window.dispatchEvent(new Event(CLOSE_PATH_EVENT))
}
