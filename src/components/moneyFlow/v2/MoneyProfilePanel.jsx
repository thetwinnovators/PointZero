// src/components/moneyFlow/v2/MoneyProfilePanel.jsx
//
// Household profile editor (Closing-the-Gap §2). Lives in Money Flow settings.
// Everything here is read by Flow.AI (via the §3 getProfile tool) so its tax,
// safe-to-spend, and goal math reflect household reality instead of guessing.
//
// Required for full awareness: filing status + state. A live 2026 tax estimate
// previews how the inputs move the numbers.

import { useState } from 'react'
import { Plus, X, Info } from 'lucide-react'
import MoneyCard from './MoneyCard.jsx'
import PillRow from './PillRow.jsx'
import Autocomplete from './Autocomplete.jsx'
import MoneyDial from './MoneyDial.jsx'
import {
  useProfile,
  setProfile,
  addDependent,
  updateDependent,
  removeDependent,
  getHouseholdSize,
} from '../../../lib/money/profileStore.js'
import { estimateTax } from '../../../lib/tax/estimate.js'
import { fmtDollar, fmtPercent } from '../../../lib/money/format.js'

const FILING_OPTIONS = [
  { value: 'single', label: 'Single' },
  { value: 'mfj', label: 'Married (joint)' },
  { value: 'mfs', label: 'Married (separate)' },
  { value: 'hoh', label: 'Head of household' },
]

const HOUSEHOLD_OPTIONS = [
  { value: 'single', label: 'Just me' },
  { value: 'shared', label: 'Shared household' },
]

const RELATIONSHIP_OPTIONS = [
  { value: 'child', label: 'Child' },
  { value: 'other', label: 'Other dependent' },
]

const US_STATES = [
  'FL', 'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'GA', 'HI', 'ID',
  'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO',
  'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA',
  'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
]

const LABEL = 'text-xs font-medium text-[rgba(255,255,255,0.55)] mb-2'
const FIELD_INPUT =
  'glass-input w-full text-sm placeholder:text-[rgba(255,255,255,0.35)] outline-none focus:border-[rgba(217,70,239,0.45)] transition-colors'

function StatLine({ label, value, dim = false }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1">
      <span className="text-sm text-[rgba(255,255,255,0.6)]">{label}</span>
      <span className={`money text-sm tabular-nums ${dim ? 'text-[rgba(255,255,255,0.5)]' : 'text-white'}`}>{value}</span>
    </div>
  )
}

export default function MoneyProfilePanel() {
  const profile = useProfile()
  const [previewIncome, setPreviewIncome] = useState(0)
  const [showWhy, setShowWhy] = useState(false)

  const isMarried = profile.filing_status === 'mfj' || profile.filing_status === 'mfs'
  const est = estimateTax({ profile, annualIncome: previewIncome })

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        {/* ── Filing + location ─────────────────────────────────── */}
        <MoneyCard className="space-y-5">
          <div>
            <p className={LABEL}>Filing status</p>
            <PillRow
              options={FILING_OPTIONS}
              value={profile.filing_status}
              onChange={(v) => setProfile({ filing_status: v })}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className={LABEL}>State</p>
              <Autocomplete
                value={profile.state}
                onChange={(v) => setProfile({ state: String(v || '').toUpperCase().slice(0, 2) })}
                presets={US_STATES}
                fieldKey="profile_state"
                placeholder="FL"
                maxVisible={6}
              />
            </div>
            <div>
              <p className={LABEL}>Household</p>
              <PillRow
                options={HOUSEHOLD_OPTIONS}
                value={profile.household_type}
                onChange={(v) => setProfile({ household_type: v })}
              />
            </div>
          </div>

          {isMarried ? (
            <div>
              <p className={LABEL}>Spouse annual income</p>
              <MoneyDial
                value={profile.spouse_income_annual || 0}
                onChange={(v) => setProfile({ spouse_income_annual: v })}
                min={0}
                max={500000}
              />
            </div>
          ) : null}

          <div>
            <p className={LABEL}>Minimum cash buffer</p>
            <p className="meta-text mb-2">The cushion Flow.AI keeps untouched when it tells you what is safe to spend.</p>
            <MoneyDial
              value={profile.minimum_buffer ?? 300}
              onChange={(v) => setProfile({ minimum_buffer: v })}
              min={0}
              max={10000}
            />
          </div>
        </MoneyCard>

        {/* ── Dependents ────────────────────────────────────────── */}
        <MoneyCard className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-white">Dependents</p>
              <p className="meta-text">Household size: {getHouseholdSize()}</p>
            </div>
            <button
              type="button"
              onClick={() => addDependent()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(45,212,191,0.4)] bg-[rgba(45,212,191,0.12)] px-3 py-1.5 text-sm font-medium text-[#5eead4] transition-colors hover:bg-[rgba(45,212,191,0.2)]"
            >
              <Plus size={16} aria-hidden="true" /> Add
            </button>
          </div>

          {profile.dependents.length === 0 ? (
            <p className="meta-text rounded-lg border border-dashed border-[rgba(255,255,255,0.1)] px-4 py-6 text-center">
              No dependents added. Each child under 17 is worth a $2,000 credit; other dependents $500.
            </p>
          ) : (
            <div className="space-y-3">
              {profile.dependents.map((d) => (
                <div key={d.id} className="rounded-lg border border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)] p-3 space-y-3">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={d.name}
                      onChange={(e) => updateDependent(d.id, { name: e.target.value })}
                      placeholder="Name"
                      className={FIELD_INPUT}
                    />
                    <button
                      type="button"
                      onClick={() => removeDependent(d.id)}
                      aria-label="Remove dependent"
                      className="shrink-0 rounded-md p-1.5 text-[rgba(255,255,255,0.4)] transition-colors hover:bg-[rgba(193,74,92,0.15)] hover:text-[#c14a5c]"
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div>
                      <p className="meta-text mb-1">Date of birth</p>
                      <input
                        type="date"
                        value={d.dob || ''}
                        onChange={(e) => updateDependent(d.id, { dob: e.target.value })}
                        className="glass-input text-sm outline-none focus:border-[rgba(217,70,239,0.45)] [color-scheme:dark]"
                      />
                    </div>
                    <div>
                      <p className="meta-text mb-1">Relationship</p>
                      <PillRow
                        options={RELATIONSHIP_OPTIONS}
                        value={d.relationship || 'child'}
                        onChange={(v) => updateDependent(d.id, { relationship: v })}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </MoneyCard>
      </div>

      {/* ── Live tax estimate ───────────────────────────────────── */}
      <MoneyCard className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-white">Estimated 2026 income tax</p>
            <p className="meta-text">A planning estimate, not tax advice. Update annual income to preview.</p>
          </div>
          <div>
            <p className={LABEL}>Your annual income</p>
            <MoneyDial value={previewIncome} onChange={setPreviewIncome} min={0} max={500000} />
          </div>
        </div>

        {est.ok ? (
          <div className="grid gap-x-8 gap-y-1 sm:grid-cols-2">
            <div>
              <StatLine label="Gross household income" value={fmtDollar(est.gross_household_income)} />
              <StatLine label={`Standard deduction (${est.filing_status.toUpperCase()})`} value={`-${fmtDollar(est.standard_deduction)}`} dim />
              <StatLine label="Taxable income" value={fmtDollar(est.taxable_income)} />
              {est.child_tax_credit > 0 ? (
                <StatLine label={`Child tax credit (${est.children})`} value={`-${fmtDollar(est.child_tax_credit)}`} dim />
              ) : null}
              {est.other_dependent_credit > 0 ? (
                <StatLine label={`Other dependent credit (${est.other_dependents})`} value={`-${fmtDollar(est.other_dependent_credit)}`} dim />
              ) : null}
            </div>
            <div className="flex flex-col justify-end">
              <StatLine label="Estimated federal tax" value={fmtDollar(est.federal_estimate)} />
              <StatLine
                label={`State tax (${est.state})`}
                value={est.state_modeled ? fmtDollar(est.state_estimate) : 'not modeled'}
                dim={!est.state_modeled}
              />
              <div className="mt-1 flex items-baseline justify-between gap-4 border-t border-[rgba(255,255,255,0.08)] pt-2">
                <span className="text-sm font-medium text-white">Total estimate</span>
                <span className="money text-lg font-semibold tabular-nums text-[#5eead4]">{fmtDollar(est.total_estimate)}</span>
              </div>
              <p className="meta-text mt-1 text-right">Effective federal rate {fmtPercent(est.effective_federal_rate * 100, 1)}</p>
            </div>
          </div>
        ) : (
          <p className="meta-text rounded-lg border border-dashed border-[rgba(255,255,255,0.12)] px-4 py-4">
            Add your {est.missing.map((m) => (m === 'filing_status' ? 'filing status' : 'state')).join(' and ')} above to see a tax estimate.
          </p>
        )}
      </MoneyCard>

      {/* ── Why we ask ──────────────────────────────────────────── */}
      <div>
        <button
          type="button"
          onClick={() => setShowWhy((s) => !s)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[rgba(255,255,255,0.45)] transition-colors hover:text-[#5eead4]"
        >
          <Info size={16} aria-hidden="true" /> Why Flow.AI asks for this
        </button>
        {showWhy ? (
          <p className="meta-text mt-2 max-w-2xl leading-relaxed">
            Your filing status and state set the tax math; dependents add credits; the cash buffer is the floor
            Flow.AI protects when it calculates what is safe to spend. Without these, every tax and safe-to-spend
            number would be a guess. This stays on your device.
          </p>
        ) : null}
      </div>
    </div>
  )
}
