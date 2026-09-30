import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
const id = readFileSync(process.env.TEMP + '/fcb-clean-run.txt', 'utf8').trim()
const since = '2026-09-30T18:36:00'
const look = () => {
  const db = new Database('C:/Users/JenoU/.flowagent/flow-code-build.db', { readonly: true })
  const run = db.prepare('SELECT status, current_phase, error FROM fcb_runs WHERE id = ?').get(id) as any
  const n = db.prepare('SELECT COUNT(*) n FROM fcb_tool_calls WHERE run_id = ? AND created_at > ?').get(id, since) as any
  const nodes = db.prepare('SELECT phase, status FROM fcb_phase_nodes WHERE run_id = ?').all(id) as any[]
  db.close()
  return { run, calls: n.n, nodes }
}
const deadline = Date.now() + 25 * 60_000
let s = look()
while (s.run.status === 'running' && Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 30_000))
  s = look()
}
console.log(`FINAL: ${s.run.status} @ ${s.run.current_phase}`)
if (s.run.error) console.log(`error: ${s.run.error}`)
console.log(`tool calls this pass: ${s.calls}`)
console.log('phases:')
for (const n of s.nodes) console.log(`  ${n.phase.padEnd(16)} ${n.status}`)
