# POSCHI — FlowAgent Report

- **Generated** 2026-09-20
- **Analysis mode** Standard
- **Repository** POSCHI
- **Run status** Completed
- **FlowAgent analysis version** 1.0.0

> This report is produced by reading files. Nothing in the repository was executed, no dependency was installed, and no request was made to any host.

---

## Executive Summary

1859 files were read and 182 skipped. 38 findings across 9 of 10 sections, the most severe being high: No continuous integration configuration. The overall score is 72 out of 100.

### Overall Health

**72 / 100**

*How this score was calculated.* A weighted average of the 8 sections that produced a score, out of 10. Security, reliability and compliance count double. Each section's own score falls steeply over its first few findings and more gently after, so a section with many problems still ranks below one with a few. Sections that were not applicable or could not be assessed are left out rather than counted as zero.

| Severity | Count |
| --- | --- |
| Critical | 0 |
| High | 12 |
| Medium | 11 |
| Low | 5 |
| Informational | 10 |

### Priority Actions

- Engineering quality: No continuous integration configuration
- Engineering quality: 20 file(s) contain something shaped like a private credential
- Monetization: 32 money path(s) carry a placeholder marker
- Marketplace health: A customer can look at a provider — nothing in the code does this
- Marketplace health: Two appointment status vocabularies are live at once

### Quick Wins

- Error log & reports: Catch blocks that discard the error they caught
- Engineering quality: 3 file(s) write HTML directly or evaluate strings
- SEO & link previews: 13 of 222 images have no alt text
- Compliance: A cancellation path exists — confirm it is as easy as signing up
- Compliance: No self-serve data export or account deletion appears in the code

### Longer-term

- Engineering quality: No continuous integration configuration
- Marketplace health: A customer can look at a provider — nothing in the code does this
- Compliance: A subscription exists; nothing in the code shows the renewal terms being disclosed
- Compliance: SMS is sent; consent capture is not visible in the code
- Product intel: No README explains what this product is

## Report Coverage and Limitations

| Section | Status | Score | Findings |
| --- | --- | --- | --- |
| [Error log & reports](#error-log-reports) | Completed | 85 | 3 |
| [Product intel](#product-intel) | Completed | 90 | 1 |
| [Engineering quality](#engineering-quality) | Completed | 56 | 6 |
| [Monetization](#monetization) | Completed | 77 | 3 |
| [SEO & link previews](#seo-link-previews) | Completed | 87 | 4 |
| [Marketplace health](#marketplace-health) | Completed | 34 | 9 |
| [Role journeys](#role-journeys) | Completed | — | 0 |
| [Competitive gaps](#competitive-gaps) | Completed | — | 1 |
| [Compliance](#compliance) | Completed | 45 | 9 |
| [Security QA](#security-qa) | Completed | 96 | 2 |

### What could not be verified

- Product intel: Product intent is inferred from structure and documentation. Anything about users, demand or value is a question for discovery, not something a repository can answer.
- Competitive gaps: This section compares the repository against capabilities that products of its kind commonly have. It is not a comparison against any named product.
- Competitive gaps: No external research was performed. Nothing left this machine, and no claim here is about a competitor.
- Compliance: This assessment is a product and engineering triage, not legal advice or a compliance certification.
- Security QA: supabase/config.toml could not be read, so which edge functions are reachable without a Supabase JWT is unknown. Every finding that would depend on it has been withheld rather than guessed.
- Security QA: This pass reads files. It made no request to any host, ran no exploit, and tested no deployed endpoint, so nothing here establishes how the running system behaves.
- Security QA: Deployed database policies, cloud IAM, WAF, CDN and CORS configuration are not represented in the repository and were not assessed.
- Security QA: Whether any credential-shaped string is live cannot be determined from source.
- Security QA: Dependency vulnerability status was not assessed: it requires an advisory database this pass does not consult.
- Everything here is read from files. Nothing was executed, no request was made to any host, and nothing about the running product was observed.

---

## Error log & reports

**Status** Completed · **Score** 85 / 100

3 findings: 1 medium, 2 low.

### Findings

#### 1. Catch blocks that discard the error they caught

**Medium** · Confidence: High

150 catch blocks across 96 files either have an empty body or only write to the console. An error caught and dropped is a failure nobody can see afterwards, in the code or in a log.

**Why it matters.** 150 catch blocks across 96 files either have an empty body or only write to the console. An error caught and dropped is a failure nobody can see afterwards, in the code or in a log.

**Rationale.** The pattern is read directly from the source. What it costs at runtime depends on which paths these sit on, which static analysis cannot tell you.

**Evidence**

- `scripts/android-prune-assets.mjs` — 150 catch blocks across 96 files either have an empty body or only write to the console. An error caught and dropped is a failure nobody can see afterwards, in the code or in a log.
- `scripts/check-deploy-target.mjs` — 150 catch blocks across 96 files either have an empty body or only write to the console. An error caught and dropped is a failure nobody can see afterwards, in the code or in a log.
- `scripts/mint-agent-credential.mjs` — 150 catch blocks across 96 files either have an empty body or only write to the console. An error caught and dropped is a failure nobody can see afterwards, in the code or in a log.
- `scripts/prune-dead-assets.mjs` — 150 catch blocks across 96 files either have an empty body or only write to the console. An error caught and dropped is a failure nobody can see afterwards, in the code or in a log.
- `src/components/admin/RequireAdminAccess.tsx` — 150 catch blocks across 96 files either have an empty body or only write to the console. An error caught and dropped is a failure nobody can see afterwards, in the code or in a log.

**Recommendation.** Decide, per catch, whether the error should be surfaced to the user, reported, or genuinely ignored — and where it is genuinely ignored, say so in a comment so the next reader does not have to guess.

**Claude Code prompt — Implement: Catch blocks that discard the error they caught**

```text
Review the catch blocks that currently discard their error.

First inspect:
- scripts/android-prune-assets.mjs
- scripts/check-deploy-target.mjs
- scripts/mint-agent-credential.mjs
- scripts/prune-dead-assets.mjs
- src/components/admin/RequireAdminAccess.tsx
- the existing error-handling conventions elsewhere in this project

For each one, choose deliberately between:
- surfacing the failure to the user through whatever pattern this project already uses
- reporting it to the error-reporting service, if one is configured
- rethrowing, where the caller is the right place to decide
- genuinely ignoring it, with a comment saying why

Constraints:
- Preserve existing behaviour unless the change is the point.
- Follow the project conventions already in these files.
- Do not log secrets, tokens, or personal data.
- Do not make unrelated refactors.

Acceptance criteria:
- No catch block is left with an empty body and no comment explaining it.
- Existing tests still pass.
```

*Intended outcome: Decide, per catch, whether the error should be surfaced to the user, reported, or genuinely ignored — and where it is genuinely ignored, say so in a comment so the next reader does not have to guess.*

#### 2. Console logging appears throughout the production source

**Low** · Confidence: High

755 console calls were found outside test files. Console output is invisible on a server and unsearchable in a browser, so it tends to be where diagnostics go to be lost.

**Why it matters.** 755 console calls were found outside test files. Console output is invisible on a server and unsearchable in a browser, so it tends to be where diagnostics go to be lost.

**Rationale.** Counted directly from the source. Whether each call matters depends on where it runs, which this cannot tell.

**Evidence**

- 755 console calls were found outside test files. Console output is invisible on a server and unsearchable in a browser, so it tends to be where diagnostics go to be lost.

**Recommendation.** Route the calls that matter through a logger, and remove the ones that were debugging aids.

#### 3. No structured logging library was found

**Low** · Confidence: Medium · **Requires manual validation**

No structured logging library was found in the files that were read. Console output is hard to search, filter or correlate once a project reaches this size.

**Why it matters.** No structured logging library was found in the files that were read. Console output is hard to search, filter or correlate once a project reaches this size.

**Rationale.** An absence, and a project can reasonably log through its framework instead.

**Evidence**

- Nothing matching this was found in the files that were read. No structured logging library was found in the files that were read. Console output is hard to search, filter or correlate once a project reaches this size.

**Recommendation.** Consider whether failures in this project need to be searchable after the fact.

### Limitations

*None recorded.*

## Product intel

**Status** Completed · **Score** 90 / 100

174 screens were mapped from the router. 1 finding: 1 medium.

### Findings

#### 1. No README explains what this product is

**Medium** · Confidence: High · **Requires manual validation**

No README was found, so nothing in the repository states what the product does or who it is for. Everyone arriving at it has to infer that from the routes.

**Why it matters.** No README was found, so nothing in the repository states what the product does or who it is for. Everyone arriving at it has to infer that from the routes.

**Rationale.** Read directly from the file list.

**Evidence**

- Nothing matching this was found in the files that were read. No README was found, so nothing in the repository states what the product does or who it is for. Everyone arriving at it has to infer that from the routes.

**Recommendation.** Add a README opening with one sentence on what this is and who it is for.

### Limitations

- Product intent is inferred from structure and documentation. Anything about users, demand or value is a question for discovery, not something a repository can answer.

## Engineering quality

**Status** Completed · **Score** 56 / 100

6 findings: 2 high, 2 medium, 2 info.

### Findings

#### 1. No continuous integration configuration

**High** · Confidence: High · **Requires manual validation**

No GitHub Actions, GitLab CI or CircleCI configuration is present, so nothing runs automatically when code changes.

**Why it matters.** No GitHub Actions, GitLab CI or CircleCI configuration is present, so nothing runs automatically when code changes.

**Rationale.** This is an absence. A checkout with no commit cannot prove it is current, so the strongest available claim is that these files do not contain it.

**Evidence**

- Nothing matching this was found in the files that were read. No GitHub Actions, GitLab CI or CircleCI configuration is present, so nothing runs automatically when code changes.

**Recommendation.** Wire the existing tests to run on every push. Tests nobody runs are documentation.

**Claude Code prompt — Implement: No continuous integration configuration**

```text
This was derived from a checkout that is known to be behind the deployed product.
Before changing anything, confirm the absence still holds in the current code.
If it is already there, stop and say so rather than adding a second one.

Add continuous integration to this repository.

Add a workflow that runs on every push and every pull request: install, typecheck, build,
and run the test suite if one exists.

Keep it to one job and one file. Do not add deployment, caching strategies or matrix builds
in this change — a CI config nobody understands is one nobody fixes when it goes red.

Acceptance: the workflow runs on a pull request and fails when a type error or a failing
test is introduced.
```

*Intended outcome: Wire the existing tests to run on every push. Tests nobody runs are documentation.*

#### 2. 20 file(s) contain something shaped like a private credential

**High** · Confidence: Medium

A service-role key, a live secret key or a private key block appears in source. The value is deliberately not reproduced here.

**Why it matters.** A service-role key, a live secret key or a private key block appears in source. The value is deliberately not reproduced here.

**Rationale.** The shape is matched, not the meaning — a placeholder, a comment or a test fixture matches too. It is graded to be checked rather than to be believed.

**Evidence**

- `scripts/clientbot-adversarial.js` — A service-role key, a live secret key or a private key block appears in source. The value is deliberately not reproduced here.
- `src/components/admin/AdminProviderActions.tsx` — A service-role key, a live secret key or a private key block appears in source. The value is deliberately not reproduced here.
- `src/components/admin/ProviderPlanEditor.tsx` — A service-role key, a live secret key or a private key block appears in source. The value is deliberately not reproduced here.
- `src/pages/admin/AdminProviders.tsx` — A service-role key, a live secret key or a private key block appears in source. The value is deliberately not reproduced here.
- `src/pages/admin/AdminUsers.tsx` — A service-role key, a live secret key or a private key block appears in source. The value is deliberately not reproduced here.
- `src/pages/provider/planSelection/ChangePlanModal.tsx` — A service-role key, a live secret key or a private key block appears in source. The value is deliberately not reproduced here.

**Recommendation.** Open each. If any is real, rotate it before anything else on this list: a key in source is a key in every clone and every backup of that repository.

**Claude Code prompt — Implement: 20 file(s) contain something shaped like a private credential**

```text
Audit the credential-shaped strings in this repository.

Files flagged: scripts/clientbot-adversarial.js, src/components/admin/AdminProviderActions.tsx, src/components/admin/ProviderPlanEditor.tsx, src/pages/admin/AdminProviders.tsx, src/pages/admin/AdminUsers.tsx, src/pages/provider/planSelection/ChangePlanModal.tsx

1. For each, determine whether the value is a real credential, a placeholder, a test fixture,
   or a role NAME being compared against rather than a key.
2. Report what each one is. Do not print any real value in your output, and do not commit
   one anywhere.
3. Change nothing in this pass.

If any is a real credential, say so at the top of your report and stop — rotating it is a
human decision and has to happen before any code change, because a key in source is a key in
every clone and every backup of this repository.

Acceptance: every flagged file has a verdict, and the report names no secret values.
```

*Intended outcome: Open each. If any is real, rotate it before anything else on this list: a key in source is a key in every clone and every backup of that repository.*

#### 3. 55 file(s) over 800 lines

**Medium** · Confidence: High

55 files hold 27% of all source lines. The largest is src/pages/provider/ProviderSchedule.tsx at 6,639 lines.

**Why it matters.** 55 files hold 27% of all source lines. The largest is src/pages/provider/ProviderSchedule.tsx at 6,639 lines.

**Rationale.** Line counts are exact. That a long file is a problem is not: length is a signal about how much one person has to hold at once, not a defect in itself.

**Evidence**

- `src/pages/provider/ProviderSchedule.tsx (6639)` — 55 files hold 27% of all source lines. The largest is src/pages/provider/ProviderSchedule.tsx at 6,639 lines.
- `src/pages/provider/ProviderOnboarding.tsx (4277)` — 55 files hold 27% of all source lines. The largest is src/pages/provider/ProviderSchedule.tsx at 6,639 lines.
- `src/pages/ProviderProfilePage.tsx (3259)` — 55 files hold 27% of all source lines. The largest is src/pages/provider/ProviderSchedule.tsx at 6,639 lines.
- `src/components/HelpSupportModal.tsx (2957)` — 55 files hold 27% of all source lines. The largest is src/pages/provider/ProviderSchedule.tsx at 6,639 lines.
- `src/pages/admin/AdminSubscriptions.tsx (2634)` — 55 files hold 27% of all source lines. The largest is src/pages/provider/ProviderSchedule.tsx at 6,639 lines.
- `src/pages/provider/ProviderServices.tsx (2222)` — 55 files hold 27% of all source lines. The largest is src/pages/provider/ProviderSchedule.tsx at 6,639 lines.

**Recommendation.** Not a refactor for its own sake. The question worth asking is whether the largest file is one somebody changes often — a long file nobody touches costs nothing.

#### 4. 3 file(s) write HTML directly or evaluate strings

**Medium** · Confidence: Medium

These are the shapes through which user-supplied text becomes markup or code. Each may be perfectly safe — the question is whether what reaches it is ever user-supplied.

**Why it matters.** These are the shapes through which user-supplied text becomes markup or code. Each may be perfectly safe — the question is whether what reaches it is ever user-supplied.

**Rationale.** The call sites are read directly. Whether the value reaching them can be influenced by a user is a data-flow question this does not trace.

**Evidence**

- `scripts/clientbot-adversarial.js` — These are the shapes through which user-supplied text becomes markup or code. Each may be perfectly safe — the question is whether what reaches it is ever user-supplied.
- `src/components/auth/CaptchaField.tsx` — These are the shapes through which user-supplied text becomes markup or code. Each may be perfectly safe — the question is whether what reaches it is ever user-supplied.
- `src/pages/admin/cms/RichTextEditor.tsx` — These are the shapes through which user-supplied text becomes markup or code. Each may be perfectly safe — the question is whether what reaches it is ever user-supplied.

**Recommendation.** Open each and answer one question: can a person put text into what this renders? If no, it closes in a minute.

**Claude Code prompt — Implement: 3 file(s) write HTML directly or evaluate strings**

```text
Audit the places this application writes HTML directly or evaluates strings.

Sites found: scripts/clientbot-adversarial.js, src/components/auth/CaptchaField.tsx, src/pages/admin/cms/RichTextEditor.tsx

For each one, answer a single question: can text a user supplied reach it?

1. Trace the value backwards to where it originates — a literal, a translation file, a
   database column, a query parameter, a form field.
2. Produce a table of site, origin of the value, and whether a user can influence it.
3. Change nothing in this pass. Report first.

Acceptance: every site is accounted for, and any site reachable by user-supplied text is
listed separately at the top with the path the value takes to get there.
```

*Intended outcome: Open each and answer one question: can a person put text into what this renders? If no, it closes in a minute.*

#### 5. 137 test files

**Informational** · Confidence: High

137 of 1237 source files are tests.

**Why it matters.** 137 of 1237 source files are tests.

**Rationale.** Counted directly.

**Evidence**

- `src/components/account/AuthenticatorAppHelp.test.tsx` — 137 of 1237 source files are tests.
- `src/components/account/TwoFactorSection.help.test.tsx` — 137 of 1237 source files are tests.
- `src/components/admin/activity/ActivityPanel.test.tsx` — 137 of 1237 source files are tests.
- `src/components/admin/AdminUserFinance.utils.test.ts` — 137 of 1237 source files are tests.
- `src/components/admin/cms/CMSPreviewPane.test.tsx` — 137 of 1237 source files are tests.

**Recommendation.** What they cover matters more than how many there are. Worth checking whether the flows that would hurt most are among them.

#### 6. Error capture is present

**Informational** · Confidence: High

6 file(s) define an error boundary and 5 install a global handler.

**Why it matters.** 6 file(s) define an error boundary and 5 install a global handler.

**Rationale.** Read directly from the source.

**Evidence**

- `src/App.tsx` — 6 file(s) define an error boundary and 5 install a global handler.
- `src/components/ErrorBoundary.tsx` — 6 file(s) define an error boundary and 5 install a global handler.
- `src/lib/lazyPage.ts` — 6 file(s) define an error boundary and 5 install a global handler.
- `src/main.tsx` — 6 file(s) define an error boundary and 5 install a global handler.
- `src/pages/admin/AdminErrorLog.tsx` — 6 file(s) define an error boundary and 5 install a global handler.

**Recommendation.** Worth confirming the boundary wraps the whole route tree rather than one branch.

### Limitations

*None recorded.*

## Monetization

**Status** Completed · **Score** 77 / 100

3 findings: 1 high, 2 info.

### Findings

#### 1. 32 money path(s) carry a placeholder marker

**High** · Confidence: High

Code that handles a subscription, a transaction or an amount says in its own words that it is unfinished. This is the strongest available evidence that the flow is not collecting: it is not an inference from absence, it is a note the author left.

**Why it matters.** Code that handles a subscription, a transaction or an amount says in its own words that it is unfinished. This is the strongest available evidence that the flow is not collecting: it is not an inference from absence, it is a note the author left.

**Rationale.** The lines are quoted as found. What the author meant is not something this can confirm — a stale comment on finished code would read the same.

**Evidence**

- `POSCHI_STAKEHOLDER_FUNCTIONAL_AUDIT.md:31  | **High** | 14 | Annual price shown ≠ charged; blocked time bookable; staff data mis-scoped; unread badges dead; provider revenue triple-co` — Code that handles a subscription, a transaction or an amount says in its own words that it is unfinished. This is the strongest available evidence that the flow is not collecting: it is not an inference from absence, it is a note the author left.
- `POSCHI_STAKEHOLDER_FUNCTIONAL_AUDIT.md:52  | **Money: Invoices** | PARTIAL | Real CRUD & Stripe pay, but **hardcoded 8% tax**, `amount` means subtotal-or-total inconsistently, and `Pr` — Code that handles a subscription, a transaction or an amount says in its own words that it is unfinished. This is the strongest available evidence that the flow is not collecting: it is not an inference from absence, it is a note the author left.
- `src/components/admin/ExceptionRadar.tsx:163  placeholder="e.g. known, price ids land with the new processor account"` — Code that handles a subscription, a transaction or an amount says in its own words that it is unfinished. This is the strongest available evidence that the flow is not collecting: it is not an inference from absence, it is a note the author left.
- `src/components/booking/flow/tabs/GiftCardTab.tsx:70  <input type="number" min={10} max={500} placeholder="Enter amount" value={giftCustomAmount} onChange={(e) => { setGiftCustomAmount(e.target.` — Code that handles a subscription, a transaction or an amount says in its own words that it is unfinished. This is the strongest available evidence that the flow is not collecting: it is not an inference from absence, it is a note the author left.
- `src/components/pos/PosReaderModal.tsx:55  placeholder="Custom amount"` — Code that handles a subscription, a transaction or an amount says in its own words that it is unfinished. This is the strongest available evidence that the flow is not collecting: it is not an inference from absence, it is a note the author left.
- `src/components/provider/CollectBalanceModal.TipStep.tsx:136  placeholder="Custom amount"` — Code that handles a subscription, a transaction or an amount says in its own words that it is unfinished. This is the strongest available evidence that the flow is not collecting: it is not an inference from absence, it is a note the author left.

**Recommendation.** Read each one. A transaction written as completed with a zero amount is a record that says a payment happened when none did, and anything counting those is counting nothing.

**Claude Code prompt — Implement: 32 money path(s) carry a placeholder marker**

```text
Inventory every placeholder on this application’s money paths.

Lines flagged: POSCHI_STAKEHOLDER_FUNCTIONAL_AUDIT.md:31  | **High** | 14 | Annual price shown ≠ charged; blocked time bookable; staff data mis-scoped; unread badges dead; provider revenue triple-co | POSCHI_STAKEHOLDER_FUNCTIONAL_AUDIT.md:52  | **Money: Invoices** | PARTIAL | Real CRUD & Stripe pay, but **hardcoded 8% tax**, `amount` means subtotal-or-total inconsistently, and `Pr | src/components/admin/ExceptionRadar.tsx:163  placeholder="e.g. known, price ids land with the new processor account" | src/components/booking/flow/tabs/GiftCardTab.tsx:70  <input type="number" min={10} max={500} placeholder="Enter amount" value={giftCustomAmount} onChange={(e) => { setGiftCustomAmount(e.target. | src/components/pos/PosReaderModal.tsx:55  placeholder="Custom amount" | src/components/provider/CollectBalanceModal.TipStep.tsx:136  placeholder="Custom amount"

Do not implement payments. Establish what is real.

1. For each flagged line, determine what the code actually does today: what is written to
   the database, with what amount and what status, and what a user is told on screen.
2. Find every other path that writes a transaction, a subscription or an amount, and say
   for each whether a payment is involved.
3. Produce a table of path, what it writes, whether money moves, and what a user is told.
4. Change nothing.

Acceptance: the table accounts for every write to a transaction or subscription record, and
names every place a record is written as completed when nothing was collected.
```

*Intended outcome: Read each one. A transaction written as completed with a zero amount is a record that says a payment happened when none did, and anything counting those is counting nothing.*

#### 2. 9 call site(s) would move money

**Informational** · Confidence: High

No processor package is declared, yet calls that move money are present — worth checking what they call.

**Why it matters.** No processor package is declared, yet calls that move money are present — worth checking what they call.

**Rationale.** Read from the manifest and the call sites.

**Evidence**

- `src/components/AutopayManagementCard.tsx:284` — No processor package is declared, yet calls that move money are present — worth checking what they call.
- `supabase/functions/charge-no-show/index.ts:159` — No processor package is declared, yet calls that move money are present — worth checking what they call.
- `supabase/functions/create-booking-deposit/index.ts:179` — No processor package is declared, yet calls that move money are present — worth checking what they call.
- `supabase/functions/create-payment-intent/index.ts:690` — No processor package is declared, yet calls that move money are present — worth checking what they call.
- `supabase/functions/create-spotlight-purchase/index.ts:188` — No processor package is declared, yet calls that move money are present — worth checking what they call.

**Recommendation.** Check that every charge path has a webhook behind it, or the product learns nothing about a payment that fails after the fact.

#### 3. 18 monetization endpoint(s) and page(s)

**Informational** · Confidence: High

/admin/subscriptions, /client/invoices, /client/payments, /guest-checkout/:providerSlug, /guest-checkout/:slug, /images/marketing_page/feature-invoices.webp, /images/marketing_page/feature-phone-invoices.webp, /provider/checkout, /provider/invoices, /provider/invoices/1042, /provider/invoices/:id, /provider/payment-settings, /provider/payments/stripe-connect, /provider/plan, /provider/plan-selection, /staff/invoices, /subscription_items, /subscriptions

**Why it matters.** /admin/subscriptions, /client/invoices, /client/payments, /guest-checkout/:providerSlug, /guest-checkout/:slug, /images/marketing_page/feature-invoices.webp, /images/marketing_page/feature-phone-invoices.webp, /provider/checkout, /provider/invoices, /provider/invoices/1042, /provider/invoices/:id, /provider/payment-settings, /provider/payments/stripe-connect, /provider/plan, /provider/plan-selection, /staff/invoices, /subscription_items, /subscriptions

**Rationale.** Read from route and endpoint literals.

**Evidence**

- /admin/subscriptions, /client/invoices, /client/payments, /guest-checkout/:providerSlug, /guest-checkout/:slug, /images/marketing_page/feature-invoices.webp, /images/marketing_page/feature-phone-invoices.webp, /provider/checkout, /provider/invoices, /provider/invoices/1042, /provider/invoices/:id, /provider/payment-settings, /provider/payments/stripe-connect, /provider/plan, /provider/plan-selection, /staff/invoices, /subscription_items, /subscriptions

**Recommendation.** This is the shape of the business model as the code expresses it. Worth checking it against how the business describes itself.

### Limitations

*None recorded.*

## SEO & link previews

**Status** Completed · **Score** 87 / 100

4 findings: 1 medium, 1 low, 2 info.

### Findings

#### 1. 13 of 222 images have no alt text

**Medium** · Confidence: High

6% of image tags in the source carry no alt attribute. A screen reader announces the file name or nothing at all, and an image is invisible to anything that cannot see it — including a preview card and a search index.

**Why it matters.** 6% of image tags in the source carry no alt attribute. A screen reader announces the file name or nothing at all, and an image is invisible to anything that cannot see it — including a preview card and a search index.

**Rationale.** Counted from the source. A decorative image correctly carries an empty alt, and an empty alt counts as present here — so these are images with no alt attribute at all.

**Evidence**

- 6% of image tags in the source carry no alt attribute. A screen reader announces the file name or nothing at all, and an image is invisible to anything that cannot see it — including a preview card and a search index.

**Recommendation.** Accessibility first, search second. This is the finding on this list most likely to affect a person rather than a crawler.

**Claude Code prompt — Implement: 13 of 222 images have no alt text**

```text
Add alt text to the images in this application.

13 of 222 image tags carry no alt attribute at all.

1. For each, decide whether the image carries meaning or is decorative.
2. Meaningful images get alt text describing what they convey in context — not "image of".
3. Decorative images get alt="" explicitly, so a screen reader skips them rather than
   announcing a file name.
4. Where the image is user-supplied, derive the text from the data that accompanies it and
   fall back to something honest rather than to the file name.

Acceptance: every <img> has an alt attribute; no alt text begins with "image of" or
"picture of"; decorative images have an empty alt rather than a description.
```

*Intended outcome: Accessibility first, search second. This is the finding on this list most likely to affect a person rather than a crawler.*

#### 2. No canonical link

**Low** · Confidence: High · **Requires manual validation**

Without one, the same content reached by two addresses can be treated as two pages.

**Why it matters.** Without one, the same content reached by two addresses can be treated as two pages.

**Rationale.** Read from the entry HTML.

**Evidence**

- `index.html` — Without one, the same content reached by two addresses can be treated as two pages.

**Recommendation.** Only matters once pages are indexable. Defer with the sitemap.

#### 3. Open Graph tags present (9)

**Informational** · Confidence: High

Found: og:site_name, og:title, og:description, og:type, og:url, og:image, og:image:width, og:image:height, og:image:alt. Twitter card: twitter:card, twitter:title, twitter:description, twitter:image.

**Why it matters.** Found: og:site_name, og:title, og:description, og:type, og:url, og:image, og:image:width, og:image:height, og:image:alt. Twitter card: twitter:card, twitter:title, twitter:description, twitter:image.

**Rationale.** Read from the entry HTML.

**Evidence**

- `index.html` — Found: og:site_name, og:title, og:description, og:type, og:url, og:image, og:image:width, og:image:height, og:image:alt. Twitter card: twitter:card, twitter:title, twitter:description, twitter:image.

**Recommendation.** Worth checking one real link in a preview debugger — a tag can be present and empty.

#### 4. Document language is declared as "en"

**Informational** · Confidence: High

Screen readers use this to choose a voice, and it is the one head element this product already gets right.

**Why it matters.** Screen readers use this to choose a voice, and it is the one head element this product already gets right.

**Rationale.** Read from the entry HTML.

**Evidence**

- `index.html` — Screen readers use this to choose a voice, and it is the one head element this product already gets right.

**Recommendation.** Nothing, unless the product becomes multilingual.

### Limitations

*None recorded.*

## Marketplace health

**Status** Completed · **Score** 34 / 100

9 findings: 6 high, 2 medium, 1 info.

### Findings

#### 1. A customer can look at a provider — nothing in the code does this

**High** · Confidence: High · **Requires manual validation**

Choosing needs something to look at.

**Why it matters.** Choosing needs something to look at.

**Rationale.** This is an absence. The strongest available claim is that these files contain no such thing.

**Evidence**

- Nothing matching this was found in the files that were read. Choosing needs something to look at.

**Recommendation.** Decide whether it belongs in the product. Some marketplaces work without it — one where every booking is arranged between two people who already know each other needs no discovery — and that is a business model rather than a gap.

#### 2. Two appointment status vocabularies are live at once

**High** · Confidence: High

Uppercase: PENDING, COMPLETED. Lowercase: completed, cancelled, no_show, pending, confirmed. Any count of completed or cancelled bookings is counting one vocabulary and silently skipping the other, so every rate built on it has the wrong denominator — and the number still looks reasonable, which is what makes it dangerous.

**Why it matters.** Uppercase: PENDING, COMPLETED. Lowercase: completed, cancelled, no_show, pending, confirmed. Any count of completed or cancelled bookings is counting one vocabulary and silently skipping the other, so every rate built on it has the wrong denominator — and the number still looks reasonable, which is what makes it dangerous.

**Rationale.** Both sets of literals are in the source. Which code path writes which is not traced here; that they coexist is enough to make any aggregate suspect.

**Evidence**

- Uppercase: PENDING, COMPLETED. Lowercase: completed, cancelled, no_show, pending, confirmed. Any count of completed or cancelled bookings is counting one vocabulary and silently skipping the other, so every rate built on it has the wrong denominator — and the number still looks reasonable, which is what makes it dangerous.

**Recommendation.** Normalise before measuring anything. A funnel built on top of this would be wrong in a way nobody could see, and fixing it afterwards means rebuilding every number derived from it.

**Claude Code prompt — Implement: Two appointment status vocabularies are live at once**

```text
Normalise the appointment status vocabulary in this application.

Two are live at once. Uppercase: PENDING, COMPLETED. Lowercase: completed, cancelled, no_show, pending, confirmed.

1. Find every place a status is written and every place one is compared or counted.
2. Pick one vocabulary — the lowercase set is more expressive, since it records WHO
   cancelled — and migrate the stored records to it.
3. Make counting code fail loudly on an unrecognised status rather than skipping it. A
   silent skip is how this became invisible.
4. Add a test that a record in the old vocabulary is either migrated or rejected, never
   quietly ignored.

Acceptance: one vocabulary in the source; no aggregate silently drops a record; an
unrecognised status raises rather than returning zero.
```

*Intended outcome: Normalise before measuring anything. A funnel built on top of this would be wrong in a way nobody could see, and fixing it afterwards means rebuilding every number derived from it.*

#### 3. A provider can describe themselves — built, but no screen reaches it

**High** · Confidence: Medium

The API supports this and the router declares no route that would surface it. Without a profile there is nothing for demand to choose between.

**Why it matters.** The API supports this and the router declares no route that would surface it. Without a profile there is nothing for demand to choose between.

**Rationale.** Both sides are read directly. A screen could reach it through a component rather than a route of its own, which this does not trace — worth ten minutes in the app before anything is built.

**Evidence**

- `docs/OPEN-ITEMS.md` — The API supports this and the router declares no route that would surface it. Without a profile there is nothing for demand to choose between.
- `House_of_Style_Business_Model_and_UX_Flows.md` — The API supports this and the router declares no route that would surface it. Without a profile there is nothing for demand to choose between.
- `src/App.tsx` — The API supports this and the router declares no route that would surface it. Without a profile there is nothing for demand to choose between.

**Recommendation.** Confirm whether a screen already uses it. If not, this is the cheapest kind of work there is: the capability exists and needs a way in.

#### 4. A customer can find a provider — built, but no screen reaches it

**High** · Confidence: Medium

The API supports this and the router declares no route that would surface it. Demand that cannot find supply never becomes a booking, and never appears in any funnel as a loss.

**Why it matters.** The API supports this and the router declares no route that would surface it. Demand that cannot find supply never becomes a booking, and never appears in any funnel as a loss.

**Rationale.** Both sides are read directly. A screen could reach it through a component rather than a route of its own, which this does not trace — worth ten minutes in the app before anything is built.

**Evidence**

- `scripts/android-clean-assets.mjs` — The API supports this and the router declares no route that would surface it. Demand that cannot find supply never becomes a booking, and never appears in any funnel as a loss.
- `src/App.tsx` — The API supports this and the router declares no route that would surface it. Demand that cannot find supply never becomes a booking, and never appears in any funnel as a loss.
- `src/components/HeroSection.tsx` — The API supports this and the router declares no route that would surface it. Demand that cannot find supply never becomes a booking, and never appears in any funnel as a loss.

**Recommendation.** Confirm whether a screen already uses it. If not, this is the cheapest kind of work there is: the capability exists and needs a way in.

#### 5. A provider can bring their own customers — built, but no screen reaches it

**High** · Confidence: Medium

The API supports this and the router declares no route that would surface it. The other way a relationship starts, and for some marketplaces the only one.

**Why it matters.** The API supports this and the router declares no route that would surface it. The other way a relationship starts, and for some marketplaces the only one.

**Rationale.** Both sides are read directly. A screen could reach it through a component rather than a route of its own, which this does not trace — worth ten minutes in the app before anything is built.

**Evidence**

- `src/App.tsx` — The API supports this and the router declares no route that would surface it. The other way a relationship starts, and for some marketplaces the only one.
- `src/components/provider/guideMe/guideSteps.ts` — The API supports this and the router declares no route that would surface it. The other way a relationship starts, and for some marketplaces the only one.
- `src/lib/routeMap.json` — The API supports this and the router declares no route that would surface it. The other way a relationship starts, and for some marketplaces the only one.

**Recommendation.** Confirm whether a screen already uses it. If not, this is the cheapest kind of work there is: the capability exists and needs a way in.

#### 6. There is a reason to return between bookings — built, but no screen reaches it

**High** · Confidence: Medium

The API supports this and the router declares no route that would surface it. A marketplace people only open when they need something is one they forget.

**Why it matters.** The API supports this and the router declares no route that would surface it. A marketplace people only open when they need something is one they forget.

**Rationale.** Both sides are read directly. A screen could reach it through a component rather than a route of its own, which this does not trace — worth ten minutes in the app before anything is built.

**Evidence**

- `docs/ops/addon-price-ids.md` — The API supports this and the router declares no route that would surface it. A marketplace people only open when they need something is one they forget.
- `docs/poschi-pain-points.md` — The API supports this and the router declares no route that would surface it. A marketplace people only open when they need something is one they forget.
- `docs/production-migration-checklist.html` — The API supports this and the router declares no route that would surface it. A marketplace people only open when they need something is one they forget.

**Recommendation.** Confirm whether a screen already uses it. If not, this is the cheapest kind of work there is: the capability exists and needs a way in.

#### 7. A booking can be requested — nothing in the code does this

**Medium** · Confidence: High · **Requires manual validation**

The transaction itself.

**Why it matters.** The transaction itself.

**Rationale.** This is an absence. The strongest available claim is that these files contain no such thing.

**Evidence**

- Nothing matching this was found in the files that were read. The transaction itself.

**Recommendation.** Decide whether it belongs in the product. Some marketplaces work without it — one where every booking is arranged between two people who already know each other needs no discovery — and that is a business model rather than a gap.

#### 8. A booking can be cancelled, and by whom is recorded — nothing in the code does this

**Medium** · Confidence: High · **Requires manual validation**

Who cancelled is the difference between a supply problem and a demand one.

**Why it matters.** Who cancelled is the difference between a supply problem and a demand one.

**Rationale.** This is an absence. The strongest available claim is that these files contain no such thing.

**Evidence**

- Nothing matching this was found in the files that were read. Who cancelled is the difference between a supply problem and a demand one.

**Recommendation.** Decide whether it belongs in the product. Some marketplaces work without it — one where every booking is arranged between two people who already know each other needs no discovery — and that is a business model rather than a gap.

#### 9. Liquidity is not a question a repository can answer

**Informational** · Confidence: High

Whether demand finds supply is a ratio of behaviour to behaviour — how many looked, how many found somebody, how many booked. The code shows which of those are possible, never which happen.

**Why it matters.** Whether demand finds supply is a ratio of behaviour to behaviour — how many looked, how many found somebody, how many booked. The code shows which of those are possible, never which happen.

**Rationale.** A statement about this analysis rather than about the product.

**Evidence**

- Whether demand finds supply is a ratio of behaviour to behaviour — how many looked, how many found somebody, how many booked. The code shows which of those are possible, never which happen.

**Recommendation.** The primitives above are the ceiling; usage data is the only thing that says how much of it is being used. Neither is a substitute for the other.

### Limitations

*None recorded.*

## Role journeys

**Status** Completed · **Score** Insufficient evidence

No findings were produced for this section.

### Findings

*No findings were produced. That is a statement about this analyser and these files, not a guarantee that nothing is wrong.*

### Limitations

*None recorded.*

## Competitive gaps

**Status** Completed · **Score** Insufficient evidence

Compared against capabilities common to a web application. 1 finding: 1 medium.

### Findings

#### 1. No licence was found

**Medium** · Confidence: Low · **Requires manual validation**

Without one, the default is that nobody may use it, which is rarely what a published package intends. No sign of it was found in the files that were read. This is a category expectation for a web application, not a claim about any other product.

**Why it matters.** Without one, the default is that nobody may use it, which is rarely what a published package intends. No sign of it was found in the files that were read. This is a category expectation for a web application, not a claim about any other product.

**Rationale.** Products of this kind typically have this. Its absence here is a hypothesis to validate — it may exist under a name this analysis does not recognise, live outside the repository, or be a deliberate choice.

**Evidence**

- Nothing matching this was found in the files that were read. Without one, the default is that nobody may use it, which is rarely what a published package intends. No sign of it was found in the files that were read. This is a category expectation for a web application, not a claim about any other product.

**Recommendation.** Confirm whether this exists. If it does not, decide whether it should — the answer is legitimately no for many products.

### Limitations

- This section compares the repository against capabilities that products of its kind commonly have. It is not a comparison against any named product.
- No external research was performed. Nothing left this machine, and no claim here is about a competitor.

## Compliance

**Status** Completed · **Score** 45 / 100

9 findings: 3 high, 3 medium, 1 low, 2 info.

### Findings

#### 1. A subscription exists; nothing in the code shows the renewal terms being disclosed

**High** · Confidence: Medium · **Requires manual validation**

Subscription handling appears in 304 file(s). Federal law on negative-option billing requires the renewal terms, the price and the cancellation method to be disclosed clearly BEFORE payment, plus express informed consent. Nothing in the source shows that disclosure as a distinct, recorded step.

**Why it matters.** Subscription handling appears in 304 file(s). Federal law on negative-option billing requires the renewal terms, the price and the cancellation method to be disclosed clearly BEFORE payment, plus express informed consent. Nothing in the source shows that disclosure as a distinct, recorded step.

**Rationale.** A disclosure can live in copy on a page this analysis cannot interpret, and consent may be recorded outside the application. This is the shape that attracts the rule, not a finding that the rule is broken.

**Evidence**

- `BRAND_AMBASSADOR_PROGRAM.md` — Subscription handling appears in 304 file(s). Federal law on negative-option billing requires the renewal terms, the price and the cancellation method to be disclosed clearly BEFORE payment, plus express informed consent. Nothing in the source shows that disclosure as a distinct, recorded step.
- `CHANGELOG.md` — Subscription handling appears in 304 file(s). Federal law on negative-option billing requires the renewal terms, the price and the cancellation method to be disclosed clearly BEFORE payment, plus express informed consent. Nothing in the source shows that disclosure as a distinct, recorded step.
- `docs/data-fetching.md` — Subscription handling appears in 304 file(s). Federal law on negative-option billing requires the renewal terms, the price and the cancellation method to be disclosed clearly BEFORE payment, plus express informed consent. Nothing in the source shows that disclosure as a distinct, recorded step.
- `docs/deploy/TWINNOVATORS_POSCHI_DEPLOYMENT_PLAN.md` — Subscription handling appears in 304 file(s). Federal law on negative-option billing requires the renewal terms, the price and the cancellation method to be disclosed clearly BEFORE payment, plus express informed consent. Nothing in the source shows that disclosure as a distinct, recorded step.

**Recommendation.** Have somebody confirm three things: the terms are shown before payment, consent is recorded with a timestamp, and the record can be produced later. If consent is not stored, that is the gap.

**Claude Code prompt — Implement: A subscription exists; nothing in the code shows the renewal terms being disclosed**

```text
Record consent to subscription renewal terms in this application.

Federal law on negative-option billing requires the renewal terms, the price and the
cancellation method to be disclosed before payment, with express informed consent. The
exposure is not usually the disclosure — it is being unable to PROVE it later.

1. Put the terms on the purchase screen itself: what recurs, how much, how often, when the
   first charge lands, and how to stop it. Not behind a link.
2. Require an affirmative action separate from the pay button, and store what was consented
   to: the user, the timestamp, the plan, the price, and a version identifier for the exact
   wording shown.
3. Version the wording so a record can be resolved back to the text that was on screen. A
   consent record pointing at today's copy proves nothing about last year.
4. Send a confirmation after purchase restating the same terms.
5. Make the record queryable by user and date — the moment it is needed, it is needed fast.

Acceptance: no subscription can be created without a stored consent row; the row names a
wording version that still resolves; the confirmation restates the terms; a consent record can
be produced for any subscriber.
```

*Intended outcome: Have somebody confirm three things: the terms are shown before payment, consent is recorded with a timestamp, and the record can be produced later. If consent is not stored, that is the gap.*

#### 2. SMS is sent; consent capture is not visible in the code

**High** · Confidence: Medium · **Requires manual validation**

SMS sending appears in 17 file(s). TCPA liability is per message and statutory, which makes it the most expensive small mistake in this report. Prior express consent must be recorded, and STOP must work.

**Why it matters.** SMS sending appears in 17 file(s). TCPA liability is per message and statutory, which makes it the most expensive small mistake in this report. Prior express consent must be recorded, and STOP must work.

**Rationale.** Consent may be captured in an interface this cannot interpret, or by the SMS provider. The absence of a stored consent record is what would matter.

**Evidence**

- `CONDITIONAL_LAUNCH_VERDICT.md` — SMS sending appears in 17 file(s). TCPA liability is per message and statutory, which makes it the most expensive small mistake in this report. Prior express consent must be recorded, and STOP must work.
- `docs/handoff/PROD_SUPABASE_HANDOFF.md` — SMS sending appears in 17 file(s). TCPA liability is per message and statutory, which makes it the most expensive small mistake in this report. Prior express consent must be recorded, and STOP must work.
- `docs/OPEN-ITEMS.md` — SMS sending appears in 17 file(s). TCPA liability is per message and statutory, which makes it the most expensive small mistake in this report. Prior express consent must be recorded, and STOP must work.
- `docs/production-migration-checklist.html` — SMS sending appears in 17 file(s). TCPA liability is per message and statutory, which makes it the most expensive small mistake in this report. Prior express consent must be recorded, and STOP must work.

**Recommendation.** Confirm that consent is stored per number with a timestamp and the wording shown, and that STOP is honoured automatically.

**Claude Code prompt — Implement: SMS is sent; consent capture is not visible in the code**

```text
Record SMS consent in this application.

TCPA damages are statutory and per message, which makes this the most expensive small mistake
available here.

1. Capture consent for SMS separately from email. A single "notify me" checkbox does not
   carry.
2. Store the number, the timestamp, the exact wording shown, and where it was given.
3. Handle STOP, UNSTOP and HELP, and treat STOP as immediate and permanent until the person
   opts in again.
4. Check consent at send time, per number, and refuse the send rather than filtering later.
5. Keep the consent record for as long as the number could be messaged, and make it
   retrievable per number.

Acceptance: no SMS sends to a number with no consent row; STOP suppresses within seconds and
survives a redeploy; the wording shown at opt-in can be produced for any number; email consent
alone never enables SMS.
```

*Intended outcome: Confirm that consent is stored per number with a timestamp and the wording shown, and that STOP is honoured automatically.*

#### 3. Providers are paid for work arranged by the platform

**High** · Confidence: Low

This is a marketplace where providers deliver services to clients the platform introduced. Two federal exposures follow and neither is visible in code: whether providers are correctly classified as independent contractors, and whether payments to them require information reporting. The more the platform controls pricing, scheduling and standards, the weaker the contractor position becomes. Payout handling appears in 108 file(s).

**Why it matters.** This is a marketplace where providers deliver services to clients the platform introduced. Two federal exposures follow and neither is visible in code: whether providers are correctly classified as independent contractors, and whether payments to them require information reporting. The more the platform controls pricing, scheduling and standards, the weaker the contractor position becomes. Payout handling appears in 108 file(s).

**Rationale.** Classification turns on how the business actually operates, not on what the code does. No repository can answer it. It is here because the cost of getting it wrong is the largest single number in this report.

**Evidence**

- `BRAND_AMBASSADOR_PROGRAM.md` — This is a marketplace where providers deliver services to clients the platform introduced. Two federal exposures follow and neither is visible in code: whether providers are correctly classified as independent contractors, and whether payments to them require information reporting. The more the platform controls pricing, scheduling and standards, the weaker the contractor position becomes. Payout handling appears in 108 file(s).
- `CONDITIONAL_LAUNCH_VERDICT.md` — This is a marketplace where providers deliver services to clients the platform introduced. Two federal exposures follow and neither is visible in code: whether providers are correctly classified as independent contractors, and whether payments to them require information reporting. The more the platform controls pricing, scheduling and standards, the weaker the contractor position becomes. Payout handling appears in 108 file(s).
- `docs/deploy/TWINNOVATORS_POSCHI_DEPLOYMENT_PLAN.md` — This is a marketplace where providers deliver services to clients the platform introduced. Two federal exposures follow and neither is visible in code: whether providers are correctly classified as independent contractors, and whether payments to them require information reporting. The more the platform controls pricing, scheduling and standards, the weaker the contractor position becomes. Payout handling appears in 108 file(s).
- `docs/flowagent-access-strategy.md` — This is a marketplace where providers deliver services to clients the platform introduced. Two federal exposures follow and neither is visible in code: whether providers are correctly classified as independent contractors, and whether payments to them require information reporting. The more the platform controls pricing, scheduling and standards, the weaker the contractor position becomes. Payout handling appears in 108 file(s).

**Recommendation.** Take this one to counsel before the platform sets prices, mandates availability or enforces service standards — each of those moves the answer.

#### 4. A cancellation path exists — confirm it is as easy as signing up

**Medium** · Confidence: High

Cancellation appears in 167 file(s). The rule is not that cancellation exists but that it is at least as simple as enrolment: same channel, no retention maze, no phone-only exit for something bought in an app.

**Why it matters.** Cancellation appears in 167 file(s). The rule is not that cancellation exists but that it is at least as simple as enrolment: same channel, no retention maze, no phone-only exit for something bought in an app.

**Rationale.** The endpoint is in the code. How many steps a person actually walks through is a property of the interface, not of the endpoint.

**Evidence**

- `CHANGELOG.md` — Cancellation appears in 167 file(s). The rule is not that cancellation exists but that it is at least as simple as enrolment: same channel, no retention maze, no phone-only exit for something bought in an app.
- `docs/BETA_TESTING.md` — Cancellation appears in 167 file(s). The rule is not that cancellation exists but that it is at least as simple as enrolment: same channel, no retention maze, no phone-only exit for something bought in an app.
- `docs/ops/payments-rollback.md` — Cancellation appears in 167 file(s). The rule is not that cancellation exists but that it is at least as simple as enrolment: same channel, no retention maze, no phone-only exit for something bought in an app.
- `docs/poschi-pain-points.md` — Cancellation appears in 167 file(s). The rule is not that cancellation exists but that it is at least as simple as enrolment: same channel, no retention maze, no phone-only exit for something bought in an app.

**Recommendation.** Count the clicks from signed-in to cancelled and compare with the clicks to subscribe. If cancelling is longer, that is the finding, and it is a design change rather than a legal one.

**Claude Code prompt — Implement: A cancellation path exists — confirm it is as easy as signing up**

```text
Make subscription cancellation as simple as subscribing in this application.

The rule is symmetry: something bought in two clicks in an app may not take a phone call to
stop.

1. Count the steps from signed-in to cancelled today, and the steps from signed-in to
   subscribed. Write both numbers in your summary before changing anything.
2. Put cancellation where a person will look — the subscription screen itself — and reachable
   in the same number of steps as signing up.
3. One confirmation is acceptable. A retention offer that must be declined before proceeding
   is the pattern being legislated against; if one exists, it must be skippable in a single
   action.
4. Confirm by email, and state the date access actually ends.
5. Record who cancelled and when.

Acceptance: cancelling takes no more steps than subscribing; no screen in the path requires
declining an offer to continue; the confirmation names the end date; the action is logged.
```

*Intended outcome: Count the clicks from signed-in to cancelled and compare with the clicks to subscribe. If cancelling is longer, that is the finding, and it is a design change rather than a legal one.*

#### 5. No self-serve data export or account deletion appears in the code

**Medium** · Confidence: Medium · **Requires manual validation**

State privacy laws give consumers rights to access and delete their data, with deadlines. Handling those by hand is viable at small scale and becomes the thing that misses a deadline. A styling product also holds unusually personal material — photographs, measurements, notes about a person's body.

**Why it matters.** State privacy laws give consumers rights to access and delete their data, with deadlines. Handling those by hand is viable at small scale and becomes the thing that misses a deadline. A styling product also holds unusually personal material — photographs, measurements, notes about a person's body.

**Rationale.** Absence in these files. A request handled through support would not appear in the source, and at current scale that may be entirely adequate.

**Evidence**

- Nothing matching this was found in the files that were read. State privacy laws give consumers rights to access and delete their data, with deadlines. Handling those by hand is viable at small scale and becomes the thing that misses a deadline. A styling product also holds unusually personal material — photographs, measurements, notes about a person's body.

**Recommendation.** Decide who receives a deletion request today and how long it takes. If the answer is "nobody has had one", write the runbook before the first arrives.

**Claude Code prompt — Implement: No self-serve data export or account deletion appears in the code**

```text
Add self-serve data export and account deletion to this application.

A styling product holds unusually personal material — photographs, measurements, and notes one
person wrote about another's body. Both rights below are harder here than in most products
because of that second category.

1. Export: produce everything associated with the requester in a portable format, including
   appointments, lookbooks, uploads and notes they wrote.
2. Deletion: delete or irreversibly anonymise, and decide explicitly what happens to records
   that are not solely theirs — a stylist's note about a client belongs to a relationship, and
   a booking is also a business record with retention duties.
3. Do not delete what you are required to keep. Financial records have their own retention;
   anonymise them instead and say so.
4. Confirm both by email, and record the request, who made it and when it completed.
5. Rate-limit and re-authenticate both. An export endpoint is an exfiltration endpoint if it
   is not.

Acceptance: a user can request both without contacting support; export contains every category
the data model holds for them; deletion leaves no personal identifier outside records with a
stated retention reason; both are logged with timestamps.
```

*Intended outcome: Decide who receives a deletion request today and how long it takes. If the answer is "nobody has had one", write the runbook before the first arrives.*

#### 6. No terms of service appear in the code

**Medium** · Confidence: Medium · **Requires manual validation**

Terms are what limit liability, set the cancellation and refund rules, and say who is responsible when a service goes wrong between two people the platform introduced. Without them, the default answers are the ones a court supplies.

**Why it matters.** Terms are what limit liability, set the cancellation and refund rules, and say who is responsible when a service goes wrong between two people the platform introduced. Without them, the default answers are the ones a court supplies.

**Rationale.** Absence in these files. Terms served as a static page outside the application would not appear here.

**Evidence**

- Nothing matching this was found in the files that were read. Terms are what limit liability, set the cancellation and refund rules, and say who is responsible when a service goes wrong between two people the platform introduced. Without them, the default answers are the ones a court supplies.

**Recommendation.** Confirm terms exist and that acceptance is recorded per user with a version and a timestamp. Acceptance nobody can produce later is acceptance that did not happen.

**Claude Code prompt — Implement: No terms of service appear in the code**

```text
Add versioned terms of service acceptance to this application.

1. Serve the terms inside the product, at a stable path.
2. Record acceptance per user: the version, the timestamp and the method. Acceptance nobody
   can produce later did not happen.
3. Version the document. When the terms change materially, require re-acceptance rather than
   assuming the original covers it.
4. Block the first meaningful action until accepted, not the whole account.
5. Make the acceptance record queryable by user and version.

Acceptance: no user can book without an acceptance row; the row names a version that still
resolves to text; publishing a new material version prompts re-acceptance; acceptance can be
produced for any user.
```

*Intended outcome: Confirm terms exist and that acceptance is recorded per user with a version and a timestamp. Acceptance nobody can produce later is acceptance that did not happen.*

#### 7. A privacy notice exists in the product

**Low** · Confidence: High

A privacy surface is present. What it SAYS is the part that matters: a notice that describes practices the product does not follow is itself an FTC Act deception exposure, and it must name the categories collected and the rights available.

**Why it matters.** A privacy surface is present. What it SAYS is the part that matters: a notice that describes practices the product does not follow is itself an FTC Act deception exposure, and it must name the categories collected and the rights available.

**Rationale.** Read from the files. Whether the text matches actual practice is not something code can check, and that mismatch is the usual cause of enforcement.

**Evidence**

- `src/content/legal/privacyThirdParties.tsx` — A privacy surface is present. What it SAYS is the part that matters: a notice that describes practices the product does not follow is itself an FTC Act deception exposure, and it must name the categories collected and the rights available.

**Recommendation.** Have somebody read the notice beside the data model and confirm every category the product stores is described, including anything a stylist records about a client.

#### 8. Email is sent and an unsubscribe mechanism appears in the code

**Informational** · Confidence: Medium

Both sending and opt-out appear in the source. CAN-SPAM also requires a physical postal address in commercial mail and that opt-outs are honoured within ten business days — neither is visible from code alone.

**Why it matters.** Both sending and opt-out appear in the source. CAN-SPAM also requires a physical postal address in commercial mail and that opt-outs are honoured within ten business days — neither is visible from code alone.

**Rationale.** Most mail providers inject an unsubscribe header, so absence here does not mean absence in the delivered mail. Whether transactional and marketing mail are separated is also not visible from code.

**Evidence**

- `BRAND_AMBASSADOR_PROGRAM.md` — Both sending and opt-out appear in the source. CAN-SPAM also requires a physical postal address in commercial mail and that opt-outs are honoured within ten business days — neither is visible from code alone.
- `CONDITIONAL_LAUNCH_VERDICT.md` — Both sending and opt-out appear in the source. CAN-SPAM also requires a physical postal address in commercial mail and that opt-outs are honoured within ten business days — neither is visible from code alone.
- `docs/deploy/TWINNOVATORS_POSCHI_DEPLOYMENT_PLAN.md` — Both sending and opt-out appear in the source. CAN-SPAM also requires a physical postal address in commercial mail and that opt-outs are honoured within ten business days — neither is visible from code alone.
- `docs/handoff/PROD_SUPABASE_HANDOFF.md` — Both sending and opt-out appear in the source. CAN-SPAM also requires a physical postal address in commercial mail and that opt-outs are honoured within ten business days — neither is visible from code alone.

**Recommendation.** Send one of each kind of mail to yourself and read the footer. That settles it faster than any amount of reading the source.

**Claude Code prompt — Implement: Email is sent and an unsubscribe mechanism appears in the code**

```text
Add a compliant unsubscribe path to the email this application sends.

1. Separate transactional mail from commercial mail in code. An appointment reminder and a
   promotion are different categories with different rules, and mixing them makes the stricter
   rule apply to both.
2. Put a working unsubscribe link in every commercial message, honoured without requiring a
   login and without asking why.
3. Include a physical postal address in commercial mail. This is required and is the part
   most often missed.
4. Honour an opt-out immediately in the product, and well inside ten business days in any
   downstream system.
5. Suppress at send time by checking the current preference, not by filtering the list when
   it is built — lists go stale between build and send.

Acceptance: a commercial send to an opted-out address is refused at send time; the unsubscribe
link works signed out; every commercial template carries a postal address; transactional mail
is unaffected by a marketing opt-out.
```

*Intended outcome: Send one of each kind of mail to yourself and read the footer. That settles it faster than any amount of reading the source.*

#### 9. Age or date of birth appears in signup

**Informational** · Confidence: Medium

An age signal exists in the code. What it is used for — refusing signup, or only being stored — is the question.

**Why it matters.** An age signal exists in the code. What it is used for — refusing signup, or only being stored — is the question.

**Rationale.** Read from the files. Whether minors actually use the product is a business fact, and it decides whether this matters at all.

**Evidence**

- `docs/OPEN-ITEMS.md` — An age signal exists in the code. What it is used for — refusing signup, or only being stored — is the question.
- `SECTION_61_DELIVERABLES.md` — An age signal exists in the code. What it is used for — refusing signup, or only being stored — is the question.
- `src/components/DateOfBirthBanner.tsx` — An age signal exists in the code. What it is used for — refusing signup, or only being stored — is the question.
- `src/components/payment-processors/ProcessorSettingsPanel.tsx` — An age signal exists in the code. What it is used for — refusing signup, or only being stored — is the question.

**Recommendation.** Decide the minimum age and state it in the terms, then enforce it at signup. If minors are intended users, this needs counsel rather than a checkbox.

**Claude Code prompt — Implement: Age or date of birth appears in signup**

```text
Add an age gate to signup in this application.

1. Collect date of birth at signup, not a checkbox claiming adulthood — a checkbox tells you
   nothing and demonstrates nothing later.
2. Refuse signup below the minimum age stated in the terms, and say which age that is.
3. Store the date, not a derived boolean, so the rule can change without re-asking everybody.
4. Do not collect anything else from somebody who fails the check, and do not keep a record
   beyond what is needed to enforce a retry limit.
5. State the minimum age in the terms and the privacy notice, and keep all three consistent.

Acceptance: signup below the minimum is refused; no account or profile row is created for a
refused attempt; the terms, the notice and the code state the same age.
```

*Intended outcome: Decide the minimum age and state it in the terms, then enforce it at signup. If minors are intended users, this needs counsel rather than a checkbox.*

### Limitations

- This assessment is a product and engineering triage, not legal advice or a compliance certification.

## Security QA

**Status** Completed · **Score** 96 / 100

2 findings: 1 low, 1 info.

### Findings

#### 1. A service-role key is compared with ordinary string equality

**Low** · Confidence: High

In principle a bearer token could be recovered a byte at a time. Over public internet latency this is not a practical attack today.

**Why it matters.** In principle a bearer token could be recovered a byte at a time. Over public internet latency this is not a practical attack today.

**Rationale.** It is a small change and it removes a class of bug rather than an instance. The same file already does the harder part correctly: it falls through to a real provider/staff/admin authorisation check rather than treating the key as the only gate.

What argues the severity down: Not remotely exploitable in any practical sense over a network, and the function performs a full authorisation check besides. Graded low deliberately.

**Evidence**

- `supabase/functions/backfill-zombie-trials/index.ts` — The caller can submit many requests and measure response timing precisely enough to separate byte-by-byte differences over the network.
- `supabase/functions/sync-from-google-calendar/index.ts` — The caller can submit many requests and measure response timing precisely enough to separate byte-by-byte differences over the network.
- supabase/functions/backfill-zombie-trials/index.ts compares a bearer token to SUPABASE_SERVICE_ROLE_KEY with ===.
- supabase/functions/sync-from-google-calendar/index.ts compares a bearer token to SUPABASE_SERVICE_ROLE_KEY with ===.

**Recommendation.** Compare with a timing-safe equality over fixed-length digests of both values.

**Limitations**

- Mapped to CWE-208.
- OWASP ASVS 5.0 V11.3 (constant-time comparison of secrets).

**Claude Code prompt — Implement: A service-role key is compared with ordinary string equality**

```text
Implement remediation for POSCHI-SEC-002: a service-role key is compared with ordinary
string equality.

Scope:
- supabase/functions/backfill-zombie-trials/index.ts
- supabase/functions/sync-from-google-calendar/index.ts

Objective:
- Compare the presented bearer token to the expected secret in constant time.

Constraints:
- Do not modify unrelated functionality.
- Do not change the surrounding authorisation logic, which is correct.
- Do not log secrets, tokens, PII, or raw request bodies.
- Do not deploy or rotate credentials.

Implementation requirements:
- Hash both values to a fixed length, then compare with a timing-safe equality.
- An empty or missing bearer must still fail closed.

Tests:
- Positive: the correct key is still accepted.
- Negative: an empty bearer, a wrong key and a prefix of the correct key are rejected.
- Regression: the provider/staff/admin authorisation path is unchanged.

Acceptance criteria:
- No === comparison against a secret remains in the named files.

Deliverables:
- Code changes
- Tests
- Brief implementation note
- Rollback note
```

*Intended outcome: The comparison no longer short-circuits on the first differing byte; the existing authorisation tests still pass.*

#### 2. Tables with row-level security enabled and no policy in the migration set

**Informational** · Confidence: Medium · **Requires manual validation**

Row-level security with no policy denies every request that is not service-role. That is fail-closed and therefore safe by default — these tables are reachable only from server-side code holding the service key.

**Why it matters.** Row-level security with no policy denies every request that is not service-role. That is fail-closed and therefore safe by default — these tables are reachable only from server-side code holding the service key.

**Rationale.** It is listed so that adding a policy to one of these later is a deliberate act rather than an unnoticed widening. The risk is not today; it is the first policy written against one of these without the author realising nothing else guards it.

What argues the severity down: Fail-closed by construction. This is not a vulnerability and is graded informational for that reason.

**Evidence**

- `table appointment_pay_tokens` — None. This is an observation about the schema as the migrations define it.
- `table cron_http_log` — None. This is an observation about the schema as the migrations define it.
- `table cron_job_last_run` — None. This is an observation about the schema as the migrations define it.
- `table email_change_requests` — None. This is an observation about the schema as the migrations define it.
- `table email_opt_outs` — None. This is an observation about the schema as the migrations define it.
- `table pos_order_pay_tokens` — None. This is an observation about the schema as the migrations define it.
- `table rate_limit_bans` — None. This is an observation about the schema as the migrations define it.
- `table rate_limit_rules` — None. This is an observation about the schema as the migrations define it.
- `table rate_limits` — None. This is an observation about the schema as the migrations define it.
- `table spotlight_event_log` — None. This is an observation about the schema as the migrations define it.
- `table staff_locations` — None. This is an observation about the schema as the migrations define it.
- 156 tables created across 491 migrations.
- 156 have row-level security enabled.
- 11 have no CREATE POLICY in the migration set: appointment_pay_tokens, cron_http_log, cron_job_last_run, email_change_requests, email_opt_outs, pos_order_pay_tokens, rate_limit_bans, rate_limit_rules, rate_limits, spotlight_event_log, staff_locations.

**Recommendation.** No change required. Record which of these are intended to be service-role only, so a future policy on one of them is reviewed as a change of posture.

**Limitations**

- What must be verified outside the repository:
- Whether each listed table is intended to be reachable only by server-side code.
- Whether any policy exists in the deployed database that is not in the migration set,
  which would mean the deployed posture differs from what these files describe.

Owner role: the engineer who owns the data model, with a security reviewer.

Questions to answer:
- For each table listed, which roles are supposed to read it, and which to write it?
- Has any policy been applied directly to production outside a migration?

Expected evidence: a pg_policies listing from the deployed database, compared against
this list.

Safe next step: run that comparison in a non-production environment first. No code
change should be made from this finding alone.

### Limitations

- supabase/config.toml could not be read, so which edge functions are reachable without a Supabase JWT is unknown. Every finding that would depend on it has been withheld rather than guessed.
- This pass reads files. It made no request to any host, ran no exploit, and tested no deployed endpoint, so nothing here establishes how the running system behaves.
- Deployed database policies, cloud IAM, WAF, CDN and CORS configuration are not represented in the repository and were not assessed.
- Whether any credential-shaped string is live cannot be determined from source.
- Dependency vulnerability status was not assessed: it requires an advisory database this pass does not consult.

---

## Appendix

### Methodology

- Every file was read inside a boundary anchored to the chosen folder. Paths resolving outside it, including through symlinks, were refused.
- Environment files were never opened, so their values could not reach this report.
- Nothing was executed: no install, no build, no script, no test.
- 1859 files were read; 182 were skipped.
- Findings are ordered by severity and then by confidence. A finding marked "requires manual validation" rests on something static analysis cannot settle.

### Finding index

| Severity | Confidence | Section | Finding |
| --- | --- | --- | --- |
| Medium | High | Error log & reports | Catch blocks that discard the error they caught |
| Low | High | Error log & reports | Console logging appears throughout the production source |
| Low | Medium | Error log & reports | No structured logging library was found |
| Medium | High | Product intel | No README explains what this product is |
| High | High | Engineering quality | No continuous integration configuration |
| High | Medium | Engineering quality | 20 file(s) contain something shaped like a private credential |
| Medium | High | Engineering quality | 55 file(s) over 800 lines |
| Medium | Medium | Engineering quality | 3 file(s) write HTML directly or evaluate strings |
| Informational | High | Engineering quality | 137 test files |
| Informational | High | Engineering quality | Error capture is present |
| High | High | Monetization | 32 money path(s) carry a placeholder marker |
| Informational | High | Monetization | 9 call site(s) would move money |
| Informational | High | Monetization | 18 monetization endpoint(s) and page(s) |
| Medium | High | SEO & link previews | 13 of 222 images have no alt text |
| Low | High | SEO & link previews | No canonical link |
| Informational | High | SEO & link previews | Open Graph tags present (9) |
| Informational | High | SEO & link previews | Document language is declared as "en" |
| High | High | Marketplace health | A customer can look at a provider — nothing in the code does this |
| High | High | Marketplace health | Two appointment status vocabularies are live at once |
| High | Medium | Marketplace health | A provider can describe themselves — built, but no screen reaches it |
| High | Medium | Marketplace health | A customer can find a provider — built, but no screen reaches it |
| High | Medium | Marketplace health | A provider can bring their own customers — built, but no screen reaches it |
| High | Medium | Marketplace health | There is a reason to return between bookings — built, but no screen reaches it |
| Medium | High | Marketplace health | A booking can be requested — nothing in the code does this |
| Medium | High | Marketplace health | A booking can be cancelled, and by whom is recorded — nothing in the code does this |
| Informational | High | Marketplace health | Liquidity is not a question a repository can answer |
| Medium | Low | Competitive gaps | No licence was found |
| High | Medium | Compliance | A subscription exists; nothing in the code shows the renewal terms being disclosed |
| High | Medium | Compliance | SMS is sent; consent capture is not visible in the code |
| High | Low | Compliance | Providers are paid for work arranged by the platform |
| Medium | High | Compliance | A cancellation path exists — confirm it is as easy as signing up |
| Medium | Medium | Compliance | No self-serve data export or account deletion appears in the code |
| Medium | Medium | Compliance | No terms of service appear in the code |
| Low | High | Compliance | A privacy notice exists in the product |
| Informational | Medium | Compliance | Email is sent and an unsubscribe mechanism appears in the code |
| Informational | Medium | Compliance | Age or date of birth appears in signup |
| Low | High | Security QA | A service-role key is compared with ordinary string equality |
| Informational | Medium | Security QA | Tables with row-level security enabled and no policy in the migration set |

*Report content hash (sha256, first 16): 7fc03b666f3a9f0d*
