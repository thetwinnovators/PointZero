// src/lib/moneyFlow/seedData.js
// Central demo data for all Money Flow pages.
// Import SEED_DATA wherever seed mode is needed.
// All values are static — no randomness, no re-render shimmer.

const T = Date.now()
const daysAgo = (n) => new Date(T - 864e5 * n).toISOString().slice(0, 10)

// ── Core financials ───────────────────────────────────────────────────────────

export const SEED_DATA = {
  // Dashboard / hero chart
  monthlyNetIncome:  5833,
  totalFixedBills:   2850,
  monthlyDebtCost:   88,
  totalGoalsMonthly: 450,
  netWorth:          36650,
  needsPct:          2850 / 5833,
  wantsPct:          380  / 5833,
  savingsPct:        450  / 5833,
  wantsSpent:        380,
  spentThisWeek:     289,

  // ── Wallet accounts ──────────────────────────────────────────────────────
  walletAccounts: [
    { id: 'seed-c1', label: 'Wells Fargo',    kind: 'cash',   balance:  12450, accent: '#2dd4bf' },
    { id: 'seed-i1', label: 'Fidelity 401k',  kind: 'invest', balance:  28400, accent: '#a78bfa' },
    { id: 'seed-d1', label: 'Chase Sapphire', kind: 'debt',   balance:  -4200, accent: '#f87171' },
  ],

  // ── Recent activity / transaction feed ───────────────────────────────────
  activityEntries: [
    { id: 'sa1', date: daysAgo(1), amount: -87,   createdAt: T - 864e5 * 1, label: 'Publix'    },
    { id: 'sa2', date: daysAgo(2), amount: -48,   createdAt: T - 864e5 * 2, label: 'Shell'     },
    { id: 'sa3', date: daysAgo(3), amount:  2917, createdAt: T - 864e5 * 3, label: 'Paycheck'  },
    { id: 'sa4', date: daysAgo(4), amount: -18,   createdAt: T - 864e5 * 4, label: 'Netflix'   },
    { id: 'sa5', date: daysAgo(5), amount: -14,   createdAt: T - 864e5 * 5, label: 'Starbucks' },
  ],

  // ── Master Plan top 3 advisor items ──────────────────────────────────────
  top3: [
    { id: 'sp1', label: 'Pay down Chase Sapphire',      dollars: 4200,  status: 'pending', missedAt: null, category: 'debt'       },
    { id: 'sp2', label: 'Hit 20% savings rate',         dollars: 0,     status: 'pending', missedAt: null, category: 'savings'    },
    { id: 'sp3', label: 'Build 3-month emergency fund', dollars: 17500, status: 'pending', missedAt: null, category: 'savings'    },
  ],

  // ── Full transactions list (Transactions page) ────────────────────────────
  transactions: [
    { id: 'txn-01', date: daysAgo(0),  merchant: 'Amazon',          category: 'Shopping',   amount: -63,   source: 'scheduled' },
    { id: 'txn-02', date: daysAgo(1),  merchant: 'Publix',           category: 'Groceries',  amount: -87,   source: 'bank'      },
    { id: 'txn-03', date: daysAgo(2),  merchant: 'Shell',            category: 'Transport',  amount: -48,   source: 'bank'      },
    { id: 'txn-04', date: daysAgo(3),  merchant: 'Paycheck',         category: 'Income',     amount:  2917, source: 'scheduled' },
    { id: 'txn-05', date: daysAgo(4),  merchant: 'Netflix',          category: 'Bills',      amount: -18,   source: 'scheduled' },
    { id: 'txn-06', date: daysAgo(5),  merchant: 'Starbucks',        category: 'Dining',     amount: -14,   source: 'bank'      },
    { id: 'txn-07', date: daysAgo(6),  merchant: 'Spotify',          category: 'Bills',      amount: -10,   source: 'scheduled' },
    { id: 'txn-08', date: daysAgo(7),  merchant: 'Whole Foods',      category: 'Groceries',  amount: -112,  source: 'bank'      },
    { id: 'txn-09', date: daysAgo(8),  merchant: 'Monthly Rent',     category: 'Housing',    amount: -1800, source: 'scheduled' },
    { id: 'txn-10', date: daysAgo(9),  merchant: 'Gym Membership',   category: 'Health',     amount: -45,   source: 'scheduled' },
    { id: 'txn-11', date: daysAgo(10), merchant: 'Chipotle',         category: 'Dining',     amount: -16,   source: 'bank'      },
    { id: 'txn-12', date: daysAgo(11), merchant: 'Target',           category: 'Shopping',   amount: -74,   source: 'bank'      },
    { id: 'txn-13', date: daysAgo(14), merchant: 'Paycheck',         category: 'Income',     amount:  2916, source: 'scheduled' },
    { id: 'txn-14', date: daysAgo(15), merchant: 'Electric bill',    category: 'Bills',      amount: -94,   source: 'scheduled' },
    { id: 'txn-15', date: daysAgo(16), merchant: 'Internet',         category: 'Bills',      amount: -60,   source: 'scheduled' },
  ],

  // ── Goals (Goals page) ────────────────────────────────────────────────────
  goals: [
    { id: 'g1', name: 'Emergency fund',       targetAmount: 17500, savedAmount: 4200,  monthlyNeeded: 280, targetDate: '2027-06-01', color: '#5eead4' },
    { id: 'g2', name: 'New car down payment', targetAmount: 8000,  savedAmount: 1500,  monthlyNeeded: 170, targetDate: '2027-01-01', color: '#a78bfa' },
    { id: 'g3', name: 'Holiday trip',         targetAmount: 3000,  savedAmount: 900,   monthlyNeeded: 0,   targetDate: '2026-12-15', color: '#f0abfc' },
  ],

  // ── Budget (Budget page) ──────────────────────────────────────────────────
  budget: {
    income:    5833,
    allocated: 5350,
    categories: [
      { id: 'bc1', name: 'Housing',    budget: 1850, spent: 1800, color: '#5eead4' },
      { id: 'bc2', name: 'Food',       budget:  600, spent:  487, color: '#a78bfa' },
      { id: 'bc3', name: 'Transport',  budget:  300, spent:  248, color: '#f87171' },
      { id: 'bc4', name: 'Bills',      budget:  400, spent:  382, color: '#fbbf24' },
      { id: 'bc5', name: 'Dining',     budget:  200, spent:  143, color: '#f0abfc' },
      { id: 'bc6', name: 'Shopping',   budget:  250, spent:  137, color: '#60a5fa' },
      { id: 'bc7', name: 'Health',     budget:  150, spent:  145, color: '#4ade80' },
      { id: 'bc8', name: 'Savings',    budget:  600, spent:  450, color: '#2dd4bf' },
    ],
  },

  // ── Expenses (Expenses page) ──────────────────────────────────────────────
  expenses: {
    thisMonth: 3210,
    lastMonth: 3480,
    byCategory: [
      { category: 'Housing',   amount: 1800 },
      { category: 'Food',      amount:  487 },
      { category: 'Bills',     amount:  382 },
      { category: 'Transport', amount:  248 },
      { category: 'Dining',    amount:  143 },
      { category: 'Shopping',  amount:  137 },
      { category: 'Health',    amount:   13 },
    ],
  },

  // ── Calendar / scheduled payments ────────────────────────────────────────
  scheduledPayments: [
    { id: 'sch1', name: 'Monthly Rent',   amount: 1800, dueDay:  1, color: '#f87171', category: 'Housing'   },
    { id: 'sch2', name: 'Car Insurance',  amount:  145, dueDay:  3, color: '#fbbf24', category: 'Transport' },
    { id: 'sch3', name: 'Netflix',        amount:   18, dueDay:  6, color: '#a78bfa', category: 'Bills'     },
    { id: 'sch4', name: 'Electric Bill',  amount:   94, dueDay: 10, color: '#5eead4', category: 'Bills'     },
    { id: 'sch5', name: 'Internet',       amount:   60, dueDay: 12, color: '#5eead4', category: 'Bills'     },
    { id: 'sch6', name: 'Spotify',        amount:   10, dueDay: 14, color: '#a78bfa', category: 'Bills'     },
    { id: 'sch7', name: 'Gym',            amount:   45, dueDay: 15, color: '#4ade80', category: 'Health'    },
    { id: 'sch8', name: 'Phone Bill',     amount:   65, dueDay: 20, color: '#5eead4', category: 'Bills'     },
    { id: 'sch9', name: 'Paycheck',       amount: 2917, dueDay:  1, color: '#4ade80', category: 'Income'    },
    { id: 'sch0', name: 'Paycheck',       amount: 2916, dueDay: 15, color: '#4ade80', category: 'Income'    },
  ],

  // ── 401k / Invest / Property  (tab pages) ────────────────────────────────
  retirement: {
    accountType: '401k',
    balance:       28400,
    contribPct:       6,
    employerMatch:    3,
    projectedAt65: 510000,
    yieldPct:        7.2,
  },
  invest: {
    totalValue: 28400,
    positions: [
      { ticker: 'VTI',  name: 'Vanguard Total Market', value: 14200, gain:  8.4 },
      { ticker: 'VXUS', name: 'Vanguard Intl',          value:  7100, gain:  4.1 },
      { ticker: 'BND',  name: 'Vanguard Bonds',         value:  7100, gain:  2.8 },
    ],
  },
}
