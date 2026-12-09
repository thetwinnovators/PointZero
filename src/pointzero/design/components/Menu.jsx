// src/pointzero/design/components/Menu.jsx — the one menu (component library, 2026-12-09).
//
// Merges UserMenu and SourcePicker (light) and the Show me right-click menu
// (dark, approved for the contextual menu only). WAI-ARIA menu button
// pattern: the trigger has aria-haspopup="menu" and aria-expanded; Down or
// Enter opens on the first item, Up on the last; arrow keys, Home, End and
// typing a letter move; Right opens a submenu, Left or Esc closes it; Esc
// closes the menu and returns focus to the trigger; Tab closes and moves on.
// A disabled item stays readable and says why, under its label.
//
// Items: { id, label, icon?, hint?, shortcut?, onSelect?, disabled?: 'reason',
//          kind?: 'radio' | 'checkbox', checked?, items?: [...] (a submenu),
//          pzId?, entityId?, title? (a screen keeps its own anchors, rollout 2026-12-09) }
// disabled: true (no reason) is for a run of items that share one reason,
// shown once under the last of them.
//        { separator: true }  { group: 'Label', items: [...] }
//
// Also here: ContextMenu (the dark menu at the pointer) and ExpandableMenu
// (sections that open in place, for side navigation).

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, ChevronRight } from 'lucide-react'
import Button from './Button.jsx'

const LOOKS = {
  light: {
    box: 'rounded-md border border-line bg-page text-ink shadow-raised',
    item: 'text-body text-ink hover:bg-subtle focus:bg-subtle',
    hover: 'bg-subtle',
    off: 'cursor-not-allowed text-ink-muted',
    soft: 'text-ink-soft',
    rule: 'border-line',
    mark: 'text-primary',
  },
  dark: {
    box: 'rounded-md border border-bar-control bg-bar text-page shadow-lift',
    item: 'text-caption text-page hover:bg-page/10 focus:bg-page/15',
    hover: 'bg-page/10',
    off: 'cursor-not-allowed text-caption text-page/45',
    soft: 'text-page/60',
    rule: 'border-page/15',
    mark: 'text-primary-tint',
  },
}

const ITEM = 'flex min-h-8 w-full items-start gap-3 rounded-sm px-3 py-2 text-left transition-colors duration-150 ease-out-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus'

/** The menu's own items, not those of an open submenu inside it. */
function ownItems(root) {
  if (!root) return []
  return [...root.querySelectorAll('[data-menu-item]')].filter((el) => el.closest('[role="menu"]') === root)
}

function flatten(items) {
  return items.flatMap((it) => (it.group ? it.items : it.separator ? [] : [it]))
}

/**
 * The list itself: role="menu", its keys and its submenus. MenuButton and
 * ContextMenu place it; `focus` puts focus on the first or last item when it
 * appears (null leaves focus alone, for a picture of an open menu).
 */
export function MenuList({ pzId, label, items, look = 'light', onClose = () => {}, focus = 'first', nested = false, id, className = 'w-72', style, bare = false }) {
  const root = useRef(null)
  const typed = useRef({ text: '', at: 0 })
  const [sub, setSub] = useState(null)
  const L = LOOKS[look] ?? LOOKS.light
  const flat = flatten(items)

  useEffect(() => {
    if (!focus) return
    const list = ownItems(root.current)
    ;(focus === 'last' ? list.at(-1) : list[0])?.focus()
  }, [focus])

  function focusItem(itemId) {
    ownItems(root.current).find((el) => el.dataset.menuId === itemId)?.focus()
  }

  function choose(it) {
    if (it.disabled) return
    if (it.items) { setSub((s) => (s?.id === it.id ? null : { id: it.id, focus: 'first' })); return }
    it.onSelect?.()
    onClose('select')
  }

  function onKey(e) {
    if (e.target.closest('[role="menu"]') !== root.current) return
    const list = ownItems(root.current)
    const i = list.indexOf(document.activeElement)
    const go = (n) => { e.preventDefault(); list[(n + list.length) % list.length]?.focus() }
    const it = flat.find((x) => x.id === e.target.dataset?.menuId)
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(list.length - 1)
    else if (e.key === 'ArrowRight' && it?.items && !it.disabled) { e.preventDefault(); setSub({ id: it.id, focus: 'first' }) }
    else if (e.key === 'ArrowLeft' && nested) { e.preventDefault(); e.stopPropagation(); onClose('back') }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(nested ? 'back' : 'escape') }
    else if (e.key === 'Tab') onClose('tab')
    else if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Typeahead: letters typed within half a second build one prefix.
      const t = typed.current
      t.text = e.timeStamp - t.at < 500 ? t.text + e.key.toLowerCase() : e.key.toLowerCase()
      t.at = e.timeStamp
      const order = [...list.slice(i + 1), ...list.slice(0, i + 1)]
      order.find((el) => el.textContent.trim().toLowerCase().startsWith(t.text))?.focus()
    }
  }

  function closeSub(why) {
    const was = sub?.id
    setSub(null)
    if (why === 'back') focusItem(was)
    else onClose(why)
  }

  function renderItem(it) {
    const role = it.kind === 'radio' ? 'menuitemradio' : it.kind === 'checkbox' ? 'menuitemcheckbox' : 'menuitem'
    const open = sub?.id === it.id
    const Icon = it.icon
    const forced = it.forceState === 'hover' ? L.hover : it.forceState === 'focus' ? 'outline-2 -outline-offset-2 outline-focus' : ''
    return (
      <div key={it.id} role="none" className="relative">
        <button
          type="button"
          role={role}
          tabIndex={-1}
          data-pz-id={it.pzId ?? pzId}
          data-pz-entity-id={it.entityId ?? it.id}
          title={it.title}
          data-menu-item=""
          data-menu-id={it.id}
          aria-checked={it.kind ? Boolean(it.checked) : undefined}
          aria-disabled={it.disabled ? 'true' : undefined}
          aria-haspopup={it.items ? 'menu' : undefined}
          aria-expanded={it.items ? open : undefined}
          aria-keyshortcuts={it.shortcutKeys}
          onClick={() => choose(it)}
          className={`${ITEM} ${it.disabled ? L.off : L.item} ${forced}`}
        >
          {Icon && <Icon size={16} strokeWidth={1.5} aria-hidden="true" className={`mt-0.5 shrink-0 ${it.disabled ? '' : L.soft}`} />}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={it.checked ? 'font-semibold' : ''}>{it.label}</span>
            {(it.hint || typeof it.disabled === 'string') && (
              <span className={`text-caption font-normal ${it.disabled ? '' : L.soft}`}>{typeof it.disabled === 'string' ? it.disabled : it.hint}</span>
            )}
          </span>
          {it.shortcut && <kbd className={`mt-0.5 shrink-0 font-data text-caption font-normal ${L.soft}`}>{it.shortcut}</kbd>}
          {it.kind && it.checked && <Check size={16} strokeWidth={1.75} aria-hidden="true" className={`mt-0.5 shrink-0 ${L.mark}`} />}
          {it.items && <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" className={`mt-0.5 shrink-0 ${L.soft}`} />}
        </button>
        {open && (
          // Beside its item from 640 px; below it, indented, on a phone.
          <div className="absolute left-4 top-full sm:left-full sm:top-0 sm:ml-1" style={{ zIndex: 1 }}>
            <MenuList pzId={pzId} label={it.label} items={it.items} look={look} nested focus={sub.focus} onClose={closeSub} className={className} />
          </div>
        )}
      </div>
    )
  }

  return (
    <div ref={root} id={id} role="menu" aria-label={label} data-pz-id={pzId} onKeyDown={onKey}
      className={bare ? `flex flex-col ${className}` : `flex flex-col p-1.5 ${L.box} ${className}`} style={style}>
      {items.map((it, i) => {
        if (it.separator) return <div key={`sep-${i}`} role="separator" className={`my-1.5 border-t ${L.rule}`} />
        if (it.group) {
          return (
            <div key={it.group} role="group" aria-label={it.group} className={`flex flex-col border-b py-1.5 first:pt-0 last:border-b-0 last:pb-0 ${L.rule}`}>
              <p aria-hidden="true" className={`px-3 pb-1 text-caption font-semibold ${L.soft}`}>{it.group}</p>
              {it.items.map(renderItem)}
            </div>
          )
        }
        return renderItem(it)
      })}
    </div>
  )
}

/**
 * A button that opens a menu below it. `label` names the button (and the
 * menu, unless `menuLabel` is given); with `iconOnly` it shows only `icon`.
 * `trigger` draws a screen's own trigger instead of a Button, such as the
 * account photo or a source chip: trigger(props) must spread `props` (ref,
 * aria attributes, onClick, onKeyDown) onto one button (rollout, 2026-12-09).
 * `header` sits in the same box above the items and is not part of the menu,
 * such as who you are signed in as.
 */
export function MenuButton({ pzId, label, menuLabel, items, look = 'light', variant = 'secondary', size = 'inner', icon, iconOnly = false, align = 'start', menuClassName = 'w-72', disabled = false, className = '', trigger: renderTrigger = null, header = null }) {
  const [open, setOpen] = useState(null)
  const wrap = useRef(null)
  // The trigger element, kept in state (a callback ref) so a screen's own trigger can take it.
  const [triggerEl, setTriggerEl] = useState(null)
  const id = useId()

  // A click outside closes it, without moving focus.
  useEffect(() => {
    if (!open) return undefined
    const away = (e) => { if (!wrap.current?.contains(e.target)) setOpen(null) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])

  const close = (why) => { setOpen(null); if (why !== 'tab') triggerEl?.focus() }
  const Icon = icon
  const triggerProps = {
    ref: setTriggerEl,
    'aria-haspopup': 'menu',
    'aria-expanded': Boolean(open),
    'aria-controls': open ? `${id}-menu` : undefined,
    onClick: () => setOpen((o) => (o ? null : 'first')),
    onKeyDown: (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setOpen('first') }
      if (e.key === 'ArrowUp') { e.preventDefault(); setOpen('last') }
    },
  }

  return (
    <div ref={wrap} className={`relative inline-flex ${className}`}>
      {renderTrigger ? renderTrigger(triggerProps) : <Button
        ref={setTriggerEl}
        pzId={pzId}
        data-pz-entity-id="menu-button"
        variant={variant}
        size={iconOnly ? 'icon' : size}
        icon={iconOnly ? undefined : icon}
        iconRight={iconOnly ? undefined : ChevronDown}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={Boolean(open)}
        aria-controls={open ? `${id}-menu` : undefined}
        aria-label={iconOnly ? label : undefined}
        onClick={() => setOpen((o) => (o ? null : 'first'))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setOpen('first') }
          if (e.key === 'ArrowUp') { e.preventDefault(); setOpen('last') }
        }}
      >
        {iconOnly ? Icon && <Icon size={16} strokeWidth={1.5} aria-hidden="true" /> : label}
      </Button>}
      {open && (
        <div className={`absolute top-full mt-1 ${align === 'end' ? 'right-0' : 'left-0'}`} style={{ zIndex: 'var(--z-menu)' }}>
          {header ? (
            <div className={`flex flex-col p-1.5 ${(LOOKS[look] ?? LOOKS.light).box} ${menuClassName}`}>
              {header}
              <MenuList pzId={pzId} id={`${id}-menu`} label={menuLabel ?? label} items={items} look={look} focus={open} onClose={close} bare className="w-full" />
            </div>
          ) : (
            <MenuList pzId={pzId} id={`${id}-menu`} label={menuLabel ?? label} items={items} look={look} focus={open} onClose={close} className={menuClassName} />
          )}
        </div>
      )}
    </div>
  )
}

/**
 * The dark menu at the pointer (right-click, Shift+F10 or the Menu key).
 * Kept inside the window; a click anywhere else closes it. `returnTo` is
 * the element focus goes back to when it closes by keyboard or a choice.
 */
export function ContextMenu({ pzId, open, x = 0, y = 0, label, items, onClose, returnTo = null, look = 'dark', className = 'w-72', backdropPzId = null }) {
  const box = useRef(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!open || !el) return
    const { width, height } = el.getBoundingClientRect()
    el.style.left = `${Math.max(8, Math.min(x, window.innerWidth - width - 8))}px`
    el.style.top = `${Math.max(8, Math.min(y, window.innerHeight - height - 8))}px`
  }, [open, x, y])
  if (!open) return null
  const close = (why) => {
    onClose(why)
    if (why !== 'away') returnTo?.current?.focus()
  }
  return createPortal(
    <>
      <div aria-hidden="true" data-pz-id={backdropPzId ?? pzId} data-pz-entity-id="context-backdrop" className="fixed inset-0" style={{ zIndex: 'var(--z-menu)' }}
        onMouseDown={() => close('away')} onContextMenu={(e) => { e.preventDefault(); close('away') }} />
      <div ref={box} className="fixed" style={{ left: x, top: y, zIndex: 'calc(var(--z-menu) + 1)' }}>
        <MenuList pzId={pzId} label={label} items={items} look={look} onClose={close} className={`max-h-[calc(100vh-1rem)] overflow-y-auto ${className}`} />
      </div>
    </>,
    document.body,
  )
}

/**
 * Side navigation in sections that open in place (the disclosure pattern:
 * buttons with aria-expanded over lists of links). Built from Accordion and
 * Menu. `sections`: [{ id, label, icon?, items: [{ id, label }] }];
 * `current` is the open page's item id, marked with aria-current.
 */
export function ExpandableMenu({ pzId, label, sections, current = null, onSelect, defaultOpen = [] }) {
  const [openIds, setOpenIds] = useState(defaultOpen)
  const id = useId()
  const toggle = (sid) => setOpenIds((o) => (o.includes(sid) ? o.filter((x) => x !== sid) : [...o, sid]))
  return (
    <nav aria-label={label}>
      <ul className="flex flex-col gap-1">
        {sections.map((s) => {
          const on = openIds.includes(s.id)
          const Icon = s.icon
          const holds = s.items.some((it) => it.id === current)
          return (
            <li key={s.id}>
              <button type="button" data-pz-id={pzId} data-pz-entity-id={s.id} aria-expanded={on} aria-controls={`${id}-${s.id}`} onClick={() => toggle(s.id)}
                className="flex w-full items-center gap-2 rounded-sm px-3 py-2 text-left text-body font-semibold text-heading transition-colors duration-150 ease-out-soft hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus">
                <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" className={`shrink-0 text-ink-soft transition-transform duration-150 motion-reduce:transition-none ${on ? 'rotate-90' : ''}`} />
                {Icon && <Icon size={16} strokeWidth={1.5} aria-hidden="true" className="shrink-0 text-ink-soft" />}
                <span className="flex-1">{s.label}</span>
                {!on && holds && <span className="text-caption font-normal text-ink-soft">Open page inside</span>}
              </button>
              <ul id={`${id}-${s.id}`} hidden={!on} className="mt-1 flex flex-col gap-1 pl-9">
                {s.items.map((it) => {
                  const here = it.id === current
                  return (
                    <li key={it.id}>
                      <button type="button" data-pz-id={pzId} data-pz-entity-id={it.id} aria-current={here ? 'page' : undefined} onClick={() => onSelect?.(it.id)}
                        className={`flex w-full items-center rounded-sm px-3 py-2 text-left text-body transition-colors duration-150 ease-out-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${here ? 'bg-title font-semibold text-page' : 'text-ink hover:bg-canvas hover:text-heading'}`}>
                        {it.label}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
