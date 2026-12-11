// src/pointzero/views/client/focusIntake.js — put the cursor in an intake
// field on Define (from the tracker, or the header's next step).

export function focusIntake(key) {
  const el = document.querySelector(`[data-pz-id="frame.intake.field"][data-pz-entity-id="${key}"]`)
  el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  el?.focus({ preventScroll: true })
}
