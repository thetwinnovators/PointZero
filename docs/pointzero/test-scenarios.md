# PointZero test scenarios

Ten projects to run end to end in PointZero, one industry each (manufacturing
and healthcare twice). Every company and person is made up. Each scenario
gives you what to type, how to answer the quick questions, and what you
should see, so a result can be checked rather than judged by feel.

How to use one:

1. On New project, pick the intents listed (one or several).
2. Paste the **Project name** and **In your own words** text exactly.
3. Answer the quick questions as listed. Skip any that are not asked.
4. Check what PointZero shows against **What you should see**.

Intents and the paths they should produce (from the current build):

| Intent | Outputs on the path | Phases |
|---|---|---|
| Solve a problem | Framing, Pain point map, Solution concepts, Feasibility matrix, PRD | Define, Analyse, Build (no Decide) |
| Understand a client's needs | Known vs unknown tracker, User intents, Personas, Hypothesis register, Research plan, Interview guide | Client phases: Frame to Hypotheses |
| Validate an idea | Framing, Pain point map, Solution concepts, Feasibility matrix, Scorecard and verdict, Evidence panel, Executive summary | Define, Analyse, Decide, Build |
| Your own goal | Proposed from your answers; you are asked the situation and what you want to walk away with | Depends on the path |

Several intents together give the union of their outputs. A client intent
with any other opens Define, Analyse, Decide, Build with the client outputs
added.

---

## 1. Manufacturing: unplanned downtime on a CNC machining line

**Intents:** Solve a problem

**Project name:** CNC Line 4 unplanned downtime

**In your own words:**

> Harlow Precision Components machines aluminium steering knuckles for two
> automotive tier-1 customers on Line 4: six 5-axis CNC cells, three shifts,
> 22 hours of planned run time a day. Over the last 13 weeks Line 4 averaged
> 61% OEE against a 78% target. Unplanned downtime is 9.4 hours a week; 58% of
> it is spindle and tool-change faults that maintenance only hears about when
> an operator radios them, on average 14 minutes after the stop. Each lost hour
> costs about $4,800 in contribution margin and late shipments have triggered
> two $25,000 chargebacks this quarter. Machine controllers already log alarms
> over MTConnect, but nobody reads them in real time. We want a way to cut the
> time from fault to response and catch repeat faults before they stop the cell.

**Quick questions:**

- What do you already know? *"Controllers stream MTConnect alarms to a historian we own. No new hires; maintenance is 4 technicians per shift. Must run on the plant network, no cloud. Budget under $120k for year one."*
- Who will see the result? My team
- How much time do you have now? About an hour
- Can PointZero search the web? No

**What you should see:**

- No "What's the situation?" or "What do you want to walk away with?" questions.
- Path: Problem statement and framing, Pain point map, Solution concepts, Feasibility matrix, PRD.
- Project tabs: Define, Analyse, Build. **No Decide tab.**
- After the analysis, the next step offered is **Generate PRD**, not "Record your decision".
- Pain points that name the 14-minute response gap and repeat spindle faults; the PRD keeps the on-premises limit and the $120k budget.

---

## 2. Telecom: churn in a regional fibre provider's first 90 days

**Intents:** Understand a client's needs

**Project name:** Early-life churn for a regional fibre ISP

**In your own words:**

> Our client, Northbridge Fiber, sells residential fibre in 41 towns across the
> upper Midwest, about 186,000 subscribers. 11.2% of new subscribers cancel
> within 90 days, against 3.5% for the rest of the base, and early churners cost
> roughly $610 each in install truck rolls and equipment that is not returned.
> Cancellation reasons in their CRM are free text and mostly say "other". They
> suspect missed install windows (19% of installs are rescheduled at least
> once) and confusing first bills that include a prorated month. We are meeting
> their VP of Customer Experience in two weeks and need to understand what
> their customers and their care agents actually go through before proposing
> anything.

**Quick questions:**

- What do you already know? *"Known: churn rates and reschedule rate above, from their Q3 board pack. Unknown: why customers really leave, what care agents see. No access to raw CRM data yet."*
- Who will see the result? A client
- How much time do you have now? As long as it takes
- Can PointZero search the web? Yes
- Client name: Northbridge Fiber. Turn on **Anonymize client**, alias: "a regional fibre provider".

**What you should see:**

- The client-name question and the Anonymize option.
- The project opens in the client phases (Frame, Understand the business, Understand users and intents, CX and UX research, Hypotheses and validation plan).
- Path: Known vs unknown tracker, User intents, Personas, Hypothesis register, Research plan, Interview guide.
- "Northbridge" never appears in prompts, exports or file names; the card shows the alias.
- No score or verdict anywhere.

---

## 3. Life sciences: automated quality checks for clinical trial documents

**Intents:** Validate an idea

**Project name:** eTMF document QC assistant for mid-size CROs

**In your own words:**

> I want to validate an idea for a software tool that checks documents filed
> into a clinical trial's electronic Trial Master File (eTMF) before they are
> accepted. At mid-size CROs (200 to 1,500 staff) a typical Phase III study
> files 80,000 to 150,000 documents, and inspection-readiness audits find 6 to
> 12% misfiled, unsigned, or missing required metadata. Each document a
> TMF specialist re-checks takes about 4 minutes. The tool would read each
> upload, check it against the DIA TMF Reference Model zone and artifact,
> confirm signatures and dates, and flag problems before the document is
> finalised. Buyers would be the Head of Clinical Operations or Quality. I want
> to know whether this is worth building before I spend six months on it.

**Quick questions:**

- What do you already know? *"Five TMF managers I interviewed all re-check documents by hand. Must meet 21 CFR Part 11 and GxP validation. I am a solo founder with one engineer."*
- Who will see the result? Investors
- How much time do you have now? About an hour
- Can PointZero search the web? Yes

**What you should see:**

- Path: Framing, Pain point map, Solution concepts, Feasibility matrix, Scorecard and verdict, Evidence panel, Executive summary.
- Tabs: Define, Analyse, Decide, Build.
- A verdict (Build, Validate, Park or Drop) computed by PointZero, and "Why not Build?" if it is not Build.
- Feasibility notes that name Part 11 and computer system validation as cost drivers.
- With no evidence added, the verdict cannot be Build; add one interview finding under a pillar and confirm the pillar count changes.

---

## 4. Semiconductor: catching overlay excursions on a lithography step

**Intents:** Solve a problem

**Project name:** Overlay excursions on the 200mm litho step

**In your own words:**

> Corvane Semiconductor runs a 200mm fab making power MOSFETs and gate drivers,
> about 38,000 wafer starts a month. On the metal-1 lithography layer, overlay
> excursions (misalignment above the 25 nm spec) are only caught at the
> after-develop inspection, which samples 2 wafers in 25. In the last quarter,
> 3 excursions each put 4 to 6 lots on hold, and 1,140 wafers were scrapped or
> reworked, costing about $410,000. The scanners already report alignment
> residuals and lens heating data for every wafer, but the process engineers
> look at them only after a hold. We need a way to detect a drifting scanner
> before a full lot is exposed, using data we already collect.

**Quick questions:**

- What do you already know? *"Scanner logs and metrology data sit in our MES and a SQL historian. No new metrology tools this year. Changes to the recipe need a formal change control (2 weeks)."*
- Who will see the result? My team
- How much time do you have now? 15 minutes
- Can PointZero search the web? No

**What you should see:**

- The "15 minutes" answer shortens the path and says what was left out.
- No Decide tab; Build offers the PRD.
- Solution concepts that use the existing scanner and metrology data rather than new tools, and a feasibility note on the change-control window.

---

## 5. Insurance: first notice of loss for commercial auto claims

**Intents:** Solve a problem **and** Validate an idea

**Project name:** Commercial auto FNOL intake

**In your own words:**

> At Meridian Mutual, a mid-size commercial lines carrier, fleet customers
> report accidents (first notice of loss, FNOL) by phone or a 22-field web form.
> Average time from accident to a complete FNOL is 3.6 days; 41% of reports are
> missing photos, police report numbers or driver statements, and adjusters
> spend about 35 minutes chasing each one. Late, incomplete FNOL is linked to
> higher severity: claims reported after 5 days cost 23% more on average. The
> idea is a driver-facing mobile flow, sent by text from the fleet's telematics
> alert, that collects photos, location, the other party's details and a voice
> statement at the scene. I need to solve the intake problem and also find out
> whether this specific idea is the right one.

**Quick questions:**

- What do you already know? *"Our claims system is Guidewire ClaimCenter; any intake must post into it through its API. 1,900 fleet policyholders, 14,000 vehicles. Drivers often have poor coverage at the scene."*
- Who will see the result? My team
- How much time do you have now? As long as it takes
- Can PointZero search the web? Yes

**What you should see:**

- On the start, both outcomes listed under "You will walk away with".
- Path (union of both intents): Framing, Pain point map, Solution concepts, Feasibility matrix, Scorecard and verdict, Evidence panel, PRD, Executive summary.
- Tabs: Define, Analyse, **Decide**, Build (the verdict brings Decide back).
- On the Projects page the card reads "Solve a problem + Validate an idea" and appears under both pills.

---

## 6. Healthcare: prior authorisation delays at an outpatient network

**Intents:** Understand a client's needs

**Project name:** Prior authorisation delays in outpatient imaging

**In your own words:**

> Our client, Lakeshore Health Partners, runs 14 outpatient imaging centres.
> MRI and CT orders that need prior authorisation wait a median of 6.5 business
> days, and 17% of scheduled scans are cancelled or rescheduled because the
> authorisation is not back in time. Each cancelled MRI slot loses about $1,100.
> Authorisations are requested by 9 staff in a central team using payer portals
> and fax; referring physicians' offices often send incomplete clinical notes.
> We need to understand how orders, referring offices, the authorisation team
> and patients actually interact before we recommend anything.

**Quick questions:**

- What do you already know? *"Known: wait times and cancellation rate from their scheduling system. Unknown: where in the process time is lost, payer mix by centre. HIPAA applies; no patient data leaves the client."*
- Who will see the result? A client
- How much time do you have now? About an hour
- Can PointZero search the web? No
- Client name: Lakeshore Health Partners. Leave **Anonymize client** off.

**What you should see:**

- Client phases, with the Frame phase filled from what you typed (problem marked "From client").
- Personas for the referring office, the authorisation coordinator and the patient, each marked as a hypothesis.
- An interview guide with questions for each persona.
- With Anonymize off, the client's name appears in the title; turn it on afterwards and confirm the card, title and export switch to the alias.

---

## 7. Energy and utilities: prioritising vegetation management

**Intents:** Validate an idea

**Project name:** Satellite-based vegetation risk for distribution lines

**In your own words:**

> I want to validate a product idea for electric distribution utilities.
> Trees contacting lines cause about 30% of outage minutes at a typical
> mid-size utility and are a major wildfire ignition source. Utilities trim on
> a fixed 4-year cycle, spending $40 to $90 million a year, regardless of how
> fast vegetation actually grows on each circuit. The idea: use 50 cm satellite
> imagery and LiDAR every 6 months to score each span by encroachment risk, so
> crews trim the riskiest spans first. Buyers are vegetation management
> managers at investor-owned utilities with 5,000 to 30,000 miles of
> distribution line.

**Quick questions:**

- What do you already know? *"Two vegetation managers told me cycle trimming wastes money on slow-growth spans. Regulators in some states require cycle-based trimming. Imagery costs about $8 per square km."*
- Who will see the result? Investors
- How much time do you have now? About an hour
- Can PointZero search the web? Yes

**What you should see:**

- A scorecard with five pillars; Responsibility should mention wildfire risk and regulatory compliance.
- If research is on and the search service works, web sources on the Decide page to confirm or reject; confirm one and check that the evidence count changes.
- The What if panel: move Feasibility to 9 and check that the verdict stays capped until evidence is backed.

---

## 8. Financial services: small-business account opening at a credit union

**Intents:** Understand a client's needs **and** Validate an idea

**Project name:** Small-business onboarding drop-off

**In your own words:**

> Our client, Fairhaven Community Credit Union ($3.2 billion in assets), wants
> to grow small-business deposits. 64% of businesses that start the online
> business account application do not finish it. The application takes about
> 38 minutes and asks for beneficial-ownership details, an EIN letter, articles
> of organisation and two forms of ID per owner. Completed applications then
> wait 4 business days for a manual know-your-business (KYB) review. The idea
> is a pre-fill service that pulls business registry and IRS data from the EIN
> and lets owners finish on a phone. We need to understand the members and the
> branch staff first, and also test whether pre-fill is the right idea.

**Quick questions:**

- What do you already know? *"Core banking is Jack Henry Symitar. BSA/AML rules require beneficial ownership for anyone with 25% or more. Unknown: where in the 38 minutes people give up."*
- Who will see the result? A client
- How much time do you have now? As long as it takes
- Can PointZero search the web? No
**What you should see:**

- **Known gap (as of 2026-12-06):** the client-name question and Anonymize are not offered, because they appear only for a project that is *only* about a client. Note whether "Fairhaven" then appears in titles and exports; it should be maskable.
- The project opens in Define, Analyse, Decide, Build (client with another intent), with the client outputs added to the path: Known vs unknown tracker, User intents, Personas, Hypothesis register, Research plan, Interview guide, alongside the idea outputs and the verdict.
- The card reads "Understand a client's needs + Validate an idea" and appears under both pills.

---

## 9. Manufacturing: your own goal, a business case for leadership

**Intents:** Other (enter your own text)

**Project name:** Predictive maintenance business case

**In your own words:**

> I need to prepare a business case for our COO on moving our two bottling
> plants from time-based to predictive maintenance. Brookfield Beverages runs
> 9 high-speed lines (fillers at 1,200 bottles a minute, cappers, labellers,
> palletisers). Planned maintenance takes 6 hours per line every week whether
> it is needed or not, and we still have about 70 hours a month of unplanned
> stops. Spare parts inventory is $2.3 million. The COO wants a one-page case
> with costs, savings, risks and a 12-month plan by the end of the month.

**Quick questions:**

- What's the situation? I want to improve a product I already have (or "explore a problem", your choice; note which one you pick)
- What do you already know? *"Vibration sensors on 3 fillers only. CMMS is SAP PM. Unionised maintenance team; changes to shift patterns need consultation."*
- What do you want to walk away with? Not sure, recommend for me
- Who will see the result? My team
- How much time do you have now? About an hour
- Can PointZero search the web? No

**What you should see:**

- Unlike scenarios 1 to 8, "What's the situation?" and "What do you want to walk away with?" **are** asked.
- "What do you want to walk away with?" shows only the options that fit your situation. For "improve a product", the options are Understand my users (marked Recommended and pre-selected by Agent .0), Solve a problem, Should I build this?, then Not sure. Each option says what it makes.
- A "Looks like" type with its reasons, and Change intent to override it.
- A path proposed from your answers; check that it changes when you change the situation answer.
- The card reads "Your own goal".

---

## 10. Healthcare: everything at once, for a remote monitoring programme

**Intents:** all four (Solve a problem, Understand a client's needs, Validate an idea, Other)

**Project name:** Remote monitoring for heart failure readmissions

**In your own words:**

> Our client, St. Aldric Regional Medical Center, has a 30-day readmission rate
> of 23.8% for heart failure patients, above the 20.2% national benchmark, and
> paid about $640,000 in Medicare readmission penalties last year. Discharge
> nurses give patients a paper weight log and a phone number. The proposed idea
> is a remote monitoring programme: a Bluetooth scale and blood pressure cuff
> sending readings to a nurse dashboard, with alerts when weight rises more
> than 1 kg in a day or 2 kg in a week. We need to understand the patients and
> care team, solve the follow-up gap, and decide whether this programme is
> worth funding.

**Quick questions:**

- What do you already know? *"Epic EHR. Many patients are over 75 and some have no smartphone. Nurse staffing is fixed for this year. Reimbursement codes for remote monitoring exist but billing rules are strict."*
- Who will see the result? A client
- How much time do you have now? As long as it takes
- Can PointZero search the web? Yes

**What you should see:**

- **Known gap:** as in scenario 8, no client-name question or Anonymize option, because other intents are picked with the client one.

- All four outcomes listed on the start; the box is left as you typed it (several intents never overwrite your words).
- The longest path of the ten: the client outputs plus framing, pains, concepts, feasibility, scorecard, evidence, PRD and executive summary.
- Tabs: Define, Analyse, Decide, Build.
- The card reads all four intents and appears under every pill, including "Your own goal".
- A good stress test: run the full analysis and check that no stage comes back empty, and that the Executive summary names the 23.8% rate and the $640,000 penalty.

---

## Every scenario: the project overview and its stages

Open any project above from **Projects**.

**What you should see:**

- The project opens on its overview, not on a tab. The name, then Company (client projects only), Kind, Path and Owner.
- A panel with the problem statement and up to three brief lines. A client fact that is only assumed ends with "(assumed)". With Anonymize on, the company and the problem show the alias.
- **Stages**: one card per stage the project's tabs are in, in order: Brief & files, Discovery, Ideation, Validation, Decision, Build & hand over. A client "Understand a client's needs" project (scenarios 2 and 6) has four cards: Brief & files, Discovery, Validation, Build & hand over. Ideation and Decision are named on the line under the cards, with **Add to path**.
- Each card lists its outputs with a mark (done, draft to review, out of date, not started) and "N of M outputs done". A draft never counts as done.
- Exactly one primary button on the page: Start or Continue on the current stage. Other open stages have Open; a stage that is not open yet says what it waits for.
- The plus on a card opens **Invite to** that stage. Invite Kel A.: they appear on that card only. Someone invited from Share appears on every card.
- Inside a stage, the rail on the left lists the stages and, under the open one, its tabs and sub-tabs. There is no row of phase tabs and no dark bar of sub-tabs. **Project overview** at the top of the rail goes back.
- The header inside a stage still has Analysis and Outputs; on the overview it has only Review, the PDF and Share.

---

## Coverage

| # | Industry | Intents | What it mainly tests |
|---|---|---|---|
| 1 | Manufacturing | Problem | No Decide tab; PRD as next step |
| 2 | Telecom | Client | Client phases; anonymize everywhere |
| 3 | Life sciences | Validate | Verdict; evidence changes coverage |
| 4 | Semiconductor | Problem | 15-minute path; constraints carried through |
| 5 | Insurance | Problem + Validate | Union of paths; Decide returns; two pills |
| 6 | Healthcare | Client | Frame filled from the start; anonymize toggled later |
| 7 | Energy and utilities | Validate | Web sources; What if capped without evidence |
| 8 | Financial services | Client + Validate | Mixed type; client outputs in the idea workspace; client name and Anonymize missing (known gap) |
| 9 | Manufacturing | Other | Situation and outputs questions asked; type override |
| 10 | Healthcare | All four | Longest path; every pill; full-run stress test |
