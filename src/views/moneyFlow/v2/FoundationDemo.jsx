// src/views/moneyFlow/v2/FoundationDemo.jsx
//
// Kitchen-sink gallery for the Money Flow v2 primitive library at /money-flow.
// Temporary verification surface — not part of the final IA.

import { useState } from 'react'
import FlowRing from '../../../components/moneyFlow/v2/FlowRing.jsx'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import MoneyAmount from '../../../components/moneyFlow/v2/MoneyAmount.jsx'
import SectionHeader from '../../../components/moneyFlow/v2/SectionHeader.jsx'
import GradientLineGraph from '../../../components/moneyFlow/v2/GradientLineGraph.jsx'
import RoundGraph from '../../../components/moneyFlow/v2/RoundGraph.jsx'
import BarGraph from '../../../components/moneyFlow/v2/BarGraph.jsx'
import DeltaChip from '../../../components/moneyFlow/v2/DeltaChip.jsx'
import MoneyDial from '../../../components/moneyFlow/v2/MoneyDial.jsx'
import Autocomplete from '../../../components/moneyFlow/v2/Autocomplete.jsx'
import PillRow from '../../../components/moneyFlow/v2/PillRow.jsx'
import PresetChips from '../../../components/moneyFlow/v2/PresetChips.jsx'
import DayPalette from '../../../components/moneyFlow/v2/DayPalette.jsx'
import MonthYearPicker from '../../../components/moneyFlow/v2/MonthYearPicker.jsx'
import AddAnotherButton from '../../../components/moneyFlow/v2/AddAnotherButton.jsx'
import RailObservation from '../../../components/moneyFlow/v2/RailObservation.jsx'
import RailMessage from '../../../components/moneyFlow/v2/RailMessage.jsx'
import {
  BANK_PRESETS,
  BILL_PRESETS,
  SUBSCRIPTION_PRESETS,
  INCOME_FREQUENCY_OPTIONS,
  DEBT_TYPE_OPTIONS,
} from '../../../lib/money/presets.js'
import { PALETTE_GROUPS } from '../../../lib/money/palette.js'

const SPARK = [98000, 101000, 99500, 108000, 112000, 110500, 121000, 118000, 119500, 122000, 123500, 124830]
const SPARK_X = ['Jun', 'Aug', 'Oct', 'Dec', 'Feb', 'Apr', 'now']
const BARS = [
  { label: 'Dec', value: 1800 },
  { label: 'Jan', value: 2600 },
  { label: 'Feb', value: 2300 },
  { label: 'Mar', value: 3000 },
  { label: 'Apr', value: 2800 },
  { label: 'May', value: 3400 },
]
const ALLOC = [
  { label: 'Bank', value: 47000 },
  { label: 'Investments', value: 38000 },
  { label: '401k', value: 24000 },
  { label: 'Property', value: 15000 },
]
const ALLOC_MANY = [
  { label: 'Housing', value: 1820 },
  { label: 'Food', value: 640 },
  { label: 'Transit', value: 320 },
  { label: 'Fun', value: 180 },
  { label: 'Health', value: 90 },
  { label: 'Misc', value: 60 },
]
const BILL_OPTS = BILL_PRESETS.map((b) => ({ value: b, label: b }))
const SUB_OPTS = SUBSCRIPTION_PRESETS.slice(0, 12).map((s) => ({ value: s, label: s }))
const LABEL = 'text-xs font-medium text-[rgba(255,255,255,0.45)] mb-2'

export default function FoundationDemo() {
  const [amount, setAmount] = useState(2600)
  const [apr, setApr] = useState(22)
  const [freq, setFreq] = useState('biweekly')
  const [debtType, setDebtType] = useState('credit_card')
  const [bank, setBank] = useState('')
  const [dueDay, setDueDay] = useState(15)
  const [monthYear, setMonthYear] = useState({})
  const [bills, setBills] = useState(['Rent', 'Electric', 'Internet'])
  const [subs, setSubs] = useState(['Netflix', 'Spotify'])

  return (
    <div className="px-8 py-10 text-white" style={{ fontFamily: 'var(--font-sans)' }}>
      <div className="mx-auto max-w-6xl space-y-10">
        <SectionHeader
          title="Money Flow v2 — Foundation"
          subtitle="Primitive gallery. FlowRing, graphs, and frictionless inputs on the Flow Agent glass language."
        />

        {/* Brand palette */}
        <div>
          <SectionHeader title="Brand palette" subtitle="Purple on primary actions only. Teal reserved for data accents." />
          <MoneyCard className="mt-4 space-y-5">
            {PALETTE_GROUPS.map((group) => (
              <div key={group.label}>
                <p className="meta-text mb-2 uppercase tracking-wide">{group.label}</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {group.swatches.map((s) => (
                    <div
                      key={s.name}
                      className="rounded-xl border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-3"
                    >
                      <div
                        className="h-16 rounded-lg border border-[rgba(255,255,255,0.06)]"
                        style={{ background: s.value }}
                      />
                      <p className="mt-2 text-sm text-white">{s.name}</p>
                      <p className="meta-text">{s.note}</p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </MoneyCard>
        </div>

        {/* FlowRing — full ring (goals / hero) */}
        <div>
          <p className={LABEL}>FlowRing — full ring (goals / hero)</p>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            <MoneyCard className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="meta-text">Emergency fund</p>
                <div className="mt-1"><MoneyAmount value={0} full size="base" /></div>
                <p className="mt-1 text-xs text-[rgba(255,255,255,0.45)]">of $10,000</p>
              </div>
              <FlowRing variant="full" value={0} size="md" color="teal" />
            </MoneyCard>
            <MoneyCard className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="meta-text">Vacation</p>
                <div className="mt-1"><MoneyAmount value={1260} full size="base" /></div>
                <p className="mt-1 text-xs text-[rgba(255,255,255,0.45)]">of $3,000 · 42%</p>
              </div>
              <FlowRing variant="full" value={42} size="md" color="teal" />
            </MoneyCard>
            <MoneyCard className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="meta-text">New laptop</p>
                <div className="mt-1"><MoneyAmount value={1800} full size="base" /></div>
                <p className="mt-1 text-xs text-[rgba(255,255,255,0.45)]">complete</p>
              </div>
              <FlowRing variant="full" value={100} size="md" color="magenta" />
            </MoneyCard>
          </div>
        </div>

        {/* FlowRing — corner accent (compact stat tiles) + DeltaChip */}
        <div>
          <p className={LABEL}>FlowRing — corner accent (compact stat tiles) + DeltaChip</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <MoneyCard padding="px-4 py-3.5">
              <p className="meta-text">Groceries</p>
              <div className="mt-1"><MoneyAmount value={402} full size="sm" /></div>
              <p className="mt-0.5 text-xs text-[rgba(255,255,255,0.45)]">of $600</p>
              <FlowRing value={67} size="sm" color="teal" />
            </MoneyCard>
            <MoneyCard padding="px-4 py-3.5">
              <p className="meta-text">Dining cap</p>
              <div className="mt-1"><MoneyAmount value={273} full size="sm" /></div>
              <p className="mt-0.5 text-xs text-[rgba(255,255,255,0.45)]">of $300</p>
              <FlowRing value={91} size="sm" color="rose" />
            </MoneyCard>
            <MoneyCard padding="px-4 py-3.5">
              <p className="meta-text">Down payment</p>
              <div className="mt-1"><MoneyAmount value={9000} full size="sm" /></div>
              <p className="mt-0.5 text-xs text-[rgba(255,255,255,0.45)]">of $50,000</p>
              <FlowRing value={18} size="sm" color="magenta" />
            </MoneyCard>
            <MoneyCard padding="px-4 py-3.5">
              <p className="meta-text">Vacation</p>
              <div className="mt-1"><MoneyAmount value={1260} full size="sm" /></div>
              <p className="mt-0.5 text-xs text-[rgba(255,255,255,0.45)]">of $3,000</p>
              <FlowRing value={42} size="sm" color="magenta" />
            </MoneyCard>
          </div>
          <div className="mt-5 flex flex-wrap gap-6">
            <DeltaChip value={-7} format="percent" goodDirection="down" label="vs last month" />
            <DeltaChip value={280} format="dollar" goodDirection="up" label="saved vs last week" />
            <DeltaChip value={2140} format="dollar" goodDirection="up" label="net worth this month" />
          </div>
        </div>

        {/* MoneyCard tones + MoneyAmount sizes */}
        <div>
          <p className={LABEL}>MoneyCard tones + MoneyAmount</p>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            <MoneyCard tone="positive">
              <p className="text-sm text-white">Cash on hand</p>
              <p className="meta-text">Checking + savings</p>
              <div className="mt-2"><MoneyAmount value={4720} full size="lg" /></div>
            </MoneyCard>
            <MoneyCard tone="positive">
              <p className="text-sm text-white">Net this month</p>
              <p className="meta-text">Income minus expenses</p>
              <div className="mt-2"><MoneyAmount value={1180} full size="lg" /></div>
            </MoneyCard>
            <MoneyCard tone="negative">
              <p className="text-sm text-white">Card balance</p>
              <p className="meta-text">Owed</p>
              <div className="mt-2"><MoneyAmount value={-1240} full signed size="lg" /></div>
            </MoneyCard>
          </div>
          <div className="mt-5 flex flex-wrap items-baseline gap-6">
            <MoneyAmount value={42} size="sm" />
            <MoneyAmount value={420} size="base" />
            <MoneyAmount value={4200} full size="lg" suffix="/mo" />
            <MoneyAmount value={42000} full size="xl" />
            <MoneyAmount value={0} size="base" tone="muted" />
          </div>
        </div>

        {/* Graphs */}
        <div className="space-y-6">
          <p className={LABEL}>Graphs — gradient line · donut · vertical bars</p>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <MoneyCard>
              <p className="text-sm text-white">Net worth</p>
              <p className="meta-text mb-3">Last 12 months</p>
              <GradientLineGraph data={SPARK} color="teal" width={340} height={150} axis showEndpoints xLabels={SPARK_X} />
            </MoneyCard>
            <MoneyCard>
              <p className="text-sm text-white">Saved per month</p>
              <p className="meta-text mb-3">Last 6 months</p>
              <BarGraph data={BARS} color="teal" width={340} height={150} />
            </MoneyCard>
          </div>
          <MoneyCard>
            <p className="text-sm text-white mb-4">Allocation — teal ramp · magenta ramp (folds 5th+ into Other)</p>
            <div className="grid grid-cols-1 gap-10 md:grid-cols-2">
              <RoundGraph segments={ALLOC} hue="teal" size={150} />
              <RoundGraph segments={ALLOC_MANY} hue="magenta" size={150} />
            </div>
          </MoneyCard>
        </div>

        {/* Inputs */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <MoneyCard className="lg:col-span-2">
            <SectionHeader title="Frictionless inputs" subtitle="No bare text, no native selects, no calendars." />
            <div className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-2">
              <div>
                <p className={LABEL}>MoneyDial — amount</p>
                <MoneyDial value={amount} onChange={setAmount} min={0} max={15000} />
              </div>
              <div>
                <p className={LABEL}>MoneyDial — APR</p>
                <MoneyDial value={apr} onChange={setApr} min={0} max={30} step={0.25} prefix="" suffix="%" />
              </div>
              <div>
                <p className={LABEL}>Autocomplete — bank</p>
                <Autocomplete value={bank} onChange={setBank} presets={BANK_PRESETS} fieldKey="bank" placeholder="Start typing…" />
              </div>
              <div>
                <p className={LABEL}>Month / year</p>
                <MonthYearPicker value={monthYear} onChange={setMonthYear} />
              </div>
              <div className="sm:col-span-2">
                <p className={LABEL}>PillRow — frequency</p>
                <PillRow options={INCOME_FREQUENCY_OPTIONS} value={freq} onChange={setFreq} />
              </div>
              <div className="sm:col-span-2">
                <p className={LABEL}>PresetChips — debt type (single-select)</p>
                <PresetChips options={DEBT_TYPE_OPTIONS} value={debtType} onChange={setDebtType} />
              </div>
              <div className="sm:col-span-2">
                <p className={LABEL}>PresetChips — which bills do you have? (multi-add)</p>
                <PresetChips multi options={BILL_OPTS} value={bills} onChange={setBills} />
              </div>
              <div className="sm:col-span-2">
                <p className={LABEL}>Any subscriptions? (multi-add)</p>
                <PresetChips multi options={SUB_OPTS} value={subs} onChange={setSubs} />
                <p className="meta-text mt-2">bills: {bills.length} · subs: {subs.length}</p>
              </div>
              <div>
                <p className={LABEL}>DayPalette — due day</p>
                <DayPalette value={dueDay} onChange={setDueDay} />
              </div>
              <div className="flex items-end">
                <AddAnotherButton label="Add another income source" onClick={() => {}} />
              </div>
            </div>
          </MoneyCard>

          {/* Rail */}
          <MoneyCard padding="p-5">
            <p className="text-sm font-semibold text-white mb-3">Flow AI</p>
            <div className="space-y-2.5">
              <RailMessage>Morning. You&apos;re on pace this week. Want the highlight?</RailMessage>
              <RailMessage role="user">go on</RailMessage>
              <div className="space-y-2 pt-1">
                <RailObservation summary="Dining $340 — $120 over target" detail="You're $120 over your dining cap with 4 days left. Tapping the brakes through Sunday keeps you on plan." onDismiss={() => {}} />
                <RailObservation summary="Streaming subs hit $61/mo" detail="Netflix, Max, Spotify, and Disney+ total $61/mo. Two haven't been opened in 30+ days." onDismiss={() => {}} />
                <RailObservation summary="Next big bill: car insurance May 12" onDismiss={() => {}} />
              </div>
            </div>
          </MoneyCard>
        </div>
      </div>
    </div>
  )
}
