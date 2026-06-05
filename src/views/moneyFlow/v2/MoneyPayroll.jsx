// src/views/moneyFlow/v2/MoneyPayroll.jsx
//
// Payroll (business portal only). Everyone the business pays each month, staff
// (W-2) and vendors/contractors (1099), with an employer-tax estimate and a
// 1099 reminder. Mock data; mirrors the Expenses section's card + striped-row
// language. Surfaced as a tab only when the active dashboard is a business.

import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import MoneyAmount from '../../../components/moneyFlow/v2/MoneyAmount.jsx'
import SectionHeader from '../../../components/moneyFlow/v2/SectionHeader.jsx'
import PillRow from '../../../components/moneyFlow/v2/PillRow.jsx'
import RoundGraph from '../../../components/moneyFlow/v2/RoundGraph.jsx'
import CoachNote from '../../../components/moneyFlow/v2/CoachNote.jsx'
import { fmtDollarFull } from '../../../lib/money/format.js'

const INIT_PEOPLE = [
  { name: 'Alex Rivera', type: 'employee', pay: 5200 },
  { name: 'Sam Chen', type: 'employee', pay: 4800 },
  { name: 'Bright Design Co', type: 'contractor', pay: 1500 },
  { name: 'Lambda Cloud', type: 'contractor', pay: 600 },
]

function TypeBadge({ type }) {
  const isEmp = type === 'employee'
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] ${
        isEmp ? 'bg-[rgba(45,212,191,0.14)] text-[#5eead4]' : 'bg-[rgba(167,139,250,0.16)] text-[#c4b5fd]'
      }`}
    >
      {isEmp ? 'Employee' : 'Contractor'}
    </span>
  )
}

function AddRow({ onAdd, onCancel }) {
  const [name, setName] = useState('')
  const [type, setType] = useState('employee')
  const [pay, setPay] = useState('')
  const valid = name.trim() && Number(String(pay).replace(/[^0-9.]/g, '')) > 0
  const submit = () => {
    if (!valid) return
    onAdd({ name: name.trim(), type, pay: Number(String(pay).replace(/[^0-9.]/g, '')) })
  }
  return (
    <div className="flex flex-wrap items-center gap-2 bg-[rgba(255,255,255,0.02)] px-5 py-3">
      <input autoFocus placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} className="glass-input min-w-[140px] flex-1 text-sm" />
      <button
        type="button"
        onClick={() => setType((t) => (t === 'employee' ? 'contractor' : 'employee'))}
        className={`shrink-0 rounded-full px-2.5 py-1 text-xs ${type === 'employee' ? 'bg-[rgba(45,212,191,0.14)] text-[#5eead4]' : 'bg-[rgba(167,139,250,0.16)] text-[#c4b5fd]'}`}
      >
        {type === 'employee' ? 'Employee' : 'Contractor'}
      </button>
      <input placeholder="$0/mo" value={pay} onChange={(e) => setPay(e.target.value)} inputMode="decimal" className="glass-input money w-24 text-sm" />
      <button
        type="button"
        onClick={submit}
        disabled={!valid}
        className="rounded-md bg-[#a855f7] px-3 py-1.5 text-sm font-medium text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
      >
        Add
      </button>
      <button type="button" onClick={onCancel} aria-label="Cancel" className="text-[rgba(255,255,255,0.4)] hover:text-white">
        <X size={16} />
      </button>
    </div>
  )
}

export default function MoneyPayroll() {
  const [people, setPeople] = useState(INIT_PEOPLE)
  const [adding, setAdding] = useState(false)
  const [filter, setFilter] = useState('all')

  const employees = people.filter((p) => p.type === 'employee')
  const contractors = people.filter((p) => p.type === 'contractor')
  const wages = employees.reduce((a, p) => a + p.pay, 0)
  const contractorSpend = contractors.reduce((a, p) => a + p.pay, 0)
  const monthlyTotal = wages + contractorSpend
  const employerTax = Math.round(wages * 0.0765) // FICA employer-share estimate
  const mix = people.map((p) => ({ label: p.name, value: p.pay }))
  const shown = filter === 'all' ? people : people.filter((p) => p.type === filter)

  const FILTERS = [
    { value: 'all', label: `All (${people.length})` },
    { value: 'employee', label: `Employees (${employees.length})` },
    { value: 'contractor', label: `Contractors (${contractors.length})` },
  ]

  return (
    <div className="space-y-6">
      <SectionHeader overline="Payroll" title="Staff & vendors" subtitle="Everyone you pay each month, employees and contractors." />

      <div className="grid gap-6 lg:grid-cols-3">
        <MoneyCard tone="negative" className="flex flex-col justify-center">
          <p className="meta-text">Monthly payroll</p>
          <div className="mt-1">
            <MoneyAmount value={monthlyTotal} full size="lg" />
          </div>
          <p className="meta-text mt-2">{employees.length} employees · {contractors.length} contractors</p>
          <CoachNote tone="caution" className="mt-3">
            Plan for about {fmtDollarFull(employerTax)}/mo in employer payroll tax on top of wages, and collect W-9s so 1099s are ready at year end.
          </CoachNote>
        </MoneyCard>
        <MoneyCard className="flex flex-col lg:col-span-2">
          <p className="meta-text mb-3">Where payroll goes</p>
          <div className="grid flex-1 place-items-center">
            <RoundGraph segments={mix} hue="magenta" size={150} striped />
          </div>
        </MoneyCard>
      </div>

      <PillRow options={FILTERS} value={filter} onChange={setFilter} />

      <MoneyCard padding="p-0">
        <div className="flex items-center justify-between px-5 pt-4">
          <p className="text-sm font-semibold text-white">People & vendors</p>
          <button
            type="button"
            onClick={() => setAdding((a) => !a)}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#c084fc] transition-colors hover:text-white"
          >
            <Plus size={13} /> Add
          </button>
        </div>
        <div className="mt-2">
          {adding ? (
            <AddRow
              onAdd={(p) => {
                setPeople((l) => [...l, p])
                setAdding(false)
              }}
              onCancel={() => setAdding(false)}
            />
          ) : null}
          {shown.map((p, i) => (
            <div
              key={`${p.name}-${i}`}
              className={`flex items-center justify-between gap-3 px-5 py-3 ${i % 2 === 1 ? 'bg-[rgba(255,255,255,0.04)]' : ''}`}
            >
              <div className="min-w-0">
                <p className="truncate text-sm text-white">{p.name}</p>
                <p className="meta-text">{p.type === 'employee' ? 'W-2 · monthly' : '1099 · monthly'}</p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <TypeBadge type={p.type} />
                <span className="money text-sm text-white">{fmtDollarFull(p.pay)}</span>
              </div>
            </div>
          ))}
          {shown.length === 0 ? (
            <p className="px-5 py-4 text-sm text-[rgba(255,255,255,0.5)]">No one here yet. Add staff or vendors above.</p>
          ) : null}
        </div>
      </MoneyCard>

      <CoachNote>
        <span className="font-semibold text-[#5eead4]">Employees</span> are on payroll (W-2) with taxes withheld;{' '}
        <span className="font-semibold text-[#c4b5fd]">contractors</span> are paid gross (1099), so set aside their tax share yourself.
      </CoachNote>
    </div>
  )
}
