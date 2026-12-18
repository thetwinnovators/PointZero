// prototype/pointzero/scenarios.js — the prototype's sample requests.
//
// Three fictional requests, one each from telecom towers, insurance and life
// sciences (user, 2026-12-18). Each comes with the client's files, which .0
// uploads after creating the project and reads before the analysis, and with
// validation files (pilot results, signed commitments, approved budgets),
// which .0 uploads after the analysis and adds as evidence for you to check
// (src/pointzero/core/copilot/scenarios.js). `answers` fill in .0's questions
// before the plan: by question id, and by group (what, who, when, where,
// why-how) for the discovery-bank questions. `approval` is the manager who
// signs the decision on the Decide page, and why (managerApproval.js).
//
// Every company, person and figure here is invented. Each file says so.

const FICTION = 'FICTIONAL SAMPLE for the PointZero prototype. The company, the people and every figure are invented.'
const file = (name, body) => ({ name, text: `${FICTION}\n\n${body.trim()}\n` })

export const SCENARIOS = [
  {
    key: 'towers',
    industry: 'Telecom towers',
    title: 'Tower fault repeat visits',
    statement: 'Field crews at Northmast Towers drive out twice to one in three tower faults, because the fault is not diagnosed before the truck leaves, so each repeat visit costs about 640 dollars and keeps a site down for an extra day while tenants claim service credits.',
    // What you type in the prototype (user, 2026-12-18: you type, .0 improves it): the same
    // facts, written roughly. .0's improved version is the model's own, recorded (data/recording.json).
    draft: 'our field crews at Northmast Towers keep driving out twice to the same tower fault, about one in three of them, because nobody diagnoses the fault before the truck leaves. every repeat visit is around 640 dollars and the site stays down an extra day while the tenants claim service credits',
    answers: {
      what: 'About 31 percent of the 11,800 fault tickets last year needed a second visit, mostly power and rectifier faults that the first crew could not fix without a part.',
      who: 'The tenant carriers feel it too: their engineers escalate outages, and their account managers claim service-level credits from Northmast.',
      when: 'It peaks in winter storms and in the first week after a firmware push, when alarms flood the network operations centre.',
      where: 'It shows up at dispatch, where the network operations centre sends a crew from the alarm text alone, without remote readings from the site controller.',
      'why-how': 'Finance flagged it when service credits rose 38 percent year on year, and a dispatch audit traced most of them to repeat visits.',
      targetUser: 'Network operations centre dispatchers',
      goal: 'Decide whether remote fault diagnosis is worth building',
      geography: 'North America',
      webResearch: 'No',
    },
    approval: { by: 'ldr_priya', reason: 'The Midwest pilot cut repeat visits from 33% to 12%, a carrier has signed for all its sites and the budget is approved. Go ahead with remote fault diagnosis for every region in 2027.' },
    files: [
      file('northmast-fault-tickets-2026.md', `
# Northmast Towers: fault ticket summary, January to October 2026

Sites: 4,200 macro towers in 9 regions. Tenants: 3 national carriers.

| Fault type | Tickets | Needed a second visit | Main reason for the second visit |
|---|---|---|---|
| Power and rectifier | 4,310 | 46% | wrong spare part on the truck |
| Battery string | 2,150 | 38% | battery health not known before dispatch |
| Microwave link | 1,920 | 19% | alignment needs a second crew |
| Cooling | 1,640 | 22% | compressor fault not identified |
| Access and security | 1,780 | 9% | key or permit missing |

All faults: 11,800 tickets, 31% needed a second visit (3,658 repeat visits).
Average cost of a truck roll: 640 dollars (crew, vehicle, travel). Repeat visits cost about 2.34 million dollars.
Average extra downtime per repeat visit: 21 hours.
Service-level credits paid to tenants: 1.9 million dollars, up 38% on 2025.

Site controllers on 3,100 of the 4,200 sites already report rectifier, battery and cooling readings every 5 minutes, but dispatch does not see them: they go to an engineering archive.
`),
      file('dispatch-interviews-northmast.md', `
# Interviews with dispatchers and field technicians, September 2026

Six dispatchers and eight field technicians, 30 to 45 minutes each.

- "I send a crew from one line of alarm text. I am guessing which spares to load." (dispatcher, 11 years)
- "Half my second trips are a rectifier module I could have carried the first time." (field technician, Midwest region)
- Dispatchers check an engineering archive by hand for about 1 in 10 tickets, when they have time; it takes 12 minutes per site.
- Every dispatcher said a likely cause and a parts list on the ticket would change how they dispatch.
- Technicians want the readings on their tablet before they leave the depot, not after they arrive.
- The head of operations, Dana Ruiz, owns the repeat-visit target: under 15% by the end of 2027.
- The carriers' contracts allow Northmast to share site readings with its own contractors.
`),
      file('northmast-delivery-readiness.md', `
# Northmast Towers: what is already in place to build it, November 2026

Prepared by the head of operations for the steering group.

- Site controllers on 3,100 sites expose a documented REST interface; the engineering archive already stores five years of readings (about 2.1 billion rows).
- The dispatch system has an integration slot for ticket enrichment; the vendor confirmed it in writing and quoted 6 weeks.
- Northmast's own data team (4 engineers) built the archive and owns the controller fleet; no new vendor is needed.
- A rules-based first version (rectifier, battery and cooling thresholds) needs no machine learning.
`),
      file('northmast-competitive-position.md', `
# Northmast Towers: position against competitors, November 2026

Prepared by the head of operations for the steering group.

- Northmast holds the only five-year fault history for its 4,200 sites; competitors cannot see these controllers.
- The two other tower companies in the same regions dispatch from alarm text only (carrier account managers confirmed this in quarterly reviews).
- Tenant contracts run 7 to 10 years, so a better service level is kept for the length of the contract.
`),
      file('northmast-risks-and-safeguards.md', `
# Northmast Towers: risks and safeguards, November 2026

Prepared by the head of operations for the steering group.

- Readings are equipment data only: no personal data about tenants' customers.
- Tenant contracts already allow sharing readings with Northmast's contractors.
- Fewer repeat visits means fewer night drives and tower climbs: the safety team counted 9 lost-time incidents on repeat visits last year.
- Every diagnosis is a suggestion to the dispatcher, who decides; nothing is sent to a crew automatically.
`),
    ],
    evidence: [
      {
        kind: 'trial', date: '2026-11-20',
        file: file('pilot-results-remote-diagnosis.md', `
# Pilot: remote fault diagnosis in the Midwest region, August to October 2026

420 sites. The dispatcher saw the site controller readings, a likely cause and a parts list before sending a crew.
- Repeat visits fell from 33% to 12% of fault tickets (control region: 32% to 31%).
- 151 repeat visits avoided, about 96,600 dollars of truck rolls.
- Average extra downtime per fault fell from 21 hours to 7 hours.
- Dispatchers used the diagnosis on 94% of tickets; 11 of 12 asked to keep it.
- Readings were shared only with Northmast staff and its contractors, as the tenant contracts allow; no privacy or security incident was raised.
`),
        claims: [
          { pillar: 'Desirability', claim: 'In a three-month pilot on 420 sites, dispatchers used the diagnosis on 94% of tickets and 11 of 12 asked to keep it.' },
          { pillar: 'Feasibility', claim: 'The pilot read existing site controller data and cut repeat visits from 33% to 12%.' },
          { pillar: 'Viability', claim: 'The pilot avoided 151 repeat visits, about 96,600 dollars of truck rolls in three months.' },
          { pillar: 'Responsibility', claim: 'Readings were shared only as the tenant contracts allow, with no privacy or security incident in the pilot.' },
        ],
      },
      {
        kind: 'commitment', date: '2026-12-02',
        file: file('signed-commitment-carrier.md', `
# Signed letter of commitment, 2 December 2026

From: the network director of one of Northmast's three tenant carriers.
- Commits to a two-year service agreement that includes remote fault diagnosis on all 1,640 sites the carrier rents.
- Agrees to fault data being shared with Northmast's contractors for diagnosis.
- Will accept a 6% fee increase per site in exchange for a 40% cut in service-level breaches.
- No other tower company in the carrier's regions offers diagnosis before dispatch.
`),
        claims: [
          { pillar: 'Desirability', claim: 'A tenant carrier signed a commitment to remote diagnosis on all 1,640 sites it rents.' },
          { pillar: 'Viability', claim: 'The carrier accepts a 6% fee increase per site for fewer service-level breaches.' },
          { pillar: 'Defensibility', claim: 'No other tower company in the carrier\'s regions offers diagnosis before dispatch.' },
        ],
      },
      {
        kind: 'budget', date: '2026-12-09',
        file: file('approved-budget-2027.md', `
# Capital budget approval, 9 December 2026

Approved by the Northmast executive committee: 1.2 million dollars for 2027.
- Fit the remaining 1,100 sites with site controllers (720,000 dollars).
- Connect controller readings to dispatch for all regions (310,000 dollars).
- Security review and a data-sharing register for contractors (170,000 dollars).
Expected payback: 14 months, from avoided truck rolls and service credits.
`),
        claims: [
          { pillar: 'Feasibility', claim: 'The executive committee approved 1.2 million dollars to fit the remaining sites and connect readings to dispatch.' },
          { pillar: 'Viability', claim: 'The approved budget expects payback in 14 months from avoided truck rolls and credits.' },
          { pillar: 'Responsibility', claim: 'The approved budget funds a security review and a data-sharing register for contractors.' },
        ],
      },
      {
        kind: 'commitment', date: '2026-11-28',
        file: file('data-agreement-controller-vendor.md', `
# Signed data agreement with the site controller maker, 28 November 2026

- Gives Northmast exclusive use, among tower companies in North America, of the maker's fault signatures for three years.
- The maker supports reading 5-minute data from all installed controllers.
- Data stays in Northmast's own cloud account and is deleted after 24 months.
`),
        claims: [
          { pillar: 'Defensibility', claim: 'Northmast signed three years\' exclusive use of the controller maker\'s fault signatures in North America.' },
          { pillar: 'Feasibility', claim: 'The controller maker committed to support reading 5-minute data from every installed controller.' },
          { pillar: 'Responsibility', claim: 'The signed agreement keeps the data in Northmast\'s own account and deletes it after 24 months.' },
        ],
      },
    ],
  },
  {
    key: 'claims',
    industry: 'Insurance',
    title: 'Small-business claims intake',
    statement: 'Small-business property claims at Brackwater Mutual take 19 days to reach an adjuster decision, because photos, invoices and police reports arrive piecemeal by email after the first call, so claims handlers spend a third of their day chasing documents and policyholders cancel at renewal.',
    // What you type in the prototype (user, 2026-12-18: you type, .0 improves it): the same
    // facts, written roughly. .0's improved version is the model's own, recorded (data/recording.json).
    draft: 'small business property claims at Brackwater Mutual are slow, 19 days to get an adjuster decision. photos, invoices and police reports come in bits by email after the first call so the claims handlers spend a third of their day chasing documents, and policyholders cancel at renewal',
    answers: {
      what: 'First notice of loss is taken by phone, then the documents come by email over about two weeks; 62 percent of claims are missing at least one document after seven days.',
      who: 'Brokers are indirectly affected: they field the policyholder\'s complaints and lose renewals when claims drag.',
      when: 'After storms and break-in waves, when claim volumes triple for two to three weeks.',
      where: 'Between the first call and the adjuster, in the claims handlers\' shared inbox.',
      'why-how': 'Renewal analysis showed policyholders with a claim over 15 days were three times as likely to leave.',
      targetUser: 'Small-business policyholders making a property claim',
      goal: 'Decide whether a guided claim upload is worth building',
      geography: 'United Kingdom',
      webResearch: 'No',
    },
    approval: { by: 'ldr_amara', reason: 'The pilot cut the time to an adjuster decision from 19 to 8 days, a broker network has committed and the budget is approved. Go ahead with the guided claim upload for all small-business property claims.' },
    files: [
      file('brackwater-claims-cycle-2026.md', `
# Brackwater Mutual: small-business property claims, 2026 to date

Policies: 38,000 small-business property policies. Claims: 5,200 so far this year.
- Days from first call to adjuster decision: median 19, target 7.
- Claims missing at least one document after 7 days: 62%.
- Claims handlers' time spent chasing documents: 34% of the working day (time study, June).
- Cost of handling per claim: 410 pounds, of which document chasing is about 140 pounds.
- Policyholders with a claim over 15 days left at renewal three times as often as those under 15 days (24% against 8%).
- Average premium: 2,150 pounds a year.
`),
      file('policyholder-and-handler-interviews.md', `
# Interviews, October 2026: 10 policyholders, 6 claims handlers, 4 brokers

- "I sent the photos three times because nobody told me they had arrived." (café owner, flood claim)
- "I spend my mornings matching attachments to claim numbers." (claims handler, 6 years)
- Policyholders wanted one link that shows what is still needed, on their phone.
- Brokers said slow claims are the main reason clients ask for other quotes.
- The claims director, Priya Okafor, has a target of 10 days by the end of 2027.
- Handlers worried about photos of people and documents with bank details; they want those redacted on upload.
`),
      file('brackwater-delivery-readiness.md', `
# Brackwater Mutual: what is already in place to build it, November 2026

Prepared by the claims director for the claims change board.

- The technology is proven: the same guided upload has handled 60,000 home and motor claims a year since 2023, with 99.9% uptime.
- Only 1 new connection is needed (the claims system's document API); 100% of the other parts, the portal sign-in and the redaction service, are reused as they are.
- 71% of small-business policyholders are already registered on the customer portal, so most can sign in to a claim link.
- The in-house digital team (5 people) shipped the broker portal upload in 10 weeks in 2025; no new vendor is needed.
`),
      file('brackwater-commercial-case.md', `
# Brackwater Mutual: the commercial case, November 2026

Prepared by the claims director for the claims change board.

- Payback within 12 months: 140 pounds of document chasing saved on each of 5,200 claims a year is 728,000 pounds, against a build estimated at 600,000 pounds.
- No acquisition cost: 100% of the 5,200 claimants a year already call Brackwater to claim, and 71% are registered on the portal.
- Keeping claims under 15 days cuts renewal losses from 24% to 8% for those policyholders, at an average premium of 2,150 pounds.
`),
      file('brackwater-competitive-position.md', `
# Brackwater Mutual: position against competitors, November 2026

Prepared by the claims director for the claims change board.

- Data effect: checklists by trade type, built from 12 years of claims, cut requests for unneeded documents by 70%; every claim through the link makes them more precise, and a new entrant starts with none.
- Switching cost: the 4 largest brokers, placing 41% of policies, renewed their panels with Brackwater in 2026 for 3 years, which closes the channel to competitors until 2029.
- 3 of the 5 largest competitors still take small-business claim documents by email (broker survey, September).
`),
      file('brackwater-risks-and-safeguards.md', `
# Brackwater Mutual: risks and safeguards, November 2026

Prepared by the claims director for the claims change board.

- 0% of claim decisions are automated: adjusters decide every claim, and nothing in the upload can decline or reduce one.
- 100% of bank details and photos of people are redacted on upload, before a handler sees them; handlers asked for this.
- Data stays in Brackwater's own UK data centre, under its existing data-protection impact assessment, which the data-protection officer has extended to cover this.
- The link meets accessibility standard WCAG 2.2 AA in English and Welsh; email, post and a phone line stay open, so nobody is forced onto it.
`),
    ],
    evidence: [
      {
        kind: 'trial', date: '2026-11-14',
        file: file('pilot-guided-upload.md', `
# Pilot: guided claim upload, September to November 2026

640 claims in two regions. After the first call, the policyholder got a link listing the documents needed, with a photo checklist.
- Median days to adjuster decision fell from 19 to 8 (control: 19 to 18).
- Claims missing a document after 7 days fell from 62% to 14%.
- Handlers' time chasing documents fell from 34% to 12% of the day.
- 88% of policyholders used the link; satisfaction rose from 3.1 to 4.4 out of 5.
- Bank details and faces were redacted on upload; the data protection officer reviewed the pilot and found no issues.
`),
        claims: [
          { pillar: 'Desirability', claim: '88% of policyholders in a 640-claim pilot used the upload link, and satisfaction rose from 3.1 to 4.4 out of 5.' },
          { pillar: 'Feasibility', claim: 'The pilot ran in two regions and cut the median time to an adjuster decision from 19 to 8 days.' },
          { pillar: 'Viability', claim: 'In the pilot, handlers\' time spent chasing documents fell from 34% to 12% of the day.' },
          { pillar: 'Responsibility', claim: 'The data protection officer reviewed the pilot, with bank details and faces redacted on upload, and found no issues.' },
        ],
      },
      {
        kind: 'commitment', date: '2026-12-01',
        file: file('broker-panel-commitment.md', `
# Signed commitment from the broker panel, 1 December 2026

Four broker firms that place 41% of Brackwater's small-business policies.
- Commit to offering the guided upload to all their clients at renewal in 2027.
- Will feature claims speed in their renewal advice; no competing insurer on their panels offers a guided upload for small-business property claims.
`),
        claims: [
          { pillar: 'Desirability', claim: 'Four broker firms placing 41% of policies committed to offering the guided upload to all their clients.' },
          { pillar: 'Defensibility', claim: 'The brokers report that no competing insurer on their panels offers a guided upload for these claims.' },
        ],
      },
      {
        kind: 'budget', date: '2026-12-10',
        file: file('approved-budget-claims-2027.md', `
# Budget approval, claims transformation, 10 December 2026

Approved: 640,000 pounds for 2027.
- Roll the guided upload out to all regions (380,000 pounds).
- Connect it to the claims system and the redaction service (190,000 pounds).
- Data protection review and accessibility testing (70,000 pounds).
Expected savings: 1.1 million pounds a year from handling time and retained renewals.
`),
        claims: [
          { pillar: 'Viability', claim: 'The approved 640,000-pound budget expects 1.1 million pounds a year in savings and retained renewals.' },
          { pillar: 'Feasibility', claim: 'Budget is approved to connect the upload to the claims system and the redaction service.' },
          { pillar: 'Responsibility', claim: 'The approved budget funds a data protection review and accessibility testing.' },
        ],
      },
      {
        kind: 'commitment', date: '2026-11-25',
        file: file('reinsurer-data-agreement.md', `
# Signed agreement with the lead reinsurer, 25 November 2026

- The reinsurer accepts claims evidence collected through the guided upload for its audits, so no second collection is needed.
- It shares its loss photo classifier with Brackwater for three years, exclusive among its UK small-business clients.
- Collected documents are kept for the claim's legal retention period only.
`),
        claims: [
          { pillar: 'Defensibility', claim: 'The lead reinsurer gives Brackwater three years\' exclusive use of its loss photo classifier among UK small-business clients.' },
          { pillar: 'Viability', claim: 'The reinsurer accepts evidence from the guided upload for audits, so documents are collected once.' },
          { pillar: 'Responsibility', claim: 'The reinsurer agreement keeps documents only for the legal retention period.' },
          { pillar: 'Feasibility', claim: 'The reinsurer\'s audits accept the upload\'s documents as they are collected.' },
        ],
      },
    ],
  },
  {
    key: 'trials',
    industry: 'Life sciences',
    title: 'Trial site enrolment',
    statement: 'Clinical trial sites working with Velline Clinical Research miss 58 percent of their enrolment targets, because pre-screening logs are kept in separate spreadsheets that study coordinators update by hand, so eligible patients are found too late and each month of delay costs the sponsor about 1.4 million dollars.',
    // What you type in the prototype (user, 2026-12-18: you type, .0 improves it): the same
    // facts, written roughly. .0's improved version is the model's own, recorded (data/recording.json).
    draft: 'the trial sites we work with at Velline Clinical Research miss 58 percent of their enrolment targets. pre-screening logs are in separate spreadsheets the study coordinators update by hand so eligible patients are found too late, and every month of delay costs the sponsor about 1.4 million dollars',
    answers: {
      what: 'Coordinators re-key pre-screening data from the clinic schedule into a spreadsheet per study; eligible patients are often spotted after their visit has passed.',
      who: 'Sponsors are indirectly affected: they pay for each month a study runs late, and they add rescue sites.',
      when: 'In the first four months after a site opens, when coordinators are also handling start-up paperwork.',
      where: 'At pre-screening, between the clinic schedule and the coordinator\'s spreadsheet.',
      'why-how': 'Velline\'s quarterly review found 58 percent of sites behind target, and a sponsor audit traced most of the gap to late pre-screening.',
      targetUser: 'Study coordinators at trial sites',
      goal: 'Decide whether shared pre-screening is worth building',
      geography: 'United States and Europe',
      webResearch: 'No',
    },
    approval: { by: 'ldr_daniel', reason: 'The pilot raised sites on track for enrolment from 41% to 83%, a sponsor has committed and the budget is approved. Go ahead with shared pre-screening across the network.' },
    files: [
      file('velline-enrolment-review-q3.md', `
# Velline Clinical Research: enrolment review, third quarter 2026

Active studies: 14 (oncology, cardiology, rare disease). Sites: 212 in the US and Europe.
- Sites behind their enrolment target: 58%.
- Eligible patients identified after their clinic visit had passed: 27% of eligible patients found.
- Coordinators' time on pre-screening logs: 9 hours a week per study.
- Cost of one month of delay to a sponsor (phase 3, average): about 1.4 million dollars.
- Rescue sites added this year: 31, at about 85,000 dollars each to open.
`),
      file('coordinator-interviews-velline.md', `
# Interviews with 12 study coordinators and 3 principal investigators, October 2026

- "I copy the same patient into three study spreadsheets, and none of them talks to the clinic schedule." (coordinator, oncology site)
- Coordinators want a single list of upcoming patients who may fit any open study, a day before the visit.
- Investigators said a missed eligible patient is the most common reason a site falls behind.
- Every coordinator raised privacy: only minimum necessary data, inside the hospital's own systems, with an audit trail.
- Velline's head of site operations, Tomasz Lindqvist, owns a target of 80% of sites on track by the end of 2027.
`),
      file('velline-delivery-readiness.md', `
# Velline Clinical Research: what is already in place to build it, November 2026

Prepared by the head of site operations for the operations board.

- The technology is proven: Velline's rules engine has matched 4,100 clinic visits at 3 sites over two years, with 99.9% uptime and no missed matches in audit.
- Only 1 new connection is needed: 66% of sites (140 of 212) use FHIR appointment interfaces, and both vendors have opened them for read access.
- Eligibility criteria for 100% of the 14 open studies are already structured in Velline's study database.
- Velline's informatics team (6 people) runs the study database; no new vendor is needed.
- Matching runs inside each hospital's network; no patient data leaves the hospital.
`),
      file('velline-commercial-case.md', `
# Velline Clinical Research: the commercial case, November 2026

Prepared by the head of site operations for the operations board.

- 82% of sponsors (9 of 11) already pay Velline a site-performance fee per enrolled patient, so faster enrolment earns revenue through contracts already signed.
- Payback in 9 months: avoiding 3 of the 31 rescue sites a year saves 255,000 dollars, against a build estimated at 190,000 dollars.
- No new customers are needed: 100% of the 212 sites are already in Velline's network, and sponsors ask about pre-screening in every site-selection questionnaire.
`),
      file('velline-competitive-position.md', `
# Velline Clinical Research: position against competitors, November 2026

Prepared by the head of site operations for the operations board.

- Data effect: match accuracy rose from 71% to 88% over 61 studies as the rules were tuned on Velline's own enrolment outcomes; a new competitor starts with none of that history.
- Switching cost: 100% of sites are on three-year network agreements, and 8 years of pre-screening logs would have to be rebuilt by hand to leave.
- Sponsors choose site networks on enrolment speed; 2 of the 4 large networks Velline competes with still pre-screen on paper or spreadsheets.
`),
      file('velline-risks-and-safeguards.md', `
# Velline Clinical Research: risks and safeguards, November 2026

Prepared by the head of site operations for the operations board.

- Only minimum necessary data is shown: initials, visit date and the study that may fit; the coordinator opens the record in the hospital's own system.
- Every match is logged with an audit trail; the central ethics committee reviewed the design and raised no objection.
- A coordinator or investigator decides every eligibility; the list only suggests patients to review.
- Patients who decline research contact are excluded automatically, using the hospital's existing flag.
`),
    ],
    evidence: [
      {
        kind: 'trial', date: '2026-11-18',
        file: file('pilot-shared-prescreening.md', `
# Pilot: shared pre-screening at 18 sites, July to October 2026

A daily list of upcoming patients who may fit an open study, built inside each hospital's systems from the clinic schedule.
- Sites on track for enrolment rose from 41% to 83% (control sites: 43% to 45%).
- Eligible patients found before their visit rose from 73% to 96%.
- Coordinators' pre-screening time fell from 9 to 3 hours a week per study.
- All 18 coordinators asked to keep it.
- Each hospital's privacy office approved the pilot; only minimum necessary data left the clinic schedule, and every view was logged.
`),
        claims: [
          { pillar: 'Desirability', claim: 'All 18 coordinators in a four-month pilot asked to keep shared pre-screening.' },
          { pillar: 'Feasibility', claim: 'The pilot ran inside each hospital\'s own systems, and sites on track rose from 41% to 83%.' },
          { pillar: 'Viability', claim: 'In the pilot, coordinators\' pre-screening time fell from 9 to 3 hours a week per study.' },
          { pillar: 'Responsibility', claim: 'Each hospital\'s privacy office approved the pilot, with minimum necessary data and every view logged.' },
        ],
      },
      {
        kind: 'commitment', date: '2026-12-03',
        file: file('sponsor-master-agreement.md', `
# Signed sponsor commitment, 3 December 2026

Two sponsors with 9 of Velline's 14 studies.
- Commit to fund shared pre-screening at every site on their studies for 2027 and 2028.
- Will pay 1,800 dollars per site per month, against 85,000 dollars to open a rescue site.
- They know of no other research organisation offering pre-screening built inside hospital systems across sites.
`),
        claims: [
          { pillar: 'Desirability', claim: 'Two sponsors with 9 of 14 studies committed to fund shared pre-screening at every site.' },
          { pillar: 'Viability', claim: 'Sponsors committed to pay 1,800 dollars per site per month, against 85,000 dollars per rescue site.' },
          { pillar: 'Defensibility', claim: 'The sponsors know of no other research organisation offering pre-screening inside hospital systems across sites.' },
        ],
      },
      {
        kind: 'budget', date: '2026-12-11',
        file: file('approved-budget-site-ops-2027.md', `
# Budget approval, site operations, 11 December 2026

Approved: 2.3 million dollars for 2027.
- Roll shared pre-screening out to 120 sites (1.6 million dollars).
- Connectors for the three most common hospital record systems (500,000 dollars).
- Privacy impact assessments and an independent audit (200,000 dollars).
`),
        claims: [
          { pillar: 'Feasibility', claim: 'Budget is approved for connectors to the three most common hospital record systems.' },
          { pillar: 'Viability', claim: 'Velline approved 2.3 million dollars to roll shared pre-screening out to 120 sites in 2027.' },
          { pillar: 'Responsibility', claim: 'The approved budget funds privacy impact assessments and an independent audit.' },
        ],
      },
      {
        kind: 'commitment', date: '2026-11-30',
        file: file('hospital-network-agreement.md', `
# Signed agreement with a hospital network, 30 November 2026

A network of 26 research hospitals.
- Grants Velline the only research-organisation connector to its record system for three years.
- Commits its research office to use shared pre-screening on all Velline studies.
- Patient data stays inside the network; Velline sees counts and study matches only.
`),
        claims: [
          { pillar: 'Defensibility', claim: 'A 26-hospital network granted Velline the only research-organisation connector to its records for three years.' },
          { pillar: 'Feasibility', claim: 'The hospital network committed its research office to use shared pre-screening on all Velline studies.' },
          { pillar: 'Responsibility', claim: 'Under the signed agreement, patient data stays inside the network; Velline sees counts and matches only.' },
        ],
      },
    ],
  },
]

/** The answer a sample gives to one of .0's questions, as the question card takes it, or null. */
export function sampleAnswer(scenario, q) {
  const text = scenario?.answers?.[q.probe ? q.group : q.id]
  if (!text) return null
  const options = q.options ?? []
  if (!options.length || options.includes(text) || q.freeText) {
    // A choice question: the option that shares the most words, when the card takes no words of its own.
    return { value: options.find((o) => o.toLowerCase() === text.toLowerCase()) ?? text }
  }
  const words = new Set(text.toLowerCase().match(/[a-z]{3,}/g) ?? [])
  const best = options.map((o) => ({ o, n: (o.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => words.has(w)).length }))
    .sort((a, b) => b.n - a.n)[0]
  return best?.n ? { value: best.o } : null
}
