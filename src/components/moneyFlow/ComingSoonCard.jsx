// src/components/moneyFlow/ComingSoonCard.jsx
import { Sparkles } from 'lucide-react'

export default function ComingSoonCard({ title, body, bullets = [] }) {
  return (
    <div className="mf-card mf-card--gradient-border p-6 max-w-2xl">
      <div className="flex items-center gap-2 mb-3 text-[color:var(--text-secondary)]">
        <Sparkles size={16} strokeWidth={1.75} />
        <span className="text-[11px] uppercase tracking-widest">Coming soon</span>
      </div>
      <h2 className="text-[18px] font-semibold text-[color:var(--text-bright)] mb-2">{title}</h2>
      <p className="text-[13px] text-[color:var(--text-primary)] leading-relaxed mb-4">{body}</p>
      {bullets.length > 0 && (
        <ul className="space-y-1.5">
          {bullets.map(b => (
            <li key={b} className="flex items-start gap-2 text-[13px] text-[color:var(--text-secondary)]">
              <span className="mt-1.5 w-1 h-1 rounded-full flex-shrink-0" style={{ background: '#c4b5d8' }} />
              {b}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
