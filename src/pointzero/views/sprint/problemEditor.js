// src/pointzero/views/sprint/problemEditor.js — opens the problem statement
// for editing from anywhere in Problem definition (user, 2026-12-08: never a dead end).
// "Write the problem statement first" states call it; DefinePhase opens the
// Problem discovery part and its ProblemCard starts editing.

export const EDIT_PROBLEM_EVENT = 'pz-edit-problem'

// Set until the problem card takes it, so a card that mounts later (after
// moving to Define) still opens its editor.
let pending = false

export function openProblemEditor() {
  pending = true
  window.dispatchEvent(new Event(EDIT_PROBLEM_EVENT))
}

/** True once if an edit was asked for and not yet taken. */
export function takeProblemEdit() {
  const p = pending
  pending = false
  return p
}
