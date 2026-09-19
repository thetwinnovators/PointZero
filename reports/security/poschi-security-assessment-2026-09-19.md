# POSCHI Local Codebase Security Assessment

**Assessment date** 2026-09-19  
**Repository** `C:\Users\JenoU\Desktop\POSCHI`  
**Revision** not a git checkout — no commit to pin this to  
**Classification** Internal / Confidential  
**Assessment type** Authorized static source and configuration review  
**Prepared by** FlowAgent

**Scope.** Application source, edge functions, database migrations and row-level security policies, Supabase project configuration, environment-variable usage, documentation and deployment scripts, in the local checkout named above.

**Not in scope.** No exploit was attempted. No request was made to any host. No port scan, credential test, destructive test or production request was performed, and no external communication was sent. Deployed infrastructure, cloud IAM, CDN, WAF and the live database were not assessed, because none of them are represented in the repository.

---

## Executive summary

**Overall posture: Material improvement needed.**

**Findings by severity.** Critical: 0 · High: 1 · Medium: 0 · Low: 1 · Informational: 1

**Top risks.**
- **POSCHI-SEC-001** (High) — Public edge function performs privileged writes with no check on the caller
- **POSCHI-SEC-002** (Low) — A service-role key is compared with ordinary string equality
- **POSCHI-SEC-003** (Informational) — Tables with row-level security enabled and no policy in the migration set

**Immediate actions.**
- 1. Validate the sender before any write. Twilio signs each request with X-Twilio-Signature, an HMAC-SHA1 over the full URL and the sorted POST body keyed on the account auth token; compare with a timing-safe equality and reject on mismatch. Keep returning 200 only for requests that verified.
- 2. Compare with a timing-safe equality over fixed-length digests of both values.
- 3. No change required. Record which of these are intended to be service-role only, so a future policy on one of them is reviewed as a change of posture.

**Does any possible secret exposure need urgent manual review?** No. No string with the length and character mix of live key material was found outside test fixtures.

**Important limitation.** Every statement here is about files. Nothing in this document establishes how the deployed system behaves.

## Architecture and attack surface

Only what the repository evidences.

- **Client/server boundary.** A Vite single-page application calling Supabase directly, with privileged work in Supabase edge functions.
- **Data store and access model.** PostgreSQL through Supabase, with row-level security as the primary authorization control and a service-role key used by server-side functions to bypass it deliberately.
- **Trust boundaries.** Browser to Supabase gateway; gateway to edge function; edge function to database as service-role; external senders (payment and messaging providers) to public edge functions.
- **Sensitive data categories seen in schema and code.** Profiles and contact details, appointments, messages, intake form submissions, uploaded media, payments, invoices, payouts and disputes.
- **Privileged surfaces.** Admin routes in the application, and edge functions holding the service-role key.

**Files read by this pass:** 1779 source files of 1779 present, plus supabase/config.toml, 46 documentation and script files, for the secret scan.

## Findings register

| ID | Severity | Confidence | Title | Component | CWE | ASVS | Disposition |
| --- | --- | --- | --- | --- | --- | --- | --- |
| POSCHI-SEC-001 | High | Confirmed | Public edge function performs privileged writes with no check on the caller | `supabase/functions/twilio-sms-webhook/index.ts` | CWE-306 | V13.2 (webhook and callback authentication) | Engineering change |
| POSCHI-SEC-002 | Low | Confirmed | A service-role key is compared with ordinary string equality | `supabase/functions/backfill-zombie-trials/index.ts` +1 | CWE-208 | V11.3 (constant-time comparison of secrets) | Engineering change |
| POSCHI-SEC-003 | Informational | High | Tables with row-level security enabled and no policy in the migration set | `table appointment_pay_tokens` +10 | — | — | Owner verification |

## Detailed findings

### POSCHI-SEC-001 — Public edge function performs privileged writes with no check on the caller

**Severity** High · **Confidence** Confirmed · **Category** Authentication / webhook trust · **CWE-306** · **OWASP ASVS 5.0 V13.2 (webhook and callback authentication)**

**Affected**
- `supabase/functions/twilio-sms-webhook/index.ts`

**Preconditions.** The function URL is reachable, which it is by design — it is declared `verify_jwt = false` so an external sender without a Supabase JWT can call it.

**Impact.** A request that nobody authenticated is processed by a client built on SUPABASE_SERVICE_ROLE_KEY, which bypasses row-level security. Writes made this way are indistinguishable in the database from writes the real sender made.

**Evidence observed locally**
- supabase/config.toml declares 5 function(s) with verify_jwt = false.
- supabase/functions/twilio-sms-webhook/index.ts constructs a service-role client and contains no signature, HMAC or caller check.

**What argues the severity down.** The handler acts only on a row matched by twilio_message_sid and returns 200 without writing when no row matches, so an attacker needs a message SID they cannot derive. That bounds the blast radius and is why this is graded high rather than critical — but it is a capability check, not authentication, and it does not bound the notification writes to a provider once one SID is known.

**Why it matters.** Every other public receiver in this codebase verifies its sender — Stripe and Square by HMAC, PayPal against its verify-webhook-signature endpoint. The gap is not a missing convention, it is one endpoint outside a convention the team already follows, which is the kind that survives review because the category looks covered.

**Remediation.** Validate the sender before any write. Twilio signs each request with X-Twilio-Signature, an HMAC-SHA1 over the full URL and the sorted POST body keyed on the account auth token; compare with a timing-safe equality and reject on mismatch. Keep returning 200 only for requests that verified.

**Verification / acceptance.** A request with no signature, and one with a signature computed over a different body, are both rejected without touching the database. A correctly signed request still updates sms_log exactly as it does today.

**Approval required before implementation:** Yes

#### Claude Code Implementation Prompt

```
Implement remediation for POSCHI-SEC-001: public edge function performs privileged
writes with no check on the caller.

Scope:
- supabase/functions/twilio-sms-webhook/index.ts
- supabase/functions/_shared/ (add a verification helper if one does not exist)

Objective:
- Establish that the request came from the expected external sender before any
  database write occurs.

Constraints:
- Do not modify unrelated functionality.
- Do not log secrets, tokens, PII, payment data, or raw request bodies.
- Preserve backwards compatibility: a correctly signed request must behave exactly
  as it does today, including returning 200 on an unknown message SID.
- Do not deploy, rotate credentials, contact vendors, or change production settings.
- Do not change verify_jwt in supabase/config.toml. The file explains why these
  functions are declared public; the fix belongs in the handler, not the gateway.
- Stop and request clarification if the signing secret is not represented in the
  repository as an environment variable.

Implementation requirements:
- Read the signature header the sender actually sends (for Twilio, X-Twilio-Signature).
- Recompute the expected value over the exact bytes received, before parsing.
- Compare with a timing-safe equality, never ===.
- Reject with 403 and no body detail when verification fails.
- Refuse to process at all when the signing secret is unset, matching the pattern
  stripe-webhooks already uses for STRIPE_WEBHOOK_SECRET.
- Log a rejection as a counter or an event name only. Never the header, the body,
  the computed digest, or the phone number.

Tests:
- Positive: a correctly signed request updates sms_log as before.
- Negative: an unsigned request is rejected and writes nothing.
- Negative: a signature computed over a different body is rejected.
- Negative: with the secret unset, the function refuses rather than accepting.
- Regression: an unknown message SID still returns 200 and writes nothing.

Acceptance criteria:
- No database call is reachable before verification succeeds.
- No test asserts on a real credential value.

Deliverables:
- Code changes
- Tests
- Brief implementation note
- Security verification evidence
- Rollback note: the change is additive; reverting the handler restores current
  behaviour without a migration.
```

### POSCHI-SEC-002 — A service-role key is compared with ordinary string equality

**Severity** Low · **Confidence** Confirmed · **Category** Cryptography / secret handling · **CWE-208** · **OWASP ASVS 5.0 V11.3 (constant-time comparison of secrets)**

**Affected**
- `supabase/functions/backfill-zombie-trials/index.ts`
- `supabase/functions/sync-from-google-calendar/index.ts`

**Preconditions.** The caller can submit many requests and measure response timing precisely enough to separate byte-by-byte differences over the network.

**Impact.** In principle a bearer token could be recovered a byte at a time. Over public internet latency this is not a practical attack today.

**Evidence observed locally**
- supabase/functions/backfill-zombie-trials/index.ts compares a bearer token to SUPABASE_SERVICE_ROLE_KEY with ===.
- supabase/functions/sync-from-google-calendar/index.ts compares a bearer token to SUPABASE_SERVICE_ROLE_KEY with ===.

**What argues the severity down.** Not remotely exploitable in any practical sense over a network, and the function performs a full authorisation check besides. Graded low deliberately.

**Why it matters.** It is a small change and it removes a class of bug rather than an instance. The same file already does the harder part correctly: it falls through to a real provider/staff/admin authorisation check rather than treating the key as the only gate.

**Remediation.** Compare with a timing-safe equality over fixed-length digests of both values.

**Verification / acceptance.** The comparison no longer short-circuits on the first differing byte; the existing authorisation tests still pass.

**Approval required before implementation:** No

#### Claude Code Implementation Prompt

```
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

### POSCHI-SEC-003 — Tables with row-level security enabled and no policy in the migration set

**Severity** Informational · **Confidence** High · **Category** Authorization / data access

**Affected**
- `table appointment_pay_tokens`
- `table cron_http_log`
- `table cron_job_last_run`
- `table email_change_requests`
- `table email_opt_outs`
- `table pos_order_pay_tokens`
- `table rate_limit_bans`
- `table rate_limit_rules`
- `table rate_limits`
- `table spotlight_event_log`
- `table staff_locations`

**Preconditions.** None. This is an observation about the schema as the migrations define it.

**Impact.** Row-level security with no policy denies every request that is not service-role. That is fail-closed and therefore safe by default — these tables are reachable only from server-side code holding the service key.

**Evidence observed locally**
- 156 tables created across 491 migrations.
- 156 have row-level security enabled.
- 11 have no CREATE POLICY in the migration set: appointment_pay_tokens, cron_http_log, cron_job_last_run, email_change_requests, email_opt_outs, pos_order_pay_tokens, rate_limit_bans, rate_limit_rules, rate_limits, spotlight_event_log, staff_locations.

**What argues the severity down.** Fail-closed by construction. This is not a vulnerability and is graded informational for that reason.

**Why it matters.** It is listed so that adding a policy to one of these later is a deliberate act rather than an unnoticed widening. The risk is not today; it is the first policy written against one of these without the author realising nothing else guards it.

**Remediation.** No change required. Record which of these are intended to be service-role only, so a future policy on one of them is reviewed as a change of posture.

**Verification / acceptance.** A comment or a test asserting the intended access model for each.

**Approval required before implementation:** No

#### Resolution Instructions

This finding cannot be honestly closed from repository evidence alone, so it carries no coding prompt.

```
What must be verified outside the repository:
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
```

## Security improvement roadmap

### P0 — immediate

Containment or an authorization gap reachable from outside.

| Finding | Owner role | Effort | Approval | Success criteria |
| --- | --- | --- | --- | --- |
| POSCHI-SEC-001 | Backend engineer | 0.5–2 days | Required | A request with no signature, and one with a signature computed over a different body, are both rejected without touching the database. A correctly signed request still updates sms_log exactly as it does today. |

### P1 — before the next production release

_Nothing in this band._

### P2 — scheduled hardening

Defence in depth, low urgency.

| Finding | Owner role | Effort | Approval | Success criteria |
| --- | --- | --- | --- | --- |
| POSCHI-SEC-002 | Backend engineer | under half a day | Not required | The comparison no longer short-circuits on the first differing byte; the existing authorisation tests still pass. |

### P3 — backlog

Observations to record rather than fix.

| Finding | Owner role | Effort | Approval | Success criteria |
| --- | --- | --- | --- | --- |
| POSCHI-SEC-003 | Credential/data owner | under half a day | Not required | A comment or a test asserting the intended access model for each. |

## Positive controls observed

Evidenced in the reviewed files. This is not a statement about controls outside them.

- **No live-looking credential material in tracked files.** 1779 files scanned for Stripe secret keys, webhook secrets and JWTs. 27 matches were placeholders or variable references and 1 were fixtures inside test files; none outside a test had the length and character mix of real key material.
- **Row-level security is enabled on every table the migrations create.** 156 of 156 tables, across 491 migrations. 145 carry at least one policy.
- **Public webhook receivers verify their sender before acting.** 4 of the publicly reachable function(s) check a signature or resolve the caller: square-webhook, sync-from-google-calendar, stripe-webhooks, paypal-webhook.
- **Outbound error data is redacted before it leaves.** supabase/functions/agent-error-feed/fingerprint.ts strips email addresses and JWTs, with tests asserting both.

## Testing and assurance plan

- **Authorization negative tests.** For each public edge function, a test asserting that an unsigned or wrongly signed request writes nothing.
- **Secret scanning in CI.** This repository has no `.github/workflows`, so there is no gate today. A pre-commit and CI secret scan would have to be added with the pipeline.
- **Dependency and SBOM review.** Advisory status was not assessed here and needs a tool with an advisory database.
- **SAST and lint rules.** A rule banning `===` against a secret, and one requiring a signature check in any function declared `verify_jwt = false`.
- **DAST.** Only against an authorized non-production environment, and only with the owner's written go-ahead.
- **Monitoring.** Alert on rejected webhook signatures: a spike is the earliest signal that somebody is probing a public function.

## Limitations and exclusions

- This pass reads files. It made no request to any host, ran no exploit, and tested no deployed endpoint, so nothing here establishes how the running system behaves.
- Deployed database policies, cloud IAM, WAF, CDN and CORS configuration are not represented in the repository and were not assessed.
- Whether any credential-shaped string is live cannot be determined from source.
- Dependency vulnerability status was not assessed: it requires an advisory database this pass does not consult.

## Evidence and provenance

- **Files inspected.** 1779 source files read by the shared loader, plus supabase/config.toml, 46 documentation and script files, for the secret scan.
- **Method.** Static read only. Detectors in `daemon/src/integrations/poschi/security/`, re-derived on every run.
- **Analysis timestamp.** 2026-09-19T18:00:32.993Z
- **Revision.** None. The folder carries no `.git`, so this report is "as of these files" rather than as of a commit.
- **No PII or secrets included.** Candidate credentials are reported by type, location and a truncated sha256 of the matched text. No value is reproduced anywhere in this document.

## Assessment completion

- **Findings by severity.** Critical: 0 · High: 1 · Medium: 0 · Low: 1 · Informational: 1
- **Top immediate action.** Validate the sender before any write. Twilio signs each request with X-Twilio-Signature, an HMAC-SHA1 over the full URL and the sorted POST body keyed on the account auth token; compare with a timing-safe equality and reject on mismatch. Keep returning 200 only for requests that verified.
- **Manual secret review required.** No
- **Known evidence limitations.** Deployed configuration, live policy state and credential validity are outside a static read.
- **No POSCHI source or configuration was modified by this assessment.**

_Report content hash (sha256, first 16): 8a92aa72cc82aebe_
