// src/pointzero/ui/useContextMenu.js
import { useCallback, useState } from 'react'

export function useContextMenu() {
  const [state, setState] = useState({ open: false, x: 0, y: 0, items: [] })

  const open = useCallback((e, items) => {
    e.preventDefault()
    e.stopPropagation()
    // Shift+Right-Click escape hatch → native browser menu
    if (e.shiftKey) return
    setState({ open: true, x: e.clientX, y: e.clientY, items })
  }, [])

  const close = useCallback(() => setState(s => ({ ...s, open: false })), [])

  // FIX: explicitly pull the boolean out so the `open` function below
  // doesn't shadow it. Consumers use `menu.isOpen` for the boolean
  // and `menu.open(e, items)` to trigger the menu.
  return {
    isOpen: state.open,
    x:      state.x,
    y:      state.y,
    items:  state.items,
    open,
    close,
  }
}
