// src/lib/money/presets.js
//
// Locked autocomplete + option lists for Money Flow v2 onboarding and forms
// (Redesign Spec §2.9). These are the BASE presets. User-typed values are
// appended at runtime as personal suggestions by the Autocomplete primitive
// (persisted separately in the store), so this file stays pure static data.

// ── Autocomplete preset lists ───────────────────────────────────────────────

export const BANK_PRESETS = [
  'Chase', 'Wells Fargo', 'Bank of America', 'Citi', 'Capital One', 'US Bank',
  'PNC', 'Truist', 'TD Bank', 'Ally', 'Discover Bank', 'SoFi',
  'Charles Schwab Bank', 'Goldman Sachs (Marcus)', 'USAA', 'Navy Federal',
  'American Express (Personal Savings)', 'Citizens', 'Fifth Third', 'Regions',
  'Huntington', 'M&T Bank', 'KeyBank', 'BMO Harris', 'HSBC', 'Synchrony',
  'Barclays', 'Local credit union',
]

export const BROKERAGE_PRESETS = [
  'Fidelity', 'Charles Schwab', 'Vanguard', 'Robinhood', 'E*Trade',
  'TD Ameritrade', 'Wealthfront', 'Betterment', 'Coinbase', 'Public',
  'M1 Finance', 'SoFi Invest', 'Webull', 'Tastytrade', 'Interactive Brokers',
  'Merrill Edge', 'J.P. Morgan Self-Directed',
]

export const PROVIDER_401K_PRESETS = [
  'Fidelity', 'Empower', 'Principal', 'Vanguard', 'Voya', 'TIAA',
  'T. Rowe Price', 'Schwab', 'ADP Retirement', 'John Hancock', 'Transamerica',
  'Prudential', 'MassMutual', 'Nationwide', 'Charles Schwab', 'Merrill',
]

export const INCOME_SOURCE_PRESETS = [
  'Day job', 'Freelance', 'Side gig', 'Tips', 'Etsy shop', '1099 contract',
  'Rental income', 'Dividends', 'YouTube', 'Twitch', 'Consulting', 'Bonus',
]

export const BILL_PRESETS = [
  'Rent', 'Mortgage', 'Electric', 'Gas', 'Water', 'Internet', 'Phone',
  'Car insurance', 'Health insurance', 'Trash', 'HOA', 'Cable',
]

export const SUBSCRIPTION_PRESETS = [
  // Video
  'Netflix', 'Disney+', 'Hulu', 'Max', 'YouTube Premium', 'Apple TV+', 'Amazon Prime', 'Paramount+',
  // Audio
  'Spotify', 'Apple Music', 'Audible',
  // Cloud storage
  'iCloud', 'Google One', 'Dropbox',
  // AI assistants
  'ChatGPT', 'Claude Pro', 'Claude Max', 'Midjourney',
  // Design & dev tools
  'Adobe', 'Figma', 'GitHub', 'Higgsfield', 'Supabase', 'Notion', 'Cursor', '1Password',
  // Shopping & delivery
  'Instacart', 'DoorDash',
  // Health & fitness
  'Planet Fitness', 'LA Fitness', 'Strava', 'Headspace', 'Calm',
]

export const DEBT_PRESETS = [
  'Chase card', 'Discover card', 'Capital One card', 'Amex card', 'Auto loan',
  'Student loan', 'Sallie Mae', 'Mortgage', 'Personal loan', 'Medical debt',
]

export const GOAL_PRESETS = [
  'Emergency fund', 'Down payment', 'Vacation', 'New car', 'Wedding',
  'Pay off Chase card', 'Move out', 'Retire by 60', 'Buy investment property',
  'Build 6-month runway',
]

// ── Single-select option sets (PillRow / PresetChips) ───────────────────────

export const INCOME_FREQUENCY_OPTIONS = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'biweekly', label: 'Biweekly' },
  { value: 'twice_month', label: 'Twice/month' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'annual', label: 'Annual' },
  { value: 'irregular', label: 'Irregular' },
]

export const INCOME_TYPE_OPTIONS = [
  { value: 'salary', label: 'Salary' },
  { value: 'hourly', label: 'Hourly' },
  { value: '1099', label: '1099' },
  { value: 'business', label: 'Business' },
  { value: 'passive', label: 'Passive' },
]

export const SUBSCRIPTION_CADENCE_OPTIONS = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'annual', label: 'Annual' },
]

export const DEBT_TYPE_OPTIONS = [
  { value: 'credit_card', label: 'Credit Card' },
  { value: 'auto', label: 'Auto' },
  { value: 'student', label: 'Student' },
  { value: 'personal', label: 'Personal' },
  { value: 'medical', label: 'Medical' },
  { value: 'mortgage', label: 'Mortgage' },
  { value: 'other', label: 'Other' },
]

export const BANK_ACCOUNT_TYPE_OPTIONS = [
  { value: 'checking', label: 'Checking' },
  { value: 'savings', label: 'Savings' },
  { value: 'hysa', label: 'HYSA' },
  { value: 'money_market', label: 'Money Market' },
]

export const INVEST_ACCOUNT_TYPE_OPTIONS = [
  { value: 'brokerage', label: 'Brokerage' },
  { value: 'roth_ira', label: 'Roth IRA' },
  { value: 'trad_ira', label: 'Trad IRA' },
  { value: 'hsa', label: 'HSA' },
  { value: '529', label: '529' },
]

export const PROPERTY_TYPE_OPTIONS = [
  { value: 'primary', label: 'Primary' },
  { value: 'rental', label: 'Rental' },
  { value: 'vacation', label: 'Vacation' },
  { value: 'land', label: 'Land' },
]

export const GOAL_TYPE_OPTIONS = [
  { value: 'emergency_fund', label: 'Emergency Fund' },
  { value: 'debt_payoff', label: 'Debt Payoff' },
  { value: 'down_payment', label: 'Down Payment' },
  { value: 'retirement', label: 'Retirement' },
  { value: 'vacation', label: 'Vacation' },
  { value: 'big_purchase', label: 'Big Purchase' },
  { value: 'custom', label: 'Custom' },
]

// Convenience: map an autocomplete field key → its preset list.
export const PRESETS_BY_FIELD = {
  bank: BANK_PRESETS,
  brokerage: BROKERAGE_PRESETS,
  provider401k: PROVIDER_401K_PRESETS,
  income: INCOME_SOURCE_PRESETS,
  bill: BILL_PRESETS,
  subscription: SUBSCRIPTION_PRESETS,
  debt: DEBT_PRESETS,
  goal: GOAL_PRESETS,
}
