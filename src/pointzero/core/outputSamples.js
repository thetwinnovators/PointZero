// src/pointzero/core/outputSamples.js — "See an example" for every output in
// the catalog (One Start, Curated Path update CP-9; phase P3). One made-up
// sample project, so people know what they are choosing before anything
// runs. The screen always marks it as a sample, never as their project.
// Pure data; rendered by views/path/OutputSample.jsx.
//
// Shapes: text (lines), list (items: title, text, tag), steps (numbered
// items), table (columns, rows), grid (cells: title, items). Tags carry the
// same labels the real outputs carry (Hypothesis, Known, Unknown…), so the
// example shows the integrity labels too (CP-12).

export const SAMPLE_PROJECT = {
  name: 'Northgate Gyms',
  text: 'A made-up chain of five independent gyms that loses many new members in their first 90 days.',
}

export const SAMPLES = {
  framing: { kind: 'list', items: [
    { title: 'Who', text: 'New members of small independent gyms, in their first three months.' },
    { title: 'What', text: 'They stop coming, then cancel; the gym only notices when the payment lapses.' },
    { title: 'When', text: 'Weeks 3 to 8 after joining, after the induction session.' },
    { title: 'Likely root cause', text: 'Nobody sees the drop in visits early enough to act.', tag: 'AI' },
  ] },
  tracker: { kind: 'table', columns: ['Fact', 'State', 'Source'], rows: [
    ['Five sites, about 4,000 members', 'Known (from client)', 'Kick-off call'],
    ['Cancellations peak in month 2', 'Assumed', 'Owner\'s impression'],
    ['Which booking system they use', 'Unknown', 'Ask IT'],
    ['What a lost member costs', 'Unknown', 'Ask finance'],
  ] },
  businessModel: { kind: 'grid', cells: [
    { title: 'Revenue', items: ['Monthly memberships', 'Personal training'] },
    { title: 'Key costs', items: ['Rent', 'Staff', 'Equipment'] },
    { title: 'Customers', items: ['Local adults, 25 to 45'] },
    { title: 'Channels', items: ['Walk-ins', 'Referral offers'] },
  ], note: 'Every card is a hypothesis until the client confirms it.' },
  operations: { kind: 'steps', items: [
    { title: 'Join online or at the desk', text: 'Front desk, booking system.' },
    { title: 'Induction session', text: 'A trainer, once. Likely bottleneck: booked two weeks out.', tag: 'Hypothesis' },
    { title: 'Visits recorded at the door', text: 'Key fob; nobody reads the data.', tag: 'Hypothesis' },
  ] },
  stakeholders: { kind: 'table', columns: ['Who', 'Wants', 'Heard from'], rows: [
    ['Owner', 'Fewer cancellations', 'Yes'],
    ['Site managers', 'Less admin', 'No'],
    ['Trainers', 'More personal-training clients', 'No'],
  ] },
  intents: { kind: 'list', items: [
    { title: 'Member', text: 'Get into a routine without feeling lost.', tag: 'Hypothesis' },
    { title: 'Business', text: 'Keep new members past month three.', tag: 'Hypothesis' },
    { title: 'Gap', text: 'Nothing helps a member build the routine the business needs.', tag: 'Conflict' },
  ] },
  personas: { kind: 'list', items: [
    { title: 'Sam, 31, first gym membership', text: 'Wants to feel fitter; unsure what to do on the floor; goes less once work gets busy.', tag: 'Hypothesis' },
    { title: 'Priya, 44, returning after a break', text: 'Knows the basics; needs a reason to keep the habit.', tag: 'Hypothesis' },
  ] },
  empathyMap: { kind: 'grid', cells: [
    { title: 'Says', items: ['"I\'ll go next week."'] },
    { title: 'Thinks', items: ['Everyone knows what they are doing but me.'] },
    { title: 'Feels', items: ['Self-conscious', 'Guilty about missed weeks'] },
    { title: 'Does', items: ['Uses the same two machines', 'Skips busy hours'] },
  ], note: 'For Sam, a hypothesis persona.' },
  jobs: { kind: 'list', items: [
    { title: 'When I finish work tired,', text: 'I want a short plan I can follow without thinking, so I keep going.', tag: 'Hypothesis' },
    { title: 'When I miss a week,', text: 'I want an easy way back, so I do not give up.', tag: 'Hypothesis' },
  ] },
  journey: { kind: 'table', columns: ['Stage', 'Doing', 'Feeling'], rows: [
    ['Joins', 'Signs up online', 'Motivated'],
    ['Week 2', 'Waits for an induction slot', 'Unsure'],
    ['Week 5', 'Misses a few visits', 'Guilty'],
    ['Week 9', 'Cancels', 'Relieved'],
  ], note: 'Each cell is labelled as a hypothesis in the real output.' },
  painMap: { kind: 'list', items: [
    { title: 'No plan after induction', text: 'Affects new members.', tag: 'High severity' },
    { title: 'Induction booked two weeks out', text: 'Affects new members.', tag: 'Medium severity' },
    { title: 'Nobody notices drop-off', text: 'Affects site managers.', tag: 'High severity' },
  ] },
  usability: { kind: 'list', items: [
    { title: 'Visibility of system status', text: 'The app does not show the next booked class on its home screen.', tag: 'Hypothesis' },
    { title: 'Error prevention', text: 'Cancelling a class has no confirmation.', tag: 'Hypothesis' },
  ], note: 'Read from screenshots you add.' },
  valueProp: { kind: 'grid', cells: [
    { title: 'Jobs', items: ['Build a routine'] },
    { title: 'Pains', items: ['Feeling lost', 'Busy weeks'] },
    { title: 'Gains', items: ['Visible progress'] },
    { title: 'How the offer helps', items: ['A weekly plan and a check-in after a missed week'] },
  ] },
  concepts: { kind: 'list', items: [
    { title: 'First 90 days coach', text: 'A trainer checks in after any missed week. Addresses: no plan, drop-off.' },
    { title: 'Visit alerts for managers', text: 'A weekly list of members who stopped coming. Addresses: nobody notices.' },
  ] },
  competitive: { kind: 'table', columns: ['Who', 'How', 'Gap'], rows: [
    ['Big chains', 'App with workout plans', 'No human check-in'],
    ['Fitness apps', 'Plans and streaks', 'Not tied to a gym'],
  ] },
  feasibility: { kind: 'table', columns: ['Criterion', 'Score', 'Why'], rows: [
    ['Data access', '6 / 10', 'Door data exists; export unclear'],
    ['Staff time', '5 / 10', 'Ten minutes per manager per week'],
    ['Cost', '8 / 10', 'Uses existing systems'],
  ] },
  scorecard: { kind: 'text', lines: [
    'Score 62 / 100: Validate.',
    'Desirability 7, Feasibility 6, Viability 6, Defensibility 4, Responsibility 8.',
    'The verdict is computed by PointZero from the scores, never by the model.',
  ] },
  evidence: { kind: 'list', items: [
    { title: 'Industry survey, 2025', text: 'Half of new members leave within six months. Backs Desirability.', tag: 'You confirmed' },
    { title: 'Owner interview', text: 'Cancellations peak in month two.', tag: 'Your finding' },
  ] },
  register: { kind: 'table', columns: ['Hypothesis', 'Risk', 'How to check'], rows: [
    ['Members leave because they have no plan', 'High', 'Ask five who cancelled'],
    ['Managers would act on a weekly list', 'Medium', 'Two-week trial at one site'],
  ], note: 'Readiness to validate is computed by PointZero.' },
  interviewGuide: { kind: 'steps', items: [
    { title: 'Tell me about your first week here.', text: '' },
    { title: 'When did you last miss a visit? What happened?', text: '' },
    { title: 'What would have made you come back sooner?', text: '' },
  ] },
  researchPlan: { kind: 'table', columns: ['To learn', 'Method', 'From'], rows: [
    ['Why members stop coming', 'Interviews', 'Five who cancelled'],
    ['Whether managers read a list', 'Trial', 'One site, two weeks'],
  ] },
  dataRequest: { kind: 'list', items: [
    { title: 'Door entry export, last 12 months', text: 'To see when visits drop before a cancellation.' },
    { title: 'Cancellation reasons, if recorded', text: 'To compare stated and real reasons.' },
  ] },
  prd: { kind: 'list', items: [
    { title: 'Users', text: 'Site managers; new members.' },
    { title: 'Must', text: 'A weekly list of members with no visit in 10 days.' },
    { title: 'Not now', text: 'Automatic messages to members.' },
  ] },
  launchKit: { kind: 'list', items: [
    { title: 'One-pager', text: '"Keep new members past month three."' },
    { title: 'Landing page', text: 'A sign-up for a free 30-day pilot.' },
    { title: 'Experiment', text: 'Ten owners sign up in two weeks, or park the idea.' },
  ] },
  summary: { kind: 'text', lines: [
    'A weekly drop-off list could keep new members past month three.',
    'Settle first: whether door data can be exported.',
    'Next 30 days: a two-week trial at one site.',
  ] },
}

export const sampleOf = (key) => SAMPLES[key] ?? null
