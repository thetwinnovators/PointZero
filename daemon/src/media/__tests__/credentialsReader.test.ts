import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('readMediaCredentials', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = join(tmpdir(), `creds-test-${Date.now()}`)
    mkdirSync(join(tmpDir, '.flowagent'), { recursive: true })
  })

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('returns empty object when connections.json missing', async () => {
    const { readMediaCredentials } = await import('../credentialsReader.js')
    expect(readMediaCredentials(tmpDir)).toEqual({})
  })

  it('returns empty object when connections.json is invalid JSON', async () => {
    writeFileSync(join(tmpDir, '.flowagent', 'connections.json'), 'not-json')
    const { readMediaCredentials } = await import('../credentialsReader.js')
    expect(readMediaCredentials(tmpDir)).toEqual({})
  })

  it('returns higgsfield creds when both keyId and keySecret present', async () => {
    writeFileSync(join(tmpDir, '.flowagent', 'connections.json'), JSON.stringify({
      higgsfield: { keyId: 'kid', keySecret: 'ksec' }
    }))
    const { readMediaCredentials } = await import('../credentialsReader.js')
    expect(readMediaCredentials(tmpDir).higgsfield).toEqual({ keyId: 'kid', keySecret: 'ksec' })
  })

  it('returns undefined higgsfield when keySecret missing', async () => {
    writeFileSync(join(tmpDir, '.flowagent', 'connections.json'), JSON.stringify({
      higgsfield: { keyId: 'kid' }
    }))
    const { readMediaCredentials } = await import('../credentialsReader.js')
    expect(readMediaCredentials(tmpDir).higgsfield).toBeUndefined()
  })

  it('returns undefined higgsfield when keyId missing', async () => {
    writeFileSync(join(tmpDir, '.flowagent', 'connections.json'), JSON.stringify({
      higgsfield: { keySecret: 'ksec' }
    }))
    const { readMediaCredentials } = await import('../credentialsReader.js')
    expect(readMediaCredentials(tmpDir).higgsfield).toBeUndefined()
  })

  it('returns falai creds when key present', async () => {
    writeFileSync(join(tmpDir, '.flowagent', 'connections.json'), JSON.stringify({
      falai: { key: 'fal-key-123' }
    }))
    const { readMediaCredentials } = await import('../credentialsReader.js')
    expect(readMediaCredentials(tmpDir).falai).toEqual({ key: 'fal-key-123' })
  })

  it('returns undefined falai when key missing', async () => {
    writeFileSync(join(tmpDir, '.flowagent', 'connections.json'), JSON.stringify({ falai: {} }))
    const { readMediaCredentials } = await import('../credentialsReader.js')
    expect(readMediaCredentials(tmpDir).falai).toBeUndefined()
  })
})
