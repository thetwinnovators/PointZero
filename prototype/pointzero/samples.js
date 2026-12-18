// prototype/pointzero/samples.js — the sample web results of the prototype.
//
// The prototype does not search the web. Its "web research" returns these
// invented results, on reserved .example addresses that lead nowhere, and
// every run says so in its warnings. They are about appointment booking and
// no-shows, the subject of both sample requests.

export const SAMPLE_NOTE = 'Prototype: these are sample results written for the demo, not a live web search. Their addresses lead nowhere.'

export const SOURCES = [
  { url: 'https://smallpractice-review.example/reminders-and-missed-appointments', title: 'Do text reminders cut missed appointments in small practices?', snippet: 'Practices that moved from postcards to a text reminder two days ahead reported fewer missed appointments within three months, with the largest drop among first-time clients.', publishedDate: '2026-05-14T00:00:00.000Z', engine: 'brave', pillars: ['Desirability', 'Viability'] },
  { url: 'https://frontdesk-journal.example/phone-booking-workload', title: 'The hidden workload of phone booking at the front desk', snippet: 'Front-desk staff in independent clinics said phone calls about bookings and changes took a large share of their day, and that calls peaked in the first hour after opening.', publishedDate: '2026-02-03T00:00:00.000Z', engine: 'duckduckgo', pillars: ['Desirability'] },
  { url: 'https://booking-benchmarks.example/self-service-adoption-2026', title: 'Self-service booking adoption by small service businesses, 2026', snippet: 'Among small service businesses that added online booking, most clients who booked online also used the self-service link to reschedule rather than calling.', publishedDate: '2026-08-21T00:00:00.000Z', engine: 'brave', pillars: ['Desirability', 'Feasibility'] },
  { url: 'https://practice-tech.example/calendar-integration-guide', title: 'Connecting online booking to the practice calendar: a guide', snippet: 'Most practice calendars expose a booking interface or a calendar feed, so an online booking page can read free slots without replacing the existing system.', publishedDate: '2025-11-30T00:00:00.000Z', engine: 'startpage', pillars: ['Feasibility'] },
  { url: 'https://messaging-costs.example/sms-pricing-small-business', title: 'What text reminders cost a small business', snippet: 'Text reminder services for small businesses are usually priced per message or as a monthly bundle, and the cost per reminder is small next to the value of one recovered appointment.', publishedDate: '2026-03-09T00:00:00.000Z', engine: 'brave', pillars: ['Viability'] },
  { url: 'https://clinic-economics.example/value-of-an-empty-slot', title: 'The value of an empty slot', snippet: 'An unfilled appointment cannot be sold again later, so a practice loses the fee and still pays for the staff and the room for that hour.', publishedDate: '2025-09-17T00:00:00.000Z', engine: 'duckduckgo', pillars: ['Viability'] },
  { url: 'https://saas-landscape.example/scheduling-tools-compared', title: 'Scheduling tools for small practices compared', snippet: 'Several general scheduling tools offer reminders and online booking, but few fit specialist practice workflows such as multi-pet households or procedure-length slots.', publishedDate: '2026-06-02T00:00:00.000Z', engine: 'startpage', pillars: ['Defensibility'] },
  { url: 'https://data-care.example/client-contact-consent', title: 'Contacting clients by text: consent and records', snippet: 'Businesses that send reminders by text need a record of the client\'s consent and an easy way to opt out in every message.', publishedDate: '2026-01-25T00:00:00.000Z', engine: 'brave', pillars: ['Responsibility'] },
  { url: 'https://inclusive-service.example/phone-first-clients', title: 'Keep the phone line: clients who will not book online', snippet: 'Older clients and clients with limited internet access kept booking by phone after online booking launched, so practices that removed the phone option lost some of them.', publishedDate: '2026-04-11T00:00:00.000Z', engine: 'duckduckgo', pillars: ['Responsibility', 'Desirability'] },
]

/** Claims per pillar, each citing sample sources by their place in SOURCES. */
export const CLAIMS = {
  Desirability: [
    { text: 'Front-desk staff say phone booking and changes take a large share of their day.', cite: [1] },
    { text: 'Clients who can book online also reschedule online instead of calling.', cite: [2] },
  ],
  Feasibility: [
    { text: 'An online booking page can read free slots from most existing calendars without replacing them.', cite: [3] },
    { text: 'Self-service rescheduling is already common in small service businesses.', cite: [2] },
  ],
  Viability: [
    { text: 'A text reminder costs little next to the fee of one recovered appointment.', cite: [4, 5] },
    { text: 'Practices that switched to text reminders saw fewer missed appointments within three months.', cite: [0] },
  ],
  Defensibility: [
    { text: 'General scheduling tools rarely fit specialist workflows such as procedure-length slots.', cite: [6] },
  ],
  Responsibility: [
    { text: 'Text reminders need recorded consent and an opt-out in every message.', cite: [7] },
    { text: 'Keeping the phone line matters for clients who will not book online.', cite: [8] },
  ],
}

const domainOf = (url) => { try { return new URL(url).hostname } catch { return '' } }

/** Planned queries per pillar, from the project's title. */
export function sampleQueries(title, pillars) {
  const t = String(title ?? 'appointment no-shows').toLowerCase().slice(0, 60)
  const Q = {
    Desirability: [`${t} front desk workload`, 'clients booking online instead of phone'],
    Feasibility: ['online booking calendar integration small practice', 'self-service rescheduling adoption'],
    Viability: ['cost of text appointment reminders', 'revenue lost per missed appointment'],
    Defensibility: ['scheduling tools for small practices compared'],
    Responsibility: ['consent for text reminders', 'clients who prefer phone booking'],
  }
  return Object.fromEntries(pillars.map((p) => [p, (Q[p] ?? [t]).map((query) => ({ query, category: 'general' }))]))
}

/** Results for one query: the samples that share the most words with it. */
export function sampleSearch(query) {
  const want = new Set(String(query).toLowerCase().match(/[a-z]{4,}/g) ?? [])
  return SOURCES
    .map((s) => ({ s, n: [...want].filter((w) => `${s.title} ${s.snippet}`.toLowerCase().includes(w)).length }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 6)
    .map(({ s }) => ({ title: s.title, url: s.url, domain: domainOf(s.url), snippet: s.snippet, publishedDate: s.publishedDate, engine: s.engine }))
}

/** Draft evidence for a pillar, as the real runner writes it: tagged llm until confirmed. */
export function sampleEvidence(pillar, runId, timeRange, queryOf) {
  const now = new Date().toISOString()
  return (CLAIMS[pillar] ?? []).flatMap((c) => c.cite.map((i) => {
    const s = SOURCES[i]
    return {
      id: `ev_${Math.random().toString(16).slice(2, 12)}`,
      claim: c.text, source: 'llm', confirmedAt: null,
      url: s.url, title: s.title, domain: domainOf(s.url),
      publishedDate: s.publishedDate, dateStatus: 'dated', retrievedAt: now, snippet: s.snippet,
      query: queryOf(pillar), engine: s.engine, timeRange, runId,
    }
  }))
}
