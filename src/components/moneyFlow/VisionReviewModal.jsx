// src/components/moneyFlow/VisionReviewModal.jsx
//
// Draggable review modal for vision-extracted transactions. User confirms
// before any persistence happens. See FlowAgent-Vision-Pipeline-Spec.md.

import { useState, useRef } from 'react'
import { X, Trash2, Check, AlertTriangle } from 'lucide-react'

export default function VisionReviewModal({ rows: initialRows, kind, onConfirm, onClose }) {
  const [rows, setRows] = useState(() =>
    initialRows.map((r, i) => ({ _id: `row_${i}`, ...r }))
  )
  const dragRef = useRef({ x: 0, y: 0, dragging: false })
  const [pos, setPos] = useState({ x: 0, y: 0 })

  const onDragStart = (e) => {
    dragRef.current = { x: e.clientX - pos.x, y: e.clientY - pos.y, dragging: true }
  }
  const onDragMove = (e) => {
    if (!dragRef.current.dragging) return
    setPos({ x: e.clientX - dragRef.current.x, y: e.clientY - dragRef.current.y })
  }
  const onDragEnd = () => { dragRef.current.dragging = false }

  const updateRow = (idx, patch) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)))
  }
  const removeRow = (idx) => setRows((prev) => prev.filter((_, i) => i !== idx))

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onMouseMove={onDragMove}
      onMouseUp={onDragEnd}
    >
      <div
        className="canvas-card w-[720px] max-h-[80vh] overflow-hidden flex flex-col"
        style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }}
      >
        <header
          className="flex items-center justify-between px-4 py-3 border-b border-white/10 cursor-move select-none"
          onMouseDown={onDragStart}
        >
          <h2 className="text-sm font-medium">Review extracted {kind}. {rows.length} rows.</h2>
          <button onClick={onClose} className="btn p-1" aria-label="Close"><X size={14} /></button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
          {rows.map((row, idx) => (
            <RowEditor key={row._id} row={row} onChange={(patch) => updateRow(idx, patch)} onRemove={() => removeRow(idx)} />
          ))}
        </div>

        <footer className="flex items-center justify-between px-4 py-3 border-t border-white/10">
          <span className="text-xs text-white/60">Nothing was saved. Click confirm to persist.</span>
          <div className="flex gap-2">
            <button onClick={onClose} className="btn px-3 py-1.5 text-sm">Cancel</button>
            <button
              onClick={() => onConfirm(rows)}
              className="btn px-3 py-1.5 text-sm bg-teal-400/20 text-teal-200"
            >
              <Check size={14} className="inline mr-1" /> Confirm {rows.length}
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}

function RowEditor({ row, onChange, onRemove }) {
  const isLowConfidence = (row.confidence ?? 1) < 0.6
  return (
    <div className={`flex items-center gap-2 p-2 rounded ${isLowConfidence ? 'bg-amber-500/5 border border-amber-500/30' : 'bg-white/[0.02]'}`}>
      {isLowConfidence && <AlertTriangle size={14} className="text-amber-400 shrink-0" />}
      <input
        type="date"
        value={row.date ?? ''}
        onChange={(e) => onChange({ date: e.target.value })}
        className="bg-transparent border-b border-white/10 text-xs w-28"
      />
      <input
        type="text"
        value={row.merchant ?? ''}
        onChange={(e) => onChange({ merchant: e.target.value })}
        className="flex-1 bg-transparent border-b border-white/10 text-xs"
      />
      <input
        type="number"
        step="0.01"
        value={row.amount ?? 0}
        onChange={(e) => onChange({ amount: parseFloat(e.target.value) })}
        className="w-24 bg-transparent border-b border-white/10 text-right money text-sm"
      />
      <select
        value={row.category ?? 'other'}
        onChange={(e) => onChange({ category: e.target.value })}
        className="bg-white/5 text-xs border border-white/10 rounded px-1 py-0.5"
      >
        {['food', 'transport', 'shopping', 'bills', 'income', 'other'].map((c) => (
          <option key={c} value={c}>{c}</option>
        ))}
      </select>
      <button onClick={onRemove} className="btn p-1 text-rose-300" aria-label="Remove">
        <Trash2 size={12} />
      </button>
    </div>
  )
}
