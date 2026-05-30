// src/components/moneyFlow/ImportCard.jsx
import { useRef } from 'react'
import { FileText, Receipt } from 'lucide-react'

export default function ImportCard({ onImport }) {
  const statementRef = useRef(null)
  const receiptRef = useRef(null)

  return (
    <div
      className="rounded-2xl p-4 mb-3 flex items-center gap-3"
      style={{
        background: 'rgba(255,255,255,0.02)',
        border: '1px dashed rgba(255,255,255,0.18)',
      }}
    >
      <div className="flex-1">
        <p className="text-sm font-medium">Import a statement or receipt</p>
        <p className="text-xs text-white/50">Local extraction. Nothing leaves your device.</p>
      </div>
      <input
        ref={statementRef}
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onImport(f, 'statement') }}
      />
      <input
        ref={receiptRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onImport(f, 'receipt') }}
      />
      <button
        onClick={() => statementRef.current?.click()}
        className="btn px-3 py-1.5 text-xs flex items-center gap-1.5"
      >
        <FileText size={12} /> Statement
      </button>
      <button
        onClick={() => receiptRef.current?.click()}
        className="btn px-3 py-1.5 text-xs flex items-center gap-1.5"
      >
        <Receipt size={12} /> Receipt
      </button>
    </div>
  )
}
