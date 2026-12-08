// src/pointzero/views/sprint/problemEditor.js — opens the problem statement
// for editing from anywhere in Define (user, 2026-12-08: never a dead end).
// "Write the problem statement first" states call it; DefinePhase opens the
// Problem discovery part and its ProblemCard starts editing.

export const EDIT_PROBLEM_EVENT = 'pz-edit-problem'

export function openProblemEditor() {
  window.dispatchEvent(new Event(EDIT_PROBLEM_EVENT))
}
