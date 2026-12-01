// scripts/pointzero/eslint-plugin-pointzero.mjs — PointZero's own lint rules.
//
// pointzero/require-anchor (Copilot update AW-1): every interactive element
// carries a stable anchor, data-pz-id="area.element" (or pzId="…" on the
// design components, which pass it through). Outside src/pointzero/design/
// components the value must be a string literal, so check-manifest.mjs can
// read it without running the code; a wrapper may hand its caller's literal
// down unchanged (pzId={pzId}). Per-item instances share one anchor and
// add data-pz-entity-id for the instance.

const INTERACTIVE = new Set([
  'button', 'a', 'input', 'textarea', 'select', 'summary',
  'Link', 'NavLink', 'Button', 'TextField', 'TextArea', 'Checkbox', 'Segmented', 'IconButton',
])
const HANDLERS = new Set(['onClick', 'onKeyDown', 'onMouseDown'])

/**
 * `pzId={pzId}` or `pzId={props.pzId}`: a wrapper handing its caller's anchor
 * down. The caller writes the literal, where the manifest check reads it.
 */
function handsDown(anchor) {
  const e = anchor.value?.type === 'JSXExpressionContainer' ? anchor.value.expression : null
  if (!e) return false
  return (e.type === 'Identifier' && e.name === 'pzId')
    || (e.type === 'MemberExpression' && !e.computed && e.property?.name === 'pzId')
}

function attr(node, name) {
  return node.attributes.find((a) => a.type === 'JSXAttribute' && a.name?.name === name)
}

const requireAnchor = {
  meta: {
    type: 'problem',
    docs: { description: 'Interactive elements need a data-pz-id anchor (Copilot manifest)' },
    schema: [],
    messages: {
      missing: '<{{name}}> is interactive and needs data-pz-id="area.element" (or pzId) — Copilot and Help point at it.',
      literal: 'The anchor on <{{name}}> must be a string literal so the manifest check can read it.',
    },
  },
  create(context) {
    const file = (context.filename ?? context.getFilename()).split('\\').join('/')
    const passThrough = file.includes('/src/pointzero/design/components/')
    return {
      JSXOpeningElement(node) {
        const name = node.name.type === 'JSXIdentifier' ? node.name.name : null
        if (!name) return
        const hasHandler = node.attributes.some((a) => a.type === 'JSXAttribute' && HANDLERS.has(a.name?.name))
        const role = attr(node, 'role')
        const isRoleButton = role?.value?.type === 'Literal' && ['button', 'link', 'menuitem', 'tab', 'checkbox', 'switch'].includes(role.value.value)
        if (!INTERACTIVE.has(name) && !hasHandler && !isRoleButton) return
        if (name === 'input' && attr(node, 'type')?.value?.value === 'hidden') return
        const anchor = attr(node, 'data-pz-id') ?? attr(node, 'pzId')
        if (!anchor) {
          if (node.attributes.some((a) => a.type === 'JSXSpreadAttribute') && passThrough) return
          context.report({ node, messageId: 'missing', data: { name } })
          return
        }
        if (!passThrough && anchor.value?.type !== 'Literal' && !handsDown(anchor)) context.report({ node: anchor, messageId: 'literal', data: { name } })
      },
    }
  },
}

export default { rules: { 'require-anchor': requireAnchor } }
