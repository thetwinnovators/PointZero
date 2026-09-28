// src/components/operator/AutofixPolicyPanel.jsx
// Three-way policy radio for the auto-fix watcher.
// Persisted to localStorage so the watcher respects it immediately.
import { useState } from 'react'
import { Zap, BellRing, BellOff } from 'lucide-react'
import { saveLocal } from '../../lib/storage/saveLocal.js'

const KEY = 'fm_autofix_policy'
const POLICIES = [
  {
    id:       'off',
    Icon:     BellOff,
    label:    'Off',
    desc:     'Never notify about errors or suggest fixes.',
  },
  {
    id:       'notify',
    Icon:     BellRing,
    label:    'Notify me',
    desc:     'Surface an actionable fix suggestion when an error is detected. (Default)',
  },
  {
    id:       'auto',
    Icon:     Zap,
    label:    'Auto-fix',
    desc:     'Automatically apply high-confidence service-level repairs without prompting.',
  },
]

function readPolicy() {
  try { return localStorage.getItem(KEY) || 'notify' } catch { return 'notify' }
}

export default function AutofixPolicyPanel() {
  const [policy, setPolicy] = useState(readPolicy)

  function handleChange(id) {
    setPolicy(id)
    // An autofix policy decides what the operator may change without asking.
    // A setting that silently did not save leaves it on the previous answer.
    saveLocal(KEY, id, { matters: true, what: 'The autofix policy' })
  }

  return (
    <div className="glass-panel p-4">
      <h3 className="text-[13px] font-semibold mb-1">Auto-fix policy</h3>
      <p className="text-[12px] text-white/40 mb-3">
        Controls how FlowAgent responds when it detects a runtime error.
      </p>
      <div className="flex flex-col gap-2">
        {POLICIES.map(({ id, Icon, label, desc }) => (
          <label
            key={id}
            className={`flex items-start gap-3 p-3 rounded-lg cursor-pointer transition-colors ${
              policy === id
                ? 'bg-white/[0.06] border border-white/10'
                : 'hover:bg-white/[0.03] border border-transparent'
            }`}
          >
            <input
              type="radio"
              name="fm_autofix_policy"
              value={id}
              checked={policy === id}
              onChange={() => handleChange(id)}
              className="sr-only"
            />
            <Icon size={15} className={`mt-0.5 flex-shrink-0 ${policy === id ? 'text-[color:var(--color-accent-soft)]' : 'text-white/35'}`} />
            <div>
              <div className="text-[13px] font-medium">{label}</div>
              <div className="text-[11px] text-white/40 mt-0.5">{desc}</div>
            </div>
          </label>
        ))}
      </div>
    </div>
  )
}
