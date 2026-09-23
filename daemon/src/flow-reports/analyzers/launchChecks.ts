// daemon/src/flow-reports/analyzers/launchChecks.ts
//
// The pre-launch checklist, as measurements rather than as a list to tick.
//
// ── Why these live beside the existing analysers rather than in a section ────
//
// The checklist this implements is organised by the same nine concerns the
// report already has sections for — errors, telemetry, engineering quality,
// monetization, SEO, journeys, competitive position, compliance, security. A
// "launch readiness" section would therefore say a second time what those
// sections already say, and the standing instruction on this report is not to
// report the same thing twice.
//
// So each check is attached to the section that already owns its subject, and
// only the checks that were MISSING from those sections are here. Alt text,
// robots.txt, error boundaries, console noise, hardcoded secrets, route guards
// and row-level security are all already measured elsewhere and are absent from
// this file on purpose.
//
// ── What a check may claim ───────────────────────────────────────────────────
//
// Only what a file can show. "Loading states exist" is checkable; "the loading
// state feels fast" is not, and a checklist item that cannot be measured is
// left out rather than guessed at — the omissions are listed at the bottom of
// this file so the gap is a decision rather than an oversight.
//
// Every signal is identifier-shaped or a path, matched against code rather than
// prose. The reason is written across the compliance analyser in detail: a gate
// spelled `/\bsubscription|subscribe\b/i` matched the word UNsubscribe in a
// newsletter and put federal billing law into a report for a site that bills
// nobody.

import type { PoschiCommonFinding } from './normalize.js'
import type { Effort } from '../types.js'

export interface SourceFile { path: string; text: string }

/** Implementation, not documents describing it. */
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|vue|svelte|astro|py|rb|go|php|cs|java|kt)$/i
/** Anything served to a browser, where a tag or an asset would live. */
const MARKUP = /\.(html?|ejs|hbs|liquid|astro|vue|svelte|tsx|jsx)$/i

const codeOf = (files: SourceFile[]): SourceFile[] => files.filter((f) => CODE.test(f.path))
const markupOf = (files: SourceFile[]): SourceFile[] => files.filter((f) => MARKUP.test(f.path))

const someFile = (files: SourceFile[], p: RegExp): boolean => files.some((f) => p.test(f.text))
const filesWith = (files: SourceFile[], p: RegExp, cap = 3): string[] => {
  const out: string[] = []
  for (const f of files) {
    if (p.test(f.text)) out.push(f.path)
    if (out.length >= cap) break
  }
  return out
}
const hasPath = (files: SourceFile[], p: RegExp): string | null =>
  files.find((f) => p.test(f.path))?.path ?? null

/**
 * Is a named service actually wired in, as opposed to mentioned?
 *
 * ── Why a bare name is not evidence ──────────────────────────────────────────
 *
 * Measured, after writing the first version of this file: a project was
 * reported at high severity as taking payment with no subscription-lifecycle
 * handling, and as sending user input to an AI model without disclosing it. Its
 * only occurrences of `stripe` and `openai` were two strings inside an array of
 * package names in a build script. It integrates neither.
 *
 * A service is used when it is imported, constructed, called, or reached over
 * the network. That is what these look for and nothing else. The same mistake —
 * a gate matching a word rather than an integration — is written up at length
 * in the compliance analyser, and it is the most common way this report has
 * said something untrue.
 */
function integrated(files: SourceFile[], names: string[], extra: RegExp[] = []): boolean {
  const alt = names.join('|')
  const patterns = [
    new RegExp(String.raw`(?:from|require\(|import\()\s*['"]@?[\w./-]*(?:${alt})[\w./-]*['"]`, 'i'),
    new RegExp(String.raw`\bnew\s+(?:${alt})\s*\(`, 'i'),
    new RegExp(String.raw`\b(?:${alt})\s*\.\s*[a-z]\w*\s*\(`, 'i'),
    new RegExp(String.raw`\b(?:api|app|cdn|js|www)\.(?:${alt})\.(?:com|io|net|ai)`, 'i'),
    new RegExp(String.raw`\b(?:${alt})_[A-Z_]{3,}\b`, 'i'),
    ...extra,
  ]
  return files.some((f) => patterns.some((r) => r.test(f.text)))
}

/**
 * A thing the checklist expects, which either exists or does not.
 *
 * Absence is the finding. Where something exists the check is silent rather
 * than congratulatory — a report that lists what is fine buries what is not,
 * and the sections that do report presence (SEO's Open Graph, quality's tests)
 * already had a reason to.
 */
interface Missing {
  id: string
  area: string
  title: string
  severity: PoschiCommonFinding['severity']
  detail: string
  next: string
  /** Null where a coding prompt is the wrong answer — a decision, a purchase,
   *  a conversation with a lawyer. */
  prompt?: string | null
  /** True when the thing was not found. */
  absent: boolean
  /** What was looked for, named so a reader can check the call. */
  lookedFor: string
  /** Where it was found, when something partial was. */
  files?: string[]
}

/**
 * What a check costs to act on, where the check can honestly say.
 *
 * ── Why a table, and why it is short ─────────────────────────────────────────
 *
 * Every absence here cites no file, because the thing is absent — so nothing
 * downstream can tell "add four meta tags" from "build an availability system".
 * Left to a guess they came out identical, and the plan printed "a change to
 * how something is built" over work its own recommendation called minutes.
 *
 * Each entry below is a size the check's own `next` already asserts: SEO-002
 * says "is the whole job", SEO-004 says one image generates every size, TEL-002
 * says one button is enough to start. Nothing here is a new judgement — it is
 * the sentence already printed, in a field the report can read.
 *
 * An id missing from this table is unsized on purpose, and QUA-002 is the case
 * worth keeping in mind: its recommendation is "turn it on and read the errors
 * before fixing any of them — the count tells you whether this is an afternoon
 * or a project". A check that says it cannot size the work must not be given a
 * size here, and the plan says "effort not established" rather than inventing
 * one.
 */
const EFFORT: Record<string, Effort> = {
  'LX-QUA-001': 'low',  // "the cheapest documentation in a codebase"
  'LX-TEL-001': 'medium', // three or four events, instrumented end to end
  'LX-TEL-002': 'low',  // "One button that opens a form ... is enough to start"
  'LX-SEO-001': 'low',  // a robots.txt and a sitemap
  'LX-SEO-002': 'low',  // "One Organization ... block on the landing page is the whole job"
  'LX-SEO-003': 'low',  // a manifest file
  'LX-SEO-004': 'low',  // "One square image at 512px generates every size that is needed"
  'LX-SEO-005': 'low',  // "Set it from the current path"
  'LX-JRN-001': 'medium', // one identity provider, integrated
  'LX-JRN-002': 'low',  // "Say what goes here and give the button"
  'LX-JRN-003': 'low',  // "Reserve the space the content will take"
}

function toFinding(m: Missing): PoschiCommonFinding {
  return {
    id: m.id,
    area: m.area,
    title: m.title,
    severity: m.severity,
    // Every one of these is "nothing in the files matches", which is indicated
    // rather than verified: a thing configured outside the repository, or in a
    // dialect this does not read, is invisible to it.
    confidence: 'indicated',
    detail: m.detail,
    files: m.files ?? [],
    because: `An absence. Looked for ${m.lookedFor}, in the files that were scanned. `
      + 'Something configured outside this repository — in a hosting dashboard, a CDN, or a '
      + 'framework convention this does not recognise — would not appear here.',
    next: m.next,
    isAbsence: true,
    prompt: m.prompt ?? null,
    // Omitted, not defaulted, for a check the table does not size.
    ...(EFFORT[m.id] ? { effort: EFFORT[m.id] } : {}),
  }
}

const collect = (checks: Missing[]): PoschiCommonFinding[] =>
  checks.filter((c) => c.absent).map(toFinding)

// ── 1. Errors and operational stability ─────────────────────────────────────

export function errorStabilityChecks(files: SourceFile[]): PoschiCommonFinding[] {
  const code = codeOf(files)

  // A network call is the most common thing in a front end that can fail, and
  // the failure is invisible unless something catches it.
  const callsNetwork = filesWith(code, /\b(fetch\(|axios\.|useSWR\(|useQuery\()/, 6)
  const handlesFailure = someFile(code, /\bcatch\s*[({]|\.catch\(|\bonError\b|\berror\s*:\s*\(|isError\b/)

  const cleansUp = someFile(code, /useEffect\([\s\S]{0,600}?return\s*\(?\s*\(\)\s*=>|removeEventListener|clearInterval|clearTimeout|AbortController|\.unsubscribe\(/)
  const schedules = someFile(code, /\b(setInterval|addEventListener|setTimeout)\s*\(/)

  const validatesInput = someFile(code, /\b(zod|yup|joi|valibot|superstruct|class-validator)\b|\bmaxLength\b|\bmaxlength\b|\baccept\s*=\s*['"][^'"]*\/|\bmaxSize\b|\bMAX_FILE/i)
  const takesInput = someFile(code, /<(input|textarea|form)\b|\btype\s*=\s*['"]file['"]|multipart\/form-data/i)

  return collect([
    {
      id: 'LX-ERR-001',
      area: 'When a request fails',
      title: 'Network calls are made and nothing in the code handles a failure',
      severity: callsNetwork.length > 0 ? 'high' : 'info',
      absent: callsNetwork.length > 0 && !handlesFailure,
      lookedFor: 'a catch, a .catch(), an onError handler or an isError branch beside the calls',
      files: callsNetwork,
      detail: 'Requests are made to a server and nothing was found that deals with the request '
        + 'failing. A failure then reaches the person as a screen that does not change, which is '
        + 'indistinguishable from the product being slow — so they wait, then retry, then leave. '
        + 'The cost is not the error; it is that nobody can tell an error happened.',
      next: 'Decide what each failing call should show. A message the person can act on beats a '
        + 'spinner that never stops, and beats a blank panel.',
      prompt: [
        'Add failure handling to the network calls in this application.',
        '',
        'Requests are made and nothing handles a failure, so a failed request currently looks',
        'identical to a slow one.',
        '',
        '1. Find every place the application calls a server.',
        '2. Give each one an explicit failure branch. It must produce something the person can',
        '   see — an inline message, a toast, an error state on the component — never a silent',
        '   return and never an empty screen.',
        '3. Distinguish "the request failed" from "there is nothing here". An empty list and a',
        '   broken request must not render the same way.',
        '',
        'Do not add a global catch that swallows everything into one generic banner: a person who',
        'cannot tell which action failed cannot retry the right one.',
        '',
        'Acceptance: every call has a failure path that renders; no failure path is silent.',
      ].join('\n'),
    },
    {
      id: 'LX-ERR-002',
      area: 'Work left running',
      title: 'Timers and listeners are started and nothing was found that stops them',
      severity: 'medium',
      absent: schedules && !cleansUp,
      lookedFor: 'an effect cleanup return, removeEventListener, clearInterval, clearTimeout, '
        + 'an AbortController or an unsubscribe call',
      detail: 'Intervals, timeouts or event listeners are registered and no matching teardown was '
        + 'found. Each one outlives the screen that created it, so moving quickly between screens '
        + 'leaves several copies running at once — the tab grows slower the longer it is open, '
        + 'and a response can arrive for a screen the person already left.',
      next: 'Pair every subscription with its teardown at the point it is created, rather than '
        + 'hunting them later — the ones that leak are the ones written far from their cleanup.',
      prompt: null,
    },
    {
      id: 'LX-ERR-003',
      area: 'What a person can submit',
      title: 'Input is accepted and no validation constraint was found',
      severity: 'medium',
      absent: takesInput && !validatesInput,
      lookedFor: 'a schema validator (zod, yup, joi, valibot), a maxLength, a file accept type '
        + 'or a size limit',
      detail: 'Forms or uploads accept input and nothing was found that bounds it — no length '
        + 'limit, no accepted file types, no size ceiling. Unbounded input is the cheapest way to '
        + 'break a backend: a very long string, a very large file, or a type nothing downstream '
        + 'can read.',
      next: 'Bound it on the server as well as in the form. A limit enforced only in the browser '
        + 'is a suggestion.',
      prompt: null,
    },
  ])
}

// ── 2. Product intelligence and telemetry ───────────────────────────────────

export function telemetryChecks(files: SourceFile[]): PoschiCommonFinding[] {
  const code = codeOf(files)

  // A third-party SDK, or a tracker the product wrote itself. Measured: a
  // codebase calling its own `trackPlatformEvent()` thirteen times was reported
  // as having no analytics at all, because the check only knew vendor names.
  // Erring towards "it has some" is the safe direction here — it suppresses a
  // finding rather than asserting one.
  const analytics = integrated(code, ['posthog', 'mixpanel', 'amplitude', 'plausible', 'umami'],
    [/analytics\.(track|capture|identify)\(/i, /\bgtag\(/, /googletagmanager/i,
      /\b(track|log|record|capture)[A-Z]\w*Event\w*\(/, /\btrackEvent\(|\blogEvent\(/])
  const feedback = integrated(code, ['canny', 'featurebase', 'usersnap'],
    [/\b(FeedbackWidget|BugReport(Modal|Button|Form)|feedback_?(modal|widget|form)|report_?issue)\b/i])

  return collect([
    {
      id: 'LX-TEL-001',
      area: 'Knowing what people do',
      title: 'No product analytics integration was found',
      severity: 'medium',
      absent: !analytics,
      lookedFor: 'PostHog, Mixpanel, Amplitude, Segment, Plausible, Umami, Heap or a gtag call',
      detail: 'Nothing records which features are used, where people stop, or how many come back. '
        + 'Without it every decision about what to build next is an argument between opinions, and '
        + 'the first question any investor or advisor asks — how many people use this, and what do '
        + 'they do — has no answer that can be checked.',
      next: 'Instrument the three or four events that describe the product working end to end '
        + 'before instrumenting anything else. A hundred events nobody reads is worse than four '
        + 'that get looked at weekly.',
      prompt: null,
    },
    {
      id: 'LX-TEL-002',
      area: 'Hearing from people',
      title: 'No in-product way to report a problem was found',
      severity: 'low',
      absent: !feedback,
      lookedFor: 'a feedback or bug-report surface, or an integration such as Canny, Featurebase '
        + 'or Usersnap',
      detail: 'Nothing in the product lets somebody say that it is broken. What follows is not '
        + 'silence but absence: the people who hit a problem leave rather than report it, and the '
        + 'only signal left is a number going down with no explanation attached to it.',
      next: 'One button that opens a form and attaches the current page is enough to start. The '
        + 'value is in it being one click from where the problem happened.',
      prompt: null,
    },
  ])
}

// ── 3. Engineering quality ──────────────────────────────────────────────────

export function qualityChecks(files: SourceFile[]): PoschiCommonFinding[] {
  const code = codeOf(files)
  const ts = code.filter((f) => /\.tsx?$/i.test(f.path))

  // ── Anything between `.env` and `.example` still documents the variables ──
  //
  // This matched the three exact names and nothing else, so POSCHI's
  // `.env.prod.local.example` did not count and the report said no example file
  // existed. Projects name these per environment all the time. A typed manifest
  // counts too: `vite-env.d.ts` declaring every VITE_ variable tells the next
  // person what to set as well as a sample file does, and in a TypeScript
  // project it is the more reliable of the two because the compiler checks it.
  const envExample = hasPath(files, /(^|\/)\.env\b[^/]*\.(example|sample|template)$/i)
    || hasPath(files, /(^|\/)(vite-env|env)\.d\.ts$/i)
  const readsEnv = someFile(code, /process\.env\.|import\.meta\.env\./)

  // A wildcard type on a boundary is where type safety actually stops.
  const anyTyped = filesWith(ts, /:\s*any\b|<any>|as\s+any\b/, 5)

  const strict = someFile(files.filter((f) => /tsconfig.*\.json$/i.test(f.path)),
    /"strict"\s*:\s*true/)
  const hasTsconfig = hasPath(files, /tsconfig.*\.json$/i)

  const themeTokens = someFile(files, /(^|[^-\w])(--[\w-]+-(color|colour|bg|background|fg|foreground|spacing)|theme\s*:\s*\{|tailwind\.config|designTokens|tokens\.(ts|js|json|css))/i)
  const hardcodedColour = filesWith(code, /#[0-9a-f]{6}\b|\brgba?\(\s*\d+\s*,/i, 6)

  return collect([
    {
      id: 'LX-QUA-001',
      area: 'Configuration',
      title: 'Environment variables are read and no example file documents them',
      severity: 'low',
      absent: readsEnv && !envExample,
      lookedFor: 'a .env.example, .env.sample or .env.template beside the code that reads '
        + 'process.env or import.meta.env',
      detail: 'The application reads configuration from the environment and nothing lists what it '
        + 'expects. The next person to run it — or the same person on a new machine — finds out '
        + 'which variables exist by reading the source, or by watching it fail one variable at a '
        + 'time.',
      next: 'List every variable with a placeholder value and a one-line comment. It is the '
        + 'cheapest documentation in a codebase and the one most often missing.',
      prompt: null,
    },
    {
      id: 'LX-QUA-002',
      area: 'Type safety',
      title: 'TypeScript is used without strict mode',
      severity: 'medium',
      absent: Boolean(hasTsconfig) && !strict,
      lookedFor: '"strict": true in a tsconfig',
      files: hasTsconfig ? [hasTsconfig] : [],
      detail: 'A TypeScript configuration exists and strict mode is off. Most of what makes types '
        + 'worth having — null checking, no implicit any, strict function types — lives behind '
        + 'that flag, so the cost of annotation is being paid without the benefit.',
      next: 'Turn it on and read the errors before fixing any of them. The count tells you whether '
        + 'this is an afternoon or a project.',
      prompt: null,
    },
    {
      id: 'LX-QUA-003',
      area: 'Type safety',
      title: `${anyTyped.length === 5 ? '5 or more' : anyTyped.length} file(s) use the wildcard "any" type`,
      severity: 'low',
      absent: anyTyped.length > 0,
      lookedFor: '`: any`, `<any>` and `as any` in TypeScript files',
      files: anyTyped,
      detail: '`any` switches the type checker off for whatever it touches, and it spreads: a '
        + 'value typed `any` makes everything derived from it unchecked too. A handful in glue '
        + 'code is ordinary. On anything carrying business data it means the types no longer '
        + 'describe the program.',
      next: 'Look at where these sit rather than at the count. One on a third-party shim is fine; '
        + 'one on a payment, a permission or a user record is the type system not being used.',
      prompt: null,
    },
    {
      id: 'LX-QUA-004',
      area: 'Design consistency',
      title: 'Colours are written literally in the code with no central theme',
      severity: 'low',
      absent: hardcodedColour.length > 2 && !themeTokens,
      lookedFor: 'CSS custom properties, a Tailwind config, or a tokens file, beside literal hex '
        + 'and rgb() values',
      files: hardcodedColour,
      detail: 'Colour values are written directly into components and no central set of tokens was '
        + 'found. Every future change to the palette is then a search-and-replace across the '
        + 'codebase, and the near-misses — two greys that differ by a shade — are invisible until '
        + 'somebody sees two screens side by side.',
      next: 'Define the palette once and refer to it. The work is in the first conversion; after '
        + 'that a theme change is one file.',
      prompt: null,
    },
  ])
}

// ── 4. Monetization readiness ───────────────────────────────────────────────

export function monetizationChecks(files: SourceFile[]): PoschiCommonFinding[] {
  const code = codeOf(files)

  const charges = integrated(code, ['stripe', 'paddle', 'lemonsqueezy', 'chargebee', 'recurly', 'braintree'],
    [/\bSTRIPE_(SECRET|WEBHOOK|PUBLISHABLE)/i, /\b(sk|pk)_(live|test)_/])
  const lifecycleWebhook = someFile(code, /customer\.subscription\.(deleted|updated)|invoice\.payment_failed|subscription_cancelled|payment_failed/i)

  // Identifier-shaped, and deliberately without a bare `tier`: measured, that
  // one word matched "your plan tier" in help text, "Free tier highlighted" in
  // a preview string and "Sentry offers a generous free tier" in a tutorial,
  // and reported a design-system tool at high severity for gating paid features
  // only in the browser. It gates nothing.
  //
  // `feature_flag` came off for a second reason as well as the false match: a
  // release toggle is not a paid entitlement, and treating them as the same
  // thing would report every product that ships behind flags as selling them.
  const ENTITLEMENT = /\b(isPro|is_pro|hasPlan|has_plan|planId|plan_id|entitlement|canAccess|isSubscribed|is_subscribed|subscription_tier|plan_tier)\b/
  const gatesFeatures = someFile(code, ENTITLEMENT)
  const gatesOnServer = someFile(
    code.filter((f) => /(^|\/)(api|server|functions|routes|services|actions|handlers|middleware)(\/|\.)/i.test(f.path)),
    ENTITLEMENT,
  )

  return collect([
    {
      id: 'LX-MON-001',
      area: 'Keeping access in step with payment',
      title: 'Payment is taken and nothing listens for a subscription ending or a payment failing',
      severity: 'high',
      absent: charges && !lifecycleWebhook,
      lookedFor: 'handlers for customer.subscription.deleted, customer.subscription.updated or '
        + 'invoice.payment_failed',
      detail: 'A payment processor is integrated and nothing was found that reacts to the events '
        + 'that end a subscription. Access is then granted at checkout and never revisited, so a '
        + 'cancelled or failed subscription keeps working — the product is given away, quietly, to '
        + 'exactly the people who decided to stop paying for it.',
      next: 'Handle the ending events before the starting ones are polished. Money arriving is '
        + 'noticed by somebody; money stopping is not.',
      prompt: [
        'Handle the subscription lifecycle events that end access.',
        '',
        'Checkout grants access and nothing revokes it, so a cancelled or failed subscription',
        'continues to work.',
        '',
        '1. Add handlers for the events that end or interrupt a subscription — at minimum',
        '   cancellation, and a failed renewal payment.',
        '2. Each handler updates the stored entitlement for that customer. The database is the',
        '   record of what somebody may do; the processor is the record of what they paid.',
        '3. Verify the webhook signature before acting on any event, and make each handler',
        '   idempotent — processors retry, and a retried cancellation must not double-charge or',
        '   double-revoke.',
        '4. Decide explicitly what happens to data belonging to a lapsed account: kept, hidden, or',
        '   removed after a stated period. Do not choose this silently.',
        '',
        'Acceptance: a cancellation in the processor removes access without anyone intervening; a',
        'replayed event changes nothing the first one did not.',
      ].join('\n'),
    },
    {
      id: 'LX-MON-002',
      area: 'Where a limit is enforced',
      title: 'Paid features are gated in the interface and no server-side check was found',
      severity: 'high',
      absent: gatesFeatures && !gatesOnServer,
      lookedFor: 'the same entitlement checks inside api, server, routes, services, actions, '
        + 'handlers or middleware directories',
      detail: 'Something decides what a plan may do, and that decision was only found in code that '
        + 'runs in the browser. A check in the interface hides a button; it does not stop a '
        + 'request. Anybody willing to open the developer tools has the paid product, and nothing '
        + 'in the logs distinguishes them from a customer.',
      next: 'Enforce the entitlement where the work happens. The interface check stays — it is '
        + 'what makes the limit visible — but it is a courtesy, not a control.',
      prompt: null,
    },
  ])
}

// ── 5. SEO and marketing ────────────────────────────────────────────────────

export function seoChecks(files: SourceFile[]): PoschiCommonFinding[] {
  const code = codeOf(files)
  const markup = markupOf(files)

  const llms = hasPath(files, /(^|\/)llms\.txt$/i)
  const jsonLd = someFile([...markup, ...code], /application\/ld\+json/i)
  const manifest = hasPath(files, /(^|\/)(site\.webmanifest|manifest\.json|manifest\.webmanifest)$/i)
  const appleIcon = someFile(markup, /apple-touch-icon/i) || hasPath(files, /apple-touch-icon/i)
  const favicon = hasPath(files, /(^|\/)favicon\.(ico|svg|png)$/i) || someFile(markup, /rel=["']icon["']/i)

  // A canonical that never changes is a canonical for one page.
  const canonical = someFile([...markup, ...code], /rel=["']canonical["']/i)
  // Either order: the element is often looked up first and set later, and just
  // as often set inside a hook that mentions it afterwards. Requiring one
  // direction reported a correct implementation as broken.
  const SETS_FROM_ROUTE = /setAttribute|useEffect|router|location\.pathname|usePathname|route\.path/
  const canonicalIsDynamic = code.some((file) =>
    /canonical/i.test(file.text) && SETS_FROM_ROUTE.test(file.text))

  return collect([
    {
      id: 'LX-SEO-001',
      area: 'Being read by an assistant',
      title: 'No llms.txt',
      severity: 'low',
      absent: !llms,
      lookedFor: 'a file named llms.txt at the repository root',
      detail: 'Nothing tells an AI assistant what this product is. When somebody asks one of them '
        + 'for a tool like this, the assistant reads whatever it can parse out of the rendered '
        + 'page — navigation, cookie notices, marketing copy — and summarises from that. An '
        + 'llms.txt is a short plain statement of what the product does and where its '
        + 'documentation is, and it is the difference between being described accurately and '
        + 'being described from the footer.',
      next: 'Worth doing for anything with public documentation or a public API, and not worth '
        + 'doing for a product that lives entirely behind a login.',
      prompt: [
        'Add an llms.txt at the site root describing this product for AI assistants.',
        '',
        'Follow the llms.txt convention: Markdown, a single H1 with the product name, a short',
        'blockquote summarising what it does and who it is for, then H2 sections of links with a',
        'sentence each.',
        '',
        '1. Derive the content from what this repository actually contains — the README, the',
        '   routes, the public documentation. Do not describe features it does not have.',
        '2. Link only to pages that are publicly reachable without signing in.',
        '3. Serve it at /llms.txt as text/plain or text/markdown, and do not block it in',
        '   robots.txt.',
        '',
        'Acceptance: /llms.txt returns Markdown describing this product, with every link resolving',
        'to a public page.',
      ].join('\n'),
    },
    {
      id: 'LX-SEO-002',
      area: 'How a search engine reads a page',
      title: 'No structured data',
      severity: 'low',
      absent: !jsonLd,
      lookedFor: 'a script tag of type application/ld+json',
      detail: 'No JSON-LD was found. Without it a search engine has the page text and nothing '
        + 'else, so what appears in a result is whatever it infers. With it the name, the '
        + 'description, the logo and the pricing are stated outright, and the result can carry '
        + 'them.',
      next: 'One Organization or SoftwareApplication block on the landing page is the whole job '
        + 'for most products. Validate it once and leave it alone.',
      prompt: null,
    },
    {
      id: 'LX-SEO-003',
      area: 'Installing and pinning',
      title: 'No web app manifest',
      severity: 'low',
      absent: !manifest,
      lookedFor: 'site.webmanifest, manifest.json or manifest.webmanifest',
      detail: 'No manifest was found, so the product cannot be installed to a home screen or a '
        + 'taskbar, and a phone that pins it gets a screenshot of the page as its icon. The '
        + 'manifest is what supplies the name, the icons and the colours a device uses when the '
        + 'product is not in a browser tab.',
      next: 'Only worth it if people return often enough to want it one tap away. For a marketing '
        + 'site it is decoration.',
      prompt: null,
    },
    {
      id: 'LX-SEO-004',
      area: 'How the product looks in a tab or a bookmark',
      title: 'No favicon or touch icon',
      severity: 'low',
      absent: !favicon && !appleIcon,
      lookedFor: 'favicon.ico, an icon link element, or an apple-touch-icon',
      detail: 'Neither a favicon nor a touch icon was found. The browser then shows a blank page '
        + 'glyph in the tab, in the history and in every bookmark — the smallest possible signal '
        + 'that a product is unfinished, in the place a person sees most often.',
      next: 'One square image at 512px generates every size that is needed.',
      prompt: null,
    },
    {
      id: 'LX-SEO-005',
      area: 'Which address is the real one',
      title: 'A canonical link exists and does not appear to change per page',
      severity: 'low',
      absent: canonical && !canonicalIsDynamic,
      lookedFor: 'the canonical element being updated from the route — through setAttribute, an '
        + 'effect, the router or the current pathname',
      detail: 'A canonical link is present and nothing was found that updates it as the route '
        + 'changes. Every page then declares the same address as its original, which tells a '
        + 'search engine that the whole product is one page duplicated — the opposite of what the '
        + 'tag is for, and worse than having no tag at all.',
      next: 'Set it from the current path, with tracking parameters removed. A URL with ?ref= on '
        + 'it is a different address to a crawler and the same page to a person.',
      prompt: null,
    },
  ])
}

// ── 6. Journeys and first use ───────────────────────────────────────────────

export function journeyChecks(files: SourceFile[]): PoschiCommonFinding[] {
  const code = codeOf(files)

  const oauth = someFile(code, /signInWith(OAuth|Google|Apple|Github)|provider:\s*['"](google|github|apple)|next-auth|clerk|auth0|magic[_-]?link|signInWithOtp/i)
  const signsIn = someFile(code, /\bsign[_ -]?in\b|\blog[_ -]?in\b|signInWithPassword|\bauthenticate\b/i)

  const emptyState = someFile(code, /\bempty[_-]?state\b|EmptyState|\bno (results|items|data)\b|length === 0 \?/i)
  const lists = someFile(code, /\.map\(\s*\(?\w+\)?\s*=>/)

  const skeleton = someFile(code, /\bskeleton\b|\bshimmer\b|isLoading\s*\?|\bSuspense\b|\bspinner\b/i)
  const loadsAsync = someFile(code, /\bawait\b|\.then\(|useQuery\(|useSWR\(/)

  return collect([
    {
      id: 'LX-JRN-001',
      area: 'Getting in',
      title: 'Sign-in exists with no one-click or passwordless option',
      severity: 'low',
      absent: signsIn && !oauth,
      lookedFor: 'an OAuth provider, a magic link, or a one-time code sign-in',
      detail: 'The only way in that was found is a password. Every person arriving is asked to '
        + 'invent and remember one before they have seen anything, which is the highest-friction '
        + 'moment in the product placed at its very front — and it is where most of the people '
        + 'who leave, leave.',
      next: 'One provider is enough, and the one to add is whichever the intended users already '
        + 'have an account with.',
      prompt: null,
    },
    {
      id: 'LX-JRN-002',
      area: 'The first screen of a new account',
      title: 'Lists are rendered and no empty state was found',
      severity: 'low',
      absent: lists && !emptyState,
      lookedFor: 'an empty-state component, a "no results" branch, or a length === 0 case',
      detail: 'Collections are rendered and nothing was found that handles them being empty. Every '
        + 'new account therefore begins at a blank panel, which is both the first impression of '
        + 'the product and the moment a person has least idea what to do next. An empty list and a '
        + 'failed request also look identical, so nobody can tell which they are looking at.',
      next: 'Say what goes here and give the button that puts the first one in. This is the '
        + 'cheapest activation work available.',
      prompt: null,
    },
    {
      id: 'LX-JRN-003',
      area: 'While waiting',
      title: 'Data is loaded asynchronously and no loading state was found',
      severity: 'low',
      absent: loadsAsync && !skeleton,
      lookedFor: 'a skeleton, a spinner, an isLoading branch or a Suspense boundary',
      detail: 'Screens fetch before they can render and nothing was found that fills the gap. The '
        + 'page then arrives in pieces, moving as each part lands, and a slow connection is '
        + 'indistinguishable from a broken one for as long as the wait lasts.',
      next: 'Reserve the space the content will take rather than showing a spinner in the middle '
        + 'of it. Layout that does not move is most of what makes a product feel fast.',
      prompt: null,
    },
  ])
}

// ── 7. Competitive position ─────────────────────────────────────────────────

export function competitiveChecks(files: SourceFile[]): PoschiCommonFinding[] {
  const code = codeOf(files)

  const shortcuts = someFile(code, /\b(cmdk|command[_-]?palette|hotkey|useHotkeys|keydown[\s\S]{0,120}?(metaKey|ctrlKey))\b/i)
  const exports = someFile(code, /\b(exportTo|downloadCsv|toCSV|application\/json['"]\s*,?\s*\)?\s*;?[\s\S]{0,80}download|createObjectURL|\.csv['"]|saveAs\()/i)
  const shareable = someFile(code, /\b(share[_-]?link|publicUrl|public_url|permalink|shareId|share_token|navigator\.share)\b/i)

  return collect([
    {
      id: 'LX-CMP-001',
      area: 'Working quickly',
      title: 'No keyboard shortcuts or command palette were found',
      severity: 'info',
      absent: !shortcuts,
      lookedFor: 'a command palette library, a hotkey hook, or a keydown handler reading a '
        + 'modifier key',
      detail: 'Nothing was found that lets somebody drive the product from the keyboard. For a '
        + 'tool used occasionally this costs nothing. For one used daily it is the difference '
        + 'between a product somebody tolerates and one they are fast in, and speed of that kind '
        + 'is most of what people mean when they say a newer tool feels better than the one it '
        + 'replaced.',
      next: 'Only worth building once there is a repeated action worth accelerating. Before that '
        + 'it is a shortcut to nowhere.',
      prompt: null,
    },
    {
      id: 'LX-CMP-002',
      area: 'Taking work elsewhere',
      title: 'No way to export what a person has made was found',
      severity: 'low',
      absent: !exports,
      lookedFor: 'a CSV or JSON download, a file save, or a createObjectURL download',
      detail: 'Nothing lets somebody take their own data out. That is a purchasing objection '
        + 'before it is anything else — a buyer evaluating the product asks what happens if they '
        + 'stop using it, and "nothing comes out" is an answer that ends the conversation. It is '
        + 'also the cheapest trust signal available, because offering the exit is what makes '
        + 'staying a choice.',
      next: 'One export of the main record type, in a format a spreadsheet opens, answers the '
        + 'objection.',
      prompt: null,
    },
    {
      id: 'LX-CMP-003',
      area: 'Getting found through the people who use it',
      title: 'Nothing a person makes can be shared by link',
      severity: 'info',
      absent: !shareable,
      lookedFor: 'a share link, a public URL, a permalink, a share token, or navigator.share',
      detail: 'Everything a person produces stays behind the login. The product then grows only '
        + 'through people who were told about it directly, and never through the work its users '
        + 'already do — which is the one distribution channel that costs nothing per person '
        + 'reached.',
      next: 'Depends entirely on whether the output is something anyone would want to send to '
        + 'somebody else. Where it is not, this is not a gap.',
      prompt: null,
    },
  ])
}

// ── 8. Compliance foundations ───────────────────────────────────────────────

export function complianceChecks(files: SourceFile[]): PoschiCommonFinding[] {
  const code = codeOf(files)

  const tracking = integrated(code, ['mixpanel', 'amplitude', 'hotjar', 'posthog'],
    [/googletagmanager|google-analytics|connect\.facebook\.net|\bfbq\(|clarity\.ms|\bgtag\(/i])
  const consent = someFile(code, /\b(cookie[_-]?consent|cookie[_-]?banner|consent[_-]?mode|gdpr|onetrust|cookiebot|klaro)\b/i)

  const usesAI = integrated(code, ['openai', 'anthropic', 'cohere', 'replicate', 'mistral'],
    [/generativelanguage\.googleapis\.com/i, /\b(OPENAI|ANTHROPIC)_API_KEY\b/])
  const disclosesAI = someFile(files, /\b(AI (is |may |can )?(used|processed|generated)|powered by (AI|GPT|Claude)|sent to (an )?(AI|third[- ]party) model|artificial intelligence)\b/i)

  return collect([
    {
      id: 'LX-CMP-101',
      area: 'Tracking and consent',
      title: 'Third-party tracking runs with no consent mechanism in the code',
      severity: 'medium',
      absent: tracking && !consent,
      lookedFor: 'a cookie banner, a consent-mode integration, or a consent library',
      detail: 'Analytics or advertising scripts load and nothing was found that asks permission '
        + 'first. In the UK and the EU that consent is required before the script runs, not after, '
        + 'and "we show a banner that only reports" does not meet it. This is also the single most '
        + 'visible thing a regulator or a competitor can check without access to anything.',
      next: 'Whether this applies depends on where the users are and what the scripts do. '
        + 'Strictly necessary cookies need no consent; anything measuring behaviour does.',
      prompt: null,
    },
    {
      id: 'LX-CMP-102',
      area: 'Telling people what happens to what they write',
      title: 'Input is sent to an external AI model and no disclosure was found',
      severity: 'medium',
      absent: usesAI && !disclosesAI,
      lookedFor: 'a statement in the interface or the documents that input is processed by an AI '
        + 'model or a third party',
      detail: 'The product sends content to a model run by somebody else and nothing found in the '
        + 'repository tells the person that. What they type leaves the service they chose and '
        + 'reaches one they did not, which is a disclosure obligation under several privacy '
        + 'regimes and, separately, the fastest way to lose the trust of a customer who finds out '
        + 'from somewhere other than you.',
      next: 'One sentence where the input is entered, and a paragraph in the privacy notice saying '
        + 'which provider, what is sent, and whether it is retained or used for training.',
      prompt: null,
    },
  ])
}

// ── 9. Security ─────────────────────────────────────────────────────────────

export function securityChecks(files: SourceFile[]): PoschiCommonFinding[] {
  const code = codeOf(files)
  const configs = files.filter((f) => /(vite|webpack|next|rollup|nuxt|svelte|astro)\.config\.[cm]?[jt]s$/i.test(f.path))

  const rateLimit = someFile(code, /\b(rate[_-]?limit|ratelimit|upstash|express-rate-limit|@?slowdown|throttle[_-]?request|limiter)\b/i)
  const hasAuthRoutes = someFile(code, /\b(signInWithPassword|signUp|resetPassword|forgot[_-]?password|\/auth\/|login)\b/i)

  const sourcemapsOn = someFile(configs, /sourcemap\s*:\s*true|productionBrowserSourceMaps\s*:\s*true|devtool\s*:\s*['"](source-map|eval-source-map)/i)

  const headers = someFile(files, /X-Frame-Options|Content-Security-Policy|Referrer-Policy|X-Content-Type-Options|Strict-Transport-Security|helmet\(/i)
  const servesHttp = someFile(code, /\b(express\(|fastify\(|createServer|NextResponse|new Response\()/i)

  return collect([
    {
      id: 'LX-SEC-001',
      area: 'Abuse of the doors',
      title: 'Authentication endpoints exist with no rate limiting in the code',
      severity: 'high',
      absent: hasAuthRoutes && !rateLimit,
      lookedFor: 'a rate limiter, a throttle, or an integration such as Upstash or '
        + 'express-rate-limit',
      detail: 'Sign-in, registration or password-reset routes were found and nothing bounds how '
        + 'often they can be called. Credential stuffing needs nothing more sophisticated than '
        + 'that, and the same gap makes password reset a way to send mail from your domain to '
        + 'anybody, at whatever rate a script can manage.',
      next: 'Rate limit by address and by account, and check whether the hosting platform already '
        + 'provides it before adding a library — many do, at the edge, where it is cheapest.',
      prompt: null,
    },
    {
      id: 'LX-SEC-002',
      area: 'What ships to the browser',
      title: 'Source maps are enabled in the production build',
      severity: 'medium',
      absent: sourcemapsOn,
      lookedFor: 'sourcemap: true, productionBrowserSourceMaps, or a source-map devtool setting '
        + 'in the build configuration',
      files: configs.map((f) => f.path).slice(0, 2),
      detail: 'The build is configured to emit source maps. Anybody opening the developer tools '
        + 'then has the original source — comments, internal names, the shape of every check the '
        + 'client performs — which turns finding a weakness from a search into a read.',
      next: 'Either switch them off for the public build, or keep generating them and upload them '
        + 'privately to whatever reports errors. The second is better: readable stack traces are '
        + 'worth having, just not by everybody.',
      prompt: null,
    },
    {
      id: 'LX-SEC-003',
      area: 'What the browser is told to enforce',
      title: 'No security response headers were found',
      severity: 'medium',
      absent: servesHttp && !headers,
      lookedFor: 'Content-Security-Policy, X-Frame-Options, Referrer-Policy, '
        + 'X-Content-Type-Options, Strict-Transport-Security, or a helmet() call',
      detail: 'Responses are produced and none of the headers that constrain what a browser will '
        + 'do with them were found. These are the cheapest defences available — a few lines that '
        + 'stop the page being framed by somebody else, stop a leaked referrer, and limit what a '
        + 'successful injection could then load.',
      next: 'Check the hosting platform first: several set some of these by default, and adding '
        + 'them twice with different values is worse than adding them once.',
      prompt: null,
    },
  ])
}

// ── Deliberately not checked ────────────────────────────────────────────────
//
// Items from the checklist that a file cannot answer, listed so their absence
// is a decision rather than an omission. These are reported as limitations on
// the sections that own them.
//
//   Colour contrast against WCAG AA — needs computed styles, not source.
//   Cross-browser and cross-device behaviour — needs the running product.
//   Whether a build passes type checking and linting — needs the build to run,
//     and this analysis executes nothing in the repository it reads.
//   Whether tests actually pass — same reason. Their presence is reported by
//     the engineering quality section; their result is not knowable from here.
//   "Feels faster than enterprise tools", "time to value in 1-2 clicks" —
//     judgements about an experience, measured by watching somebody use it.
//   Whether LLM-written code calls methods that do not exist — decidable only
//     against the installed version of each library, which this does not read.
export const NOT_STATICALLY_CHECKABLE: string[] = [
  'Colour contrast against WCAG AA, which needs computed styles rather than source.',
  'Whether the build passes type checking and linting, and whether the tests pass: this '
  + 'analysis executes nothing in the repository, so it can report that tests exist but never '
  + 'that they succeed.',
  'Cross-browser and cross-device behaviour, which needs the running product.',
  'Whether generated code calls library methods that no longer exist, which is decidable only '
  + 'against the installed version of each dependency.',
]
