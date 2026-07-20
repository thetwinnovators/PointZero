import { describe, it, vi } from 'vitest'
import assert from 'node:assert/strict'
import { OllamaWatchdog } from '../ollamaWatchdog.js'

function makeDeps(overrides: Partial<Parameters<typeof harness>[0]> = {}) {
  return harness({ control: true, inference: true, restartOk: true, ...overrides })
}

function harness(state: { control: boolean; inference: boolean; restartOk: boolean; now?: number }) {
  const calls = { restart: 0, notifications: [] as string[] }
  const deps = {
    probeControl:   vi.fn(async () => state.control),
    probeInference: vi.fn(async () => state.inference),
    restart:        vi.fn(async () => { calls.restart++; return state.restartOk }),
    notify:         vi.fn((n: any) => { calls.notifications.push(n.eventType) }),
    now:            () => state.now ?? 1_000_000,
  }
  return { deps, calls, state }
}

describe('OllamaWatchdog wedge detection', () => {
  it('healthy inference → no action, strikes reset', async () => {
    const { deps, calls } = makeDeps()
    const wd = new OllamaWatchdog(deps)
    assert.equal(await wd.tick(), 'healthy')
    assert.equal(calls.restart, 0)
  })

  it('control plane down → stands down (container-down is not the wedge signature)', async () => {
    const { deps, calls } = makeDeps({ control: false })
    const wd = new OllamaWatchdog(deps)
    assert.equal(await wd.tick(), 'control-down')
    assert.equal(deps.probeInference.mock.calls.length, 0)  // never probes inference
    assert.equal(calls.restart, 0)
  })

  it('first failed inference is only a strike — no restart', async () => {
    const { deps, calls } = makeDeps({ inference: false })
    const wd = new OllamaWatchdog(deps)
    assert.equal(await wd.tick(), 'strike')
    assert.equal(calls.restart, 0)
  })

  it('two consecutive failed probes → restart + notification', async () => {
    const { deps, calls } = makeDeps({ inference: false })
    const wd = new OllamaWatchdog(deps)
    await wd.tick()
    assert.equal(await wd.tick(), 'restarted')
    assert.equal(calls.restart, 1)
    assert.deepEqual(calls.notifications, ['ollama_watchdog_restarted'])
  })

  it('a healthy probe between failures resets the strike counter', async () => {
    const h = makeDeps({ inference: false })
    const wd = new OllamaWatchdog(h.deps)
    await wd.tick()                    // strike 1
    h.state.inference = true
    assert.equal(await wd.tick(), 'healthy')
    h.state.inference = false
    assert.equal(await wd.tick(), 'strike')  // back to strike 1, NOT a restart
    assert.equal(h.calls.restart, 0)
  })

  it('restart command failure is surfaced, not swallowed', async () => {
    const { deps, calls } = makeDeps({ inference: false, restartOk: false })
    const wd = new OllamaWatchdog(deps)
    await wd.tick()
    assert.equal(await wd.tick(), 'restart-failed')
    assert.deepEqual(calls.notifications, ['ollama_watchdog_restart_failed'])
  })

  it('gives up after maxRestartsPerWindow and notifies exactly once', async () => {
    const h = makeDeps({ inference: false })
    const wd = new OllamaWatchdog(h.deps, { maxRestartsPerWindow: 2 })
    // Restart #1 (strikes 1+2), restart #2 (strikes 3+4)
    await wd.tick(); await wd.tick()
    await wd.tick(); await wd.tick()
    assert.equal(h.calls.restart, 2)
    // Third confirmed wedge → gave-up, no third restart
    await wd.tick()
    assert.equal(await wd.tick(), 'gave-up')
    assert.equal(h.calls.restart, 2)
    // Give-up notification fired once even across further ticks
    await wd.tick(); await wd.tick()
    assert.equal(h.calls.notifications.filter(n => n === 'ollama_watchdog_gave_up').length, 1)
  })

  it('healthy inference clears the give-up window', async () => {
    const h = makeDeps({ inference: false })
    const wd = new OllamaWatchdog(h.deps, { maxRestartsPerWindow: 1 })
    await wd.tick(); await wd.tick()   // restart #1
    await wd.tick(); await wd.tick()   // → gave-up
    assert.equal(h.calls.restart, 1)
    h.state.inference = true
    await wd.tick()                    // healthy — resets window + gaveUp
    h.state.inference = false
    await wd.tick()
    assert.equal(await wd.tick(), 'restarted')  // allowed to act again
    assert.equal(h.calls.restart, 2)
  })
})
