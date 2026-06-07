// src/components/moneyFlow/EmptyChartState.jsx
// A14.3 — shown in place of any chart when the data set is empty.
import Button from '../ui/Button.jsx'
import { LineChart } from 'lucide-react'

export default function EmptyChartState({ title, body, cta }) {
  return (
    <div className="mf-card mf-card--gradient-border p-8 flex flex-col items-center text-center mb-3">
      <LineChart size={28} strokeWidth={1.5} className="mb-3" style={{ color: 'var(--text-tertiary, rgba(255,255,255,0.36))' }} />
      <h3 className="text-[15px] font-semibold mb-1" style={{ color: 'var(--text-bright, rgba(255,255,255,0.94))' }}>{title}</h3>
      <p className="text-[13px] max-w-sm mb-4" style={{ color: 'var(--text-secondary, rgba(255,255,255,0.55))' }}>{body}</p>
      {cta && <Button variant="primary" onClick={cta.onClick}>{cta.label}</Button>}
    </div>
  )
}
