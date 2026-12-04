// Study mode for usability sessions (Client Discovery update §5.5).
import { describe, it, expect, beforeEach } from 'vitest'
import { initStudy, studyMode, copilotHidden, helpHidden, hiddenAnchors, studyBlocks } from '../study.js'

const visit = (search) => { window.history.replaceState({}, '', `/${search}`); return initStudy() }

beforeEach(() => { sessionStorage.clear(); document.getElementById('pz-study')?.remove(); window.history.replaceState({}, '', '/') })

describe('study mode', () => {
  it('is off unless the address turns it on, and stays on for this tab until ?study=off', () => {
    expect(visit('')).toBeNull()
    expect(visit('?study=copilot-off')).toBe('copilot-off')
    expect(visit('')).toBe('copilot-off')                       // remembered in this tab
    expect(copilotHidden()).toBe(true)
    expect(helpHidden()).toBe(false)
    expect(visit('?study=off')).toBeNull()
    expect(studyMode()).toBeNull()
    expect(visit('?study=nonsense')).toBeNull()
  })

  it('hides Agent .0 by its guide entries, and help too when unassisted', () => {
    visit('?study=unassisted')
    const css = document.getElementById('pz-study').textContent
    for (const id of ['shell.copilot', 'copilot.panel', 'home.composer.do-it', 'shell.help', 'help.show-me']) expect(css).toContain(`[data-pz-id="${id}"]`)
    expect(hiddenAnchors('copilot-off')).not.toContain('shell.help')
    expect(hiddenAnchors('copilot-off')).toContain('home.composer.improve')
    expect(hiddenAnchors('unassisted')).not.toContain('home.composer.start')
  })

  it('switches off the Agent .0 shortcuts, and the help ones when unassisted', () => {
    visit('?study=copilot-off')
    expect(studyBlocks('shortcut.copilot')).toBe(true)
    expect(studyBlocks('shortcut.cheat-sheet')).toBe(false)
    visit('?study=unassisted')
    expect(studyBlocks('shortcut.cheat-sheet')).toBe(true)
    visit('?study=off')
    expect(studyBlocks('shortcut.copilot')).toBe(false)
  })
})
