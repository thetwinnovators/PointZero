// Show me never leaves you without the visual context: when a control is not
// on screen, it points at the part of the page that holds it (user, 2026-12-03).
import { describe, it, expect, afterEach } from 'vitest'
import { locateNear } from '../copilot/guideStore.js'

// jsdom has no layout; treat every element as on screen unless marked hidden.
const show = (el) => { el.getClientRects = () => (el.dataset.hidden ? [] : [{}]); return el }
const mount = (html) => {
  document.body.innerHTML = html
  document.querySelectorAll('*').forEach(show)
}
afterEach(() => { document.body.innerHTML = '' })

describe('locateNear', () => {
  it('points at the parent area of a control that is not on screen', () => {
    mount('<main><section data-pz-id="validate.form"><input data-pz-id="validate.form.statement"></section></main>')
    expect(locateNear('validate.form.type').dataset.pzId).toBe('validate.form')
  })
  it('falls back to the shallowest visible control of the same area', () => {
    mount('<main><div data-pz-id="validate.register"><button data-pz-id="validate.register.add"></button></div></main>')
    expect(locateNear('validate.form.type').dataset.pzId).toBe('validate.register')
  })
  it('skips hidden controls and the guide layer itself', () => {
    mount('<main><div data-pz-id="decide.verdict" data-hidden="1"></div><div data-pz-guide><b data-pz-id="decide.note"></b></div></main>')
    expect(locateNear('decide.verdict.why').tagName).toBe('MAIN')
  })
  it('falls back to the main region when nothing of its area is on the page', () => {
    mount('<main id="main"><p>Empty</p></main>')
    expect(locateNear('toast.dismiss').id).toBe('main')
  })
})
