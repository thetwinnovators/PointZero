/**
 * Does the HTML inventory run under tsx?
 *
 * The __name fault only exists under a transpiler that injects the helper, so
 * a vitest run proves nothing about it — vitest and tsx do not transpile the
 * same way. This calls the real `takeInventory` through tsx, which is how the
 * daemon runs, against a real file.
 */
import { mkdtempSync, mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join } from 'node:path'
import { ensureWorkspace } from '../src/flow-code-build/execution/workspace.js'
import { takeInventory } from '../src/flow-code-build/refactor/inventory.js'

const SOURCE = join(
  homedir(),
  '.flowagent/flow-code-build/projects/i-want-to-update-my-pda-workshop-companion-tool',
  'source/PDA_Workshop_Companion-1-.html',
)

async function main(): Promise<void> {
  if (!existsSync(SOURCE)) {
    console.log(`SKIP: no such file ${SOURCE}`)
    return
  }

  const dataDir = mkdtempSync(join(tmpdir(), 'fcb-probe-'))
  const workspace = ensureWorkspace(dataDir, 'probe-project')
  mkdirSync(workspace.resolve('source'), { recursive: true })
  copyFileSync(SOURCE, workspace.resolve('source/page.html'))

  try {
    const started = Date.now()
    const inventories = await takeInventory(workspace, ['source/page.html'])
    const inv = inventories[0]
    console.log('RESULT ok')
    console.log(`  files:  ${inventories.length}`)
    console.log(`  blocks: ${inv?.blocks?.length ?? 0}`)
    console.log(`  links:  ${inv?.links?.length ?? 0}`)
    console.log(`  ms:     ${Date.now() - started}`)
  } catch (e) {
    console.log('RESULT failed')
    console.log(`  ${e instanceof Error ? e.message : String(e)}`)
    process.exitCode = 1
  }
}

void main()
