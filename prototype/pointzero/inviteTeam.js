// prototype/pointzero/inviteTeam.js — inviting the team, acted out.
//
// The collaboration feature, shown (user, 2026-12-18: "Simulate the
// collaboration/invite feature"): a cursor labelled as the viewer opens Share
// on the project, invites two of the app's made-up test people, one who can
// comment and one who can edit, and closes the panel. The app's own team
// simulation does the rest: they join a moment later and their cursors move
// around the project (views/team). Nobody is emailed.

import { TEST_PEOPLE, OWNER, loadTeam } from '../../src/pointzero/core/team.js'
import { sleep, find, waitFor, setNative, typeInto, makeCursor } from './actOut.js'

const PLAN = [{ role: 'comment' }, { role: 'edit' }]

/** Invite two test people who are not on the project yet. Resolves with their names. */
export async function simulateInvite({ sprintId, onStep = () => {} }) {
  const members = loadTeam(sprintId) ?? []
  const people = TEST_PEOPLE.filter((p) => !members.some((m) => m.email === p.email)).slice(0, PLAN.length)
  if (!people.length) throw new Error('Everyone in the test list is already on this project.')
  const share = await waitFor('button[data-pz-id="team.share.open"]', 8000, 'Share is not on this page: open the project first.')
  const cursor = makeCursor(`${OWNER.name} (you, simulated)`, 1)
  const invited = []
  try {
    onStep('Opening Share')
    await cursor.to(share)
    share.click()
    const who = await waitFor('input[data-pz-id="team.invite.who"]', 5000, 'The share panel did not open.')
    for (const [i, p] of people.entries()) {
      onStep(`Inviting ${p.name}`)
      await cursor.to(who)
      await typeInto(who, p.email)
      const role = find('select[data-pz-id="team.invite.role"]')
      await cursor.to(role)
      setNative(role, PLAN[i].role)
      await sleep(300)
      const send = find('button[data-pz-id="team.invite.send"]')
      await cursor.to(send)
      send.click()
      invited.push(p.name)
      await sleep(900)
    }
    onStep('Closing Share')
    const done = find('button[data-pz-id="team.panel.done"]')
    if (done) { await cursor.to(done); done.click() }
    await sleep(400)
    return invited
  } finally {
    cursor.remove()
  }
}
