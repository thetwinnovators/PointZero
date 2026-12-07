// src/pointzero/core/researchMethods.js — the research methods PointZero
// plans with (Client Discovery update §3.4, CD-10; D4 answer 2026-12-02):
// what each needs (sample guidance, recruitment notes, effort, duration) and
// the method each hypothesis type is checked with by default. A fixed table,
// so the plan is computed by code and reads the same every time. No imports.

export const METHODS = {
  'stakeholder-interviews': {
    label: 'Stakeholder interviews',
    sample: '5 to 8 people across the groups in the stakeholder map',
    recruitment: 'Ask the client sponsor to introduce them, and include someone you have not heard from yet.',
    effortDays: 4, weeks: 2,
  },
  'contextual-inquiry': {
    label: 'Contextual inquiry (watching the work)',
    sample: '3 to 5 sessions, at different sites or shifts',
    recruitment: 'Agree access and consent with the site managers first.',
    effortDays: 5, weeks: 2,
  },
  'user-interviews': {
    label: 'User interviews',
    sample: '5 to 8 people for each persona or segment',
    recruitment: "Recruit through the client's own channels, and screen for people who went through the journey recently.",
    effortDays: 5, weeks: 3,
  },
  survey: {
    label: 'Survey',
    sample: 'At least 100 answers to compare groups; 30 give a rough read',
    recruitment: "Send it through the client's existing customer contacts, and keep it under 10 questions.",
    effortDays: 4, weeks: 3,
  },
  analytics: {
    label: 'Analytics and data review',
    sample: 'The last 3 to 12 months of the relevant data',
    recruitment: 'Send the data request early: getting access often takes longest.',
    effortDays: 3, weeks: 2,
  },
  'usability-testing': {
    label: 'Usability testing',
    sample: '5 people a round, 2 or 3 rounds',
    recruitment: 'Recruit current users, and test the riskiest steps first.',
    effortDays: 4, weeks: 2,
  },
  'desk-research': {
    label: 'Desk research',
    sample: 'Recent public sources, within 12 months where possible',
    recruitment: 'Note the date of every source.',
    effortDays: 2, weeks: 1,
  },
}

/** The order methods run in: talk to the client first, test with users last. */
export const METHOD_ORDER = ['desk-research', 'stakeholder-interviews', 'analytics', 'contextual-inquiry', 'user-interviews', 'survey', 'usability-testing']

export const METHOD_OPTIONS = METHOD_ORDER.map((k) => ({ value: k, label: METHODS[k].label }))

/**
 * Who a research question is for (user, 2026-12-06: "Who are these questions
 * for?"), and the method that reaches them. It places a question in the plan
 * before the type of the hypothesis it checks does.
 */
export const AUDIENCES = {
  you: { label: 'You, from public sources', method: 'desk-research' },
  team: { label: "The client's team", method: 'stakeholder-interviews' },
  data: { label: "The client's data", method: 'analytics' },
  customers: { label: "The client's customers", method: 'user-interviews' },
}
export const AUDIENCE_OPTIONS = Object.entries(AUDIENCES).map(([value, a]) => ({ value, label: a.label }))

/**
 * Who a question is for, guessed from its words when nobody said: the client's
 * people, records or plans go to the team or the data; industry figures to you.
 * Null when the words do not say.
 */
export function guessAudience(text) {
  const t = String(text ?? '').toLowerCase()
  if (/\b(crm|records?|logs?|data|dataset|metrics|tickets?|analytics)\b/.test(t) && /\b(client|their|company|internal|captured|recorded)\b/.test(t)) return 'data'
  if (/\b(industry|market|average|benchmarks?|competitors?|rivals?|public|national|regional|regulators?|reports?)\b/.test(t)) return 'you'
  if (/\b(customers?|patients?|users?|buyers?|shoppers?|members?|guests?|tenants?|residents?|visitors?|consumers?)\b/.test(t)) return 'customers'
  if (/\b(client|ceo|cto|cfo|coo|sponsor|stakeholders?|leadership|executives?|management|staff|employees?|team|lead|managers?|technicians?|agents?)\b/.test(t)) return 'team'
  return null
}

/** The default method for each hypothesis type (core/hypotheses.js TYPES). */
export const TYPE_METHOD = {
  business: 'stakeholder-interviews',
  operations: 'contextual-inquiry',
  stakeholder: 'stakeholder-interviews',
  user: 'user-interviews',
  ux: 'usability-testing',
  market: 'desk-research',
}

/** Effort is a guide: the method's base days, plus half a day for each question beyond three. */
export const effortFor = (method, questions) => METHODS[method].effortDays + Math.max(0, questions - 3) * 0.5
