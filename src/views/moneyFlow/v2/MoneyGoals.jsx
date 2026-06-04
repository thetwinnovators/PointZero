// src/views/moneyFlow/v2/MoneyGoals.jsx
//
// Goals list (Redesign Spec §7.1). Goal cards with a full FlowRing, current /
// target, on-track pill. Tap → detail. "Add goal" opens a modal (name, target,
// by-when) modeled on onboarding's goal step, appending to the list. Mock data.

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { useStoreSelector, useStoreActions } from '../../../store/useStore.js'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import MoneyAmount from '../../../components/moneyFlow/v2/MoneyAmount.jsx'
import SectionHeader from '../../../components/moneyFlow/v2/SectionHeader.jsx'
import FlowRing from '../../../components/moneyFlow/v2/FlowRing.jsx'
import BarGraph from '../../../components/moneyFlow/v2/BarGraph.jsx'
import MoneyModal from '../../../components/moneyFlow/v2/MoneyModal.jsx'
import MoneyDial from '../../../components/moneyFlow/v2/MoneyDial.jsx'
import MonthYearPicker from '../../../components/moneyFlow/v2/MonthYearPicker.jsx'
import Autocomplete from '../../../components/moneyFlow/v2/Autocomplete.jsx'
import { GOAL_PRESETS } from '../../../lib/money/presets.js'
import { fmtDollarFull } from '../../../lib/money/format.js'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const RING_COLORS = ['teal', 'magenta', 'lavender', 'purple']

const MOCK_GOALS = [
  { id: 'emergency', name: 'Emergency fund', current: 0, target: 10000, color: 'teal', date: 'Dec 2026', onTrack: true },
  { id: 'vacation', name: 'Vacation', current: 1260, target: 3000, color: 'teal', date: 'Aug 2026', onTrack: true },
  { id: 'down', name: 'Down payment', current: 9000, target: 50000, color: 'magenta', date: 'Mar 2027', onTrack: false },
  { id: 'car', name: 'New car', current: 4200, target: 12000, color: 'lavender', date: '2027', onTrack: true },
]

const COLOR_HEX = { teal: '#2dd4bf', magenta: '#d946ef', purple: '#a855f7', lavender: '#a78bfa' }

const fmtGoalDate = (d) => {
  if (!d) return ''
  // Parse YYYY-MM directly — `new Date('2027-12-01')` is UTC midnight and renders
  // as the prior month in US time zones.
  const m = /^(\d{4})-(\d{2})/.exec(String(d))
  if (m) return `${MONTHS[Number(m[2]) - 1] || ''} ${m[1]}`
  const dt = new Date(d)
  return Number.isNaN(dt.getTime()) ? String(d) : `${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`
}
// Map a stored advisor goal (G.4 shape) to the card/graph shape. `current` (saved
// so far) isn't tracked on the goal yet, so it defaults to 0 until contributions
// are logged — an honest "nothing saved yet" rather than a fabricated number.
const mapStoreGoal = (g, i) => ({
  id: g.id,
  name: g.label ? g.label.replace(/\b\w/g, (c) => c.toUpperCase()) : 'Goal',
  current: Number(g.current ?? g.saved ?? 0),
  target: Number(g.target) || 0,
  color: RING_COLORS[i % RING_COLORS.length],
  date: fmtGoalDate(g.targetDate),
  onTrack: g.feasibility !== 'at_risk' && g.status !== 'paused',
})

export default function MoneyGoals() {
  const navigate = useNavigate()
  const storeGoals = useStoreSelector((s) => s.moneyFlowGoals) || []
  const { addMoneyFlowGoal } = useStoreActions()
  const goals = storeGoals.length ? storeGoals.map(mapStoreGoal) : MOCK_GOALS
  // Until any savings are logged (current all 0) the progress bars would be flat,
  // so show target amounts instead — switches to "saved so far" once you contribute.
  const savedTotal = goals.reduce((a, g) => a + (Number(g.current) || 0), 0)
  const showTarget = savedTotal === 0
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [target, setTarget] = useState(10000)
  const [date, setDate] = useState(() => ({ month: 12, year: new Date().getFullYear() + 1 }))

  const resetDraft = () => {
    setName('')
    setTarget(10000)
    setDate({ month: 12, year: new Date().getFullYear() + 1 })
  }
  const openAdd = () => {
    resetDraft()
    setAdding(true)
  }
  const saveGoal = () => {
    const clean = name.trim()
    if (!clean) return
    const targetDate = `${date.year}-${String(date.month || 12).padStart(2, '0')}-01`
    addMoneyFlowGoal({ label: clean, target: Number(target) || 0, targetDate })
    setAdding(false)
    resetDraft()
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        overline="Goals"
        title="What you're working toward"
        subtitle="Targets the advisor plans against."
        action={
          <button
            type="button"
            onClick={openAdd}
            className="btn-magenta inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium"
          >
            <Plus size={15} /> Add goal
          </button>
        }
      />

      <MoneyCard>
        <div className="flex items-center justify-between gap-3">
          <p className="meta-text">{showTarget ? 'Target by goal' : 'Progress by goal'}</p>
          <span className="meta-text text-[rgba(255,255,255,0.4)]">{showTarget ? 'target amount' : 'saved so far'}</span>
        </div>
        <div className="mt-3">
          <BarGraph
            data={goals.map((g) => ({ label: g.name, value: showTarget ? g.target : g.current, color: COLOR_HEX[g.color] || '#2dd4bf' }))}
            color="teal"
            width={700}
            height={200}
            className="w-full"
          />
        </div>
      </MoneyCard>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {goals.map((g) => {
          const pct = g.target ? Math.round((g.current / g.target) * 100) : 0
          return (
            <MoneyCard
              key={g.id}
              interactive
              onClick={() => navigate(`/money-flow/goals/${g.id}`)}
              className="flex items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <p className="font-medium text-white">{g.name}</p>
                <p className="mt-0.5 text-sm">
                  <MoneyAmount value={g.current} full size="sm" />
                  <span className="money text-[rgba(255,255,255,0.45)]"> / {fmtDollarFull(g.target)}</span>
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <span
                    className={[
                      'rounded-full px-2 py-0.5 text-[11px] font-medium',
                      g.onTrack
                        ? 'bg-[rgba(45,212,191,0.14)] text-[#5eead4]'
                        : 'bg-[rgba(158,42,59,0.18)] text-[#c14a5c]',
                    ].join(' ')}
                  >
                    {g.onTrack ? 'On track' : 'Behind'}
                  </span>
                  <span className="text-xs text-[rgba(255,255,255,0.45)]">{g.date}</span>
                </div>
              </div>
              <FlowRing variant="full" value={pct} size="md" color={g.color} />
            </MoneyCard>
          )
        })}
      </div>

      <MoneyModal open={adding} onClose={() => setAdding(false)} title="Add a goal">
        <div className="space-y-5">
          <div>
            <p className="meta-text mb-1.5">Goal</p>
            <Autocomplete
              value={name}
              onChange={setName}
              presets={GOAL_PRESETS}
              fieldKey="goal"
              placeholder="e.g. Emergency fund, House down payment"
              className="w-full"
            />
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <p className="meta-text mb-2">Target amount</p>
              <MoneyDial value={target} onChange={setTarget} min={0} max={10000} fieldMax={10000000} />
            </div>
            <div>
              <p className="meta-text mb-2">By when</p>
              <MonthYearPicker value={date} onChange={setDate} />
            </div>
          </div>
        </div>
        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setAdding(false)}
            className="rounded-lg border border-[rgba(255,255,255,0.12)] px-4 py-2 text-sm text-[rgba(255,255,255,0.75)] transition-colors hover:text-white"
          >
            Cancel
          </button>
          <button type="button" onClick={saveGoal} disabled={!name.trim()} className="btn-magenta inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium">
            <Plus size={15} /> Add goal
          </button>
        </div>
      </MoneyModal>
    </div>
  )
}
