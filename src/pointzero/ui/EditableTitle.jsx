// src/pointzero/ui/EditableTitle.jsx — the project's name in a workspace
// header, renamed in place (user, 2026-12-04: "make this editable by double
// clicking on the title"). Double-click, or Enter / F2 while the heading has
// focus, opens a box with the same type; Enter or leaving the box saves,
// Escape puts the name back.

import { useEffect, useRef, useState } from 'react'

export default function EditableTitle({ value, onSave, className = '', pzId }) {
  const [draft, setDraft] = useState(null)
  const box = useRef(null)
  const editing = draft !== null

  useEffect(() => { if (editing) box.current?.select() }, [editing])

  function done(save) {
    if (save && draft.trim() && draft.trim() !== value) onSave(draft)
    setDraft(null)
  }

  if (editing) {
    return (
      <input
        ref={box}
        data-pz-id={pzId}
        aria-label="Project name"
        maxLength={200}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => done(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); done(true) }
          if (e.key === 'Escape') { e.preventDefault(); done(false) }
        }}
        className={`${className} rounded-sm border border-primary bg-page px-2 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-focus`}
      />
    )
  }
  return (
    <h1
      data-pz-id={pzId}
      tabIndex={-1}
      title={`${value} (double-click to rename)`}
      onDoubleClick={() => setDraft(value)}
      onKeyDown={(e) => { if (e.key === 'F2' || e.key === 'Enter') { e.preventDefault(); setDraft(value) } }}
      className={`${className} cursor-text rounded-sm hover:bg-subtle`}
    >
      {value}
    </h1>
  )
}
