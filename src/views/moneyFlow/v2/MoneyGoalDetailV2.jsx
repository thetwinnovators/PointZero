// src/views/moneyFlow/v2/MoneyGoalDetailV2.jsx
//
// Goal detail (Redesign Spec §7.2). Hero FlowRing (centered — the one exception
// to corner placement), linked account, monthly contribution, projection, and
// edit/delete wired to the store actions kept per audit/spec §11.4.

import { useParams, useNavigate } from 'react-router-dom'
import { ChevronLeft, Trash2 } from 'lucide-react'
import { useStoreSelector, useStoreActions } from '../../../store/useStore.js'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import MoneyAmount from '../../../components/moneyFlow/v2/MoneyAmount.jsx'
import FlowRing from '../../../components/moneyFlow/v2/FlowRing.jsx'
import MoneyDial from '../../../components/moneyFlow/v2/MoneyDial.jsx'
import { fmtDollarFull } from '../../../lib/money/format.js'

const GOALS = {
  emergency: { name: 'Emergency fund', current: 0, target: 10000, color: 'teal', date: 'Dec 2026', account: 'Ally Savings', monthly: 300 },
  vacation: { name: 'Vacation', current: 1260, target: 3000, color: 'teal', date: 'Aug 2026', account: 'Chase Checking', monthly: 200 },
  down: { name: 'Down payment', current: 9000, target: 50000, color: 'magenta', date: 'Mar 2027', account: 'Marcus HYSA', monthly: 900 },
  car: { name: 'New car', current: 4200, target: 12000, color: 'lavender', date: '2027', account: 'Ally Savings', monthly: 250 },
}
const LABEL = 'text-xs font-medium text-[rgba(255,255,255,0.45)] mb-2'
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const fmtGoalDate = (d) => {
  const dt = new Date(d)
  return Number.isNaN(dt.getTime()) ? String(d || '') : `${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`
}

export default function MoneyGoalDetailV2() {
  const { id } = useParams()
  const navigate = useNavigate()
  const storeGoals = useStoreSelector((s) => s.moneyFlowGoals) || []
  const { updateMoneyFlowGoal, deleteMoneyFlowGoal } = useStoreActions()

  // Normalize the stored advisor-goal shape (label/saved/targetDate/monthlyNeeded)
  // to what this view renders; fall back to the sample map, then a blank goal.
  const raw = storeGoals.find((g) => g.id === id)
  const goal = raw
    ? {
        id: raw.id,
        name: raw.label ? raw.label.replace(/\b\w/g, (c) => c.toUpperCase()) : 'Goal',
        current: Number(raw.current ?? raw.saved ?? 0),
        target: Number(raw.target) || 0,
        color: 'magenta',
        date: raw.targetDate ? fmtGoalDate(raw.targetDate) : '',
        account: raw.account || null,
        monthly: Number(raw.monthlyNeeded) || 0,
      }
    : GOALS[id] || { name: 'New goal', current: 0, target: 10000, color: 'magenta' }
  const pct = goal.target ? Math.round((goal.current / goal.target) * 100) : 0

  return (
    <div className="max-w-3xl space-y-6">
      <button
        type="button"
        onClick={() => navigate('/money-flow/goals')}
        className="inline-flex items-center gap-1 text-sm text-[rgba(255,255,255,0.55)] transition-colors hover:text-white"
      >
        <ChevronLeft size={16} /> Goals
      </button>

      <MoneyCard className="flex flex-col items-center py-10 text-center">
        <FlowRing variant="full" value={pct} size="lg" color={goal.color || 'magenta'} />
        <p className="mt-5 text-lg font-semibold text-white">{goal.name}</p>
        <p className="mt-1">
          <MoneyAmount value={goal.current} full size="base" />
          <span className="money text-[rgba(255,255,255,0.45)]"> / {fmtDollarFull(goal.target)}</span>
        </p>
        <p className="meta-text mt-1">
          {pct}%{goal.date ? ` · target ${goal.date}` : ''}
        </p>
      </MoneyCard>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <MoneyCard>
          <p className={LABEL}>Linked account</p>
          <p className="text-sm font-medium text-white">{goal.account || 'None'}</p>
        </MoneyCard>
        <MoneyCard>
          <p className={LABEL}>Monthly contribution</p>
          <MoneyAmount value={goal.monthly || 0} full size="base" suffix="/mo" />
        </MoneyCard>
      </div>

      <MoneyCard>
        <p className={LABEL}>Projection</p>
        <p className="text-sm leading-relaxed text-[rgba(255,255,255,0.82)]">
          At your current pace you&apos;ll reach this around <span className="text-white">{goal.date || 'next year'}</span>. Bump the
          monthly contribution to get there sooner.
        </p>
      </MoneyCard>

      <MoneyCard>
        <p className={LABEL}>Adjust target</p>
        <MoneyDial value={goal.target} onChange={(v) => updateMoneyFlowGoal(goal.id ?? id, { target: v })} min={0} max={100000} />
        <div className="mt-5 flex items-center gap-3 border-t border-[rgba(255,255,255,0.08)] pt-4">
          <button
            type="button"
            onClick={() => {
              deleteMoneyFlowGoal(goal.id ?? id)
              navigate('/money-flow/goals')
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(158,42,59,0.4)] bg-[rgba(158,42,59,0.15)] px-3 py-1.5 text-sm text-[#c14a5c] transition-colors hover:bg-[rgba(158,42,59,0.25)]"
          >
            <Trash2 size={14} /> Delete goal
          </button>
        </div>
      </MoneyCard>
    </div>
  )
}
