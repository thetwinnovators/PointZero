// src/lib/flowAI/tools/schema.js
//
// Typed descriptors for every Flow.AI tool (§3 hard rule #5). The registry in
// index.js exposes only tools that appear here AND have an implementation, so
// this list is the single source of truth for what Flow.AI may call. Keep
// params minimal — the planner only needs name, purpose, and arg shape.

export const SCHEMAS = {
  // ── Money Flow ────────────────────────────────────────────────────────────
  getSpendByCategory: {
    name: 'getSpendByCategory',
    domain: 'moneyFlow',
    description: 'Spending grouped by category for a month, with totals and percentages.',
    params: { month: { type: 'string', required: false, description: 'YYYY-MM. Defaults to current month.' } },
  },
  getCashFlowForecast: {
    name: 'getCashFlowForecast',
    domain: 'moneyFlow',
    description: 'Projected inflow vs outflow over a window, derived from income and bills.',
    params: { days: { type: 'number', required: false, description: 'Window length. Default 30.' } },
  },
  getGoalProgress: {
    name: 'getGoalProgress',
    domain: 'moneyFlow',
    description: 'Savings-goal progress (saved vs target, percent, due date). Omit goalId for all goals.',
    params: { goalId: { type: 'string', required: false } },
  },
  getNetWorth: {
    name: 'getNetWorth',
    domain: 'moneyFlow',
    description: 'Assets minus liabilities from retirement balances and debts on file.',
    params: {},
  },
  getRecurringBills: {
    name: 'getRecurringBills',
    domain: 'moneyFlow',
    description: 'Recurring bills due within a window, sorted by days-until-due, with total.',
    params: { days: { type: 'number', required: false, description: 'Default 30.' } },
  },
  getTaxEstimate: {
    name: 'getTaxEstimate',
    domain: 'moneyFlow',
    description: 'Estimated federal/state income tax from household profile + income on file.',
    params: {},
  },
  getSafeToSpend: {
    name: 'getSafeToSpend',
    domain: 'moneyFlow',
    description: 'Discretionary money left this month after bills, goal reserves, and cash buffer.',
    params: {},
  },
  getSurplus: {
    name: 'getSurplus',
    domain: 'moneyFlow',
    description: 'Net surplus (inflow minus outflow) over a window.',
    params: { days: { type: 'number', required: false, description: 'Default 30.' } },
  },
  getTransactions: {
    name: 'getTransactions',
    domain: 'moneyFlow',
    description: 'Recent transactions (capped at 50), newest first, optionally filtered by category.',
    params: {
      days: { type: 'number', required: false, description: 'Default 30.' },
      category: { type: 'string', required: false },
    },
  },
  getSubscriptionAudit: {
    name: 'getSubscriptionAudit',
    domain: 'moneyFlow',
    description: 'Audit of recurring charges: price creep, subscriptions with no usage signal, duplicate categories, and potential annual savings if cancelled.',
    params: {},
  },

  // ── Flow Globe ────────────────────────────────────────────────────────────
  getSavedRoutes: { name: 'getSavedRoutes', domain: 'flowGlobe', description: 'Saved Flow Globe routes.', params: {} },
  getPriceAlerts: { name: 'getPriceAlerts', domain: 'flowGlobe', description: 'Active price alerts.', params: {} },
  getPlannedTrips: { name: 'getPlannedTrips', domain: 'flowGlobe', description: 'Planned trips.', params: {} },

  // ── Flow Agent ────────────────────────────────────────────────────────────
  getActiveTasks: { name: 'getActiveTasks', domain: 'flowAgent', description: 'Active agent tasks.', params: {} },
  getRecentNews: {
    name: 'getRecentNews',
    domain: 'flowAgent',
    description: 'Recent news briefs within a window.',
    params: { days: { type: 'number', required: false, description: 'Default 7.' } },
  },
  getNotificationHistory: {
    name: 'getNotificationHistory',
    domain: 'flowAgent',
    description: 'Recently dispatched notifications within a window.',
    params: { days: { type: 'number', required: false, description: 'Default 7.' } },
  },

  // ── Profile ───────────────────────────────────────────────────────────────
  getProfile: {
    name: 'getProfile',
    domain: 'profile',
    description: 'Household profile: filing status, state, dependents, cash buffer, completeness.',
    params: {},
  },
  getHouseholdSize: {
    name: 'getHouseholdSize',
    domain: 'profile',
    description: 'Household size (adults + dependents).',
    params: {},
  },

  // ── Connections ───────────────────────────────────────────────────────────
  getConnectionStatus: {
    name: 'getConnectionStatus',
    domain: 'connections',
    description: 'Live status of one connection (share_with_brother, ollama, telegram, email, plaid).',
    params: { service: { type: 'string', required: true } },
  },
  getAllConnections: {
    name: 'getAllConnections',
    domain: 'connections',
    description: 'Status of every known connection.',
    params: {},
  },

  // ── Plaid ─────────────────────────────────────────────────────────────────
  getLinkedInstitutions: { name: 'getLinkedInstitutions', domain: 'plaid', description: 'Linked bank institutions.', params: {} },
  getAccountBalances: { name: 'getAccountBalances', domain: 'plaid', description: 'Linked account balances.', params: {} },
  getTransactionFreshness: {
    name: 'getTransactionFreshness',
    domain: 'plaid',
    description: 'How recently linked-account transactions synced.',
    params: { account_id: { type: 'string', required: false } },
  },

  // ── Cross-cutting ─────────────────────────────────────────────────────────
  getCurrentView: {
    name: 'getCurrentView',
    domain: 'app',
    description: 'The view/route the user is currently looking at.',
    params: {},
  },
}
