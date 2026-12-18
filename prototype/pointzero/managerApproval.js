// prototype/pointzero/managerApproval.js — the manager's approval, acted out.
//
// The prototype has one person in it, so the manager who signs the decision
// on the Decide page is simulated (user, 2026-12-18): a cursor with their name
// moves to the decision form the app already has, chooses Validated, picks
// them as the person who decided, writes the reason and selects Save and sign.
// The app records the signed decision itself.

import { LEADERS } from '../../src/pointzero/core/team.js'
import { sleep, find, waitFor, setNative, typeInto, makeCursor } from './actOut.js'

/**
 * Act out the approval. `go(to)` navigates in the app; `sprintId` is the
 * project; `approval` = { by: leader id, reason }. Resolves with the leader.
 */
export async function simulateApproval({ go, sprintId, approval, onStep = () => {} }) {
  const leader = LEADERS.find((p) => p.id === approval?.by) ?? LEADERS[0]
  onStep(`${leader.name} is opening your decision`)
  go(`/sprints/${encodeURIComponent(sprintId)}?phase=decide&part=decision`)
  const by = await waitFor('select[data-pz-id="decide.disposition.by"]', 15000, 'The decision form did not open.')
  const cursor = makeCursor(`${leader.name}, ${leader.role}`, 3)
  try {
    onStep(`${leader.name} chooses Validated`)
    const radio = find('input[data-pz-id="decide.disposition.choice"][value="validated"]')
    if (!radio) throw new Error('The decision form has no Validated choice.')
    await cursor.to(radio.closest('label') ?? radio)
    radio.click()
    await sleep(400)

    onStep(`${leader.name} signs as the person who decided`)
    await cursor.to(by)
    setNative(by, leader.id)
    await sleep(400)

    onStep(`${leader.name} writes the reason`)
    const reason = find('textarea[data-pz-id="decide.disposition.reason"]')
    await cursor.to(reason)
    await typeInto(reason, String(approval?.reason ?? 'The score and the checked evidence support going ahead.'))
    await sleep(300)

    onStep(`${leader.name} selects Save and sign`)
    const save = find('button[data-pz-id="decide.disposition.save"]')
    await cursor.to(save)
    if (save.disabled) throw new Error('Save and sign is not available: the form is not complete.')
    save.click()
    const signed = await waitFor('[data-pz-id="decide.disposition.signed"]', 5000, 'The signed decision did not appear.')
    await cursor.to(signed)
    await sleep(600)
    return leader
  } finally {
    cursor.remove()
  }
}
