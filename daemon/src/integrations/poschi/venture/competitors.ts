// daemon/src/integrations/poschi/venture/competitors.ts
//
// What competing products let people do, and what POSCHI does not.
//
// ── The catalogue is knowledge, not research, and says so ────────────────────
//
// Every row below names real services and a capability they are widely
// understood to offer. None of it was fetched. That distinction is the whole
// integrity of this report: a competitor claim confirmed by a pricing page, a
// help-centre article and a review is evidence, and the same claim recalled by
// a model is a starting point for research. So every seeded row is marked
// `unverified`, prints as unverified, and is replaced the moment somebody
// records a source.
//
// The alternative — printing recalled competitor features as findings — is the
// failure this integration has already had once, in a different costume.
//
// ── What it deliberately leaves out ──────────────────────────────────────────
//
// Anything the other POSCHI reports already cover. Availability, discovery,
// payment collection, link previews and journey gaps are findings elsewhere,
// and repeating them here as competitive gaps would inflate this report with
// work already on somebody's list.

export interface CapabilityEntry {
  id: string
  /** Phrased as what a person can do, never as a feature name: competitors
   *  solve the same capability differently and a name comparison produces a
   *  checklist that copies somebody else's product without its reasoning. */
  capability: string
  /** Services widely understood to offer it. */
  competitors: string[]
  /** The user intent it serves. This is what decides whether POSCHI should
   *  care, rather than the fact that a competitor shipped it. */
  intent: string
  /** Why it matters for this product specifically. */
  why: string
  /** Which side of the marketplace asks for it. */
  side: 'client' | 'provider' | 'both'
  /** How the claim was established. Seeded rows are all `unverified`. */
  evidence: 'confirmed' | 'unverified'
  source: string
  /** Does POSCHI have it? Matched against the source tree. A row with no
   *  detector can never be reported as a gap — it is listed as unknown, which
   *  is the honest state for something nobody can test for automatically. */
  detect: RegExp | null
  /** What to do, and the prompt that does it. */
  recommendation: string
  next: string
  prompt: string
}

/**
 * The seed.
 *
 * Chosen for a services marketplace where providers hold a book of clients.
 * Each row is something POSCHI's other reports do NOT already cover.
 */
export const CAPABILITY_CATALOGUE: CapabilityEntry[] = [
  {
    id: 'reminders',
    capability: 'Be reminded of an appointment without anybody sending the message by hand',
    competitors: ['Booksy', 'Vagaro', 'Fresha', 'Square Appointments'],
    intent: 'A client wants to not forget. A provider wants to not chase.',
    why: 'Automated reminders are the single most common no-show reduction in this category, and '
      + 'they are table stakes rather than a differentiator — a provider comparing platforms will '
      + 'notice their absence immediately.',
    side: 'both',
    evidence: 'unverified',
    source: 'Category knowledge. No page was fetched; confirm against each service before acting.',
    detect: /\b(reminder|remind_at|scheduleReminder|appointment_reminder)\b/i,
    recommendation: 'Send a reminder at a lead time the provider sets, over the channel the client '
      + 'already agreed to.',
    next: 'Confirm against the deployed product first — notification preferences exist for all '
      + 'three roles, so some of this may be built and unreported.',
    prompt: `Add automated appointment reminders to this application.

Notification preferences already exist per role, so this adds the scheduled send rather than
the preference surface.

1. Add a reminder schedule per appointment, with the lead time set by the provider and a
   sensible default. Support more than one (for example 24 hours and 2 hours).
2. Send over the channels the client has already consented to. Never introduce a new channel
   silently — an SMS to somebody who only agreed to email is a compliance problem, not a
   feature.
3. Make the send idempotent on the appointment and the schedule slot, so a retry cannot send
   twice.
4. Cancel pending reminders when the appointment is cancelled or moved.
5. Record that a reminder was sent on the appointment, so a no-show conversation can refer to
   it.

Acceptance: an appointment created today produces exactly one reminder per configured lead
time; cancelling it sends none; a retried job does not double-send; no message goes to a
channel the client has not opted into.`,
  },
  {
    id: 'reviews',
    capability: 'Read what other clients said about a provider before booking them',
    competitors: ['Booksy', 'StyleSeat', 'Vagaro'],
    intent: 'A new client wants to reduce the risk of spending money on a stranger.',
    why: 'This product currently grows by invitation, where trust is borrowed from the person who '
      + 'invited you. Any move toward clients arriving on their own needs a substitute for that '
      + 'trust, and reviews are the one every competitor uses.',
    side: 'client',
    evidence: 'unverified',
    source: 'Category knowledge. No page was fetched; confirm against each service before acting.',
    detect: /\b(review|rating|stars?Rating|testimonial)\b/i,
    recommendation: 'Collect a rating after a completed appointment, and show it on the provider '
      + 'profile once there are enough of them to mean anything.',
    next: 'Decide the minimum count before a rating is shown. One five-star review is worse than '
      + 'none — it looks like a plant.',
    prompt: `Add reviews and ratings to this application.

1. Prompt for a rating only after an appointment whose outcome is completed. A review from
   somebody who did not attend is not a review.
2. Store the rating against the appointment, not only against the provider, so it can be
   audited and so one client cannot rate the same visit twice.
3. Do not display an average until there are at least five, and say "not enough ratings yet"
   rather than showing an empty state that reads as a bad score.
4. Give the provider a right of reply, and never let them delete a review.
5. Show the count beside the average everywhere the average appears.

Acceptance: only completed appointments can be rated; a provider with four ratings shows the
count and no average; a second rating for one appointment is refused.`,
  },
  {
    id: 'deposits',
    capability: 'Take a deposit so a no-show costs the person who caused it',
    competitors: ['Booksy', 'StyleSeat', 'Vagaro'],
    intent: 'A provider wants to stop absorbing the cost of an empty chair.',
    why: 'This product already records a no-show as a distinct outcome, which is more than most '
      + 'record. That data is what prices a deposit, and it is currently used for nothing.',
    side: 'provider',
    evidence: 'unverified',
    source: 'Category knowledge. No page was fetched; confirm against each service before acting.',
    detect: /\b(deposit|holdAmount|prepayment|cancellationFee)\b/i,
    recommendation: 'A flat deposit on the riskiest segment first, refunded into the final '
      + 'payment, with the provider choosing which services require it.',
    next: 'Measure the no-show rate before building. Below a few percent this is not worth the '
      + 'friction it adds.',
    prompt: `Add appointment deposits to this application.

This depends on payment collection existing. Do not build it before that.

1. Let a provider mark a service as requiring a deposit, with an amount they set.
2. Take the deposit at booking, and apply it against the final amount rather than charging it
   separately — the client should experience it as paying early, not paying extra.
3. Define the refund rule in one place and state it to the client before they pay: what
   happens on a cancellation inside the window, outside it, and on a provider cancellation.
   A provider cancelling must always refund in full.
4. Record the deposit and its outcome on the appointment so a dispute has a record.
5. Add a holdout so the effect on booking volume can be measured, not assumed.

Acceptance: a deposit-required service cannot be booked without one; the deposit reduces the
final amount; a provider cancellation refunds automatically; every deposit has an audit trail.`,
  },
  {
    id: 'recurring',
    capability: 'Keep a standing appointment instead of rebooking every time',
    competitors: ['Vagaro', 'Square Appointments', 'Fresha'],
    intent: 'A regular client wants the same slot without thinking about it. A provider wants a '
      + 'predictable book.',
    why: 'Repeat business is what makes a services marketplace compound, and a standing '
      + 'appointment is the strongest form of it — it converts a decision into a default.',
    side: 'both',
    evidence: 'unverified',
    source: 'Category knowledge. No page was fetched; confirm against each service before acting.',
    detect: /\b(recurring|repeatEvery|rrule|standingAppointment|series)\b/i,
    recommendation: 'Offer the next appointment at the cadence the client actually keeps, learned '
      + 'from their history rather than asked for.',
    next: 'Check whether the appointment model can hold a series at all, or whether this is a '
      + 'schema change.',
    prompt: `Add recurring appointments to this application.

1. Model a series rather than copying an appointment N times: a rule, a start, an optional
   end, and exceptions. Copies drift and cannot be edited as a unit.
2. Materialise only the next few instances, not a year of them.
3. Editing one instance must not silently edit the series, and editing the series must ask
   what to do with instances that were already changed by hand.
4. A cancelled instance does not cancel the series.
5. Show the client what they have standing, and make ending it one action.

Acceptance: a weekly series produces the right dates across a month boundary; changing one
instance leaves the rest; ending the series removes only future instances.`,
  },
  {
    id: 'packages',
    capability: 'Buy several sessions at once, or a membership',
    competitors: ['Vagaro', 'Fresha', 'Square Appointments'],
    intent: 'A committed client wants a better rate. A provider wants revenue before the work.',
    why: 'Packages move money forward and lock in repeat visits at the same time, which is why '
      + 'every mature platform in this category sells them. It is also the clearest upgrade from '
      + 'the subscription plans this product already has.',
    side: 'both',
    evidence: 'unverified',
    source: 'Category knowledge. No page was fetched; confirm against each service before acting.',
    detect: /\b(package|bundle|membership|creditsRemaining|sessionPack)\b/i,
    recommendation: 'A pack of sessions with a balance the client can see, redeemed automatically '
      + 'at booking.',
    next: 'Decide expiry before building. Packs that never expire are a liability that sits on '
      + 'the books forever; packs that expire quickly get refund requests.',
    prompt: `Add session packages to this application.

This depends on payment collection existing.

1. Model a pack as a balance of redeemable sessions tied to a client and a provider, with an
   explicit expiry and the rule stated at purchase.
2. Redeem automatically at booking when a balance exists, and show the remaining balance on
   the confirmation.
3. A cancelled appointment inside the window returns the session to the balance.
4. Show the client their balance and its expiry somewhere they will see it without looking.
5. Never let a balance go negative, and refuse a redemption rather than allowing one.

Acceptance: booking with a balance deducts exactly one; cancelling in policy restores it; an
expired pack cannot be redeemed and says so; the balance can never be negative.`,
  },
  {
    id: 'giftcards',
    capability: 'Buy a gift card for somebody else',
    competitors: ['Vagaro', 'Fresha', 'Square Appointments'],
    intent: 'Somebody wants to give this service as a present.',
    why: 'Gift cards acquire a new client who is paid for by an existing one, which is the '
      + 'cheapest acquisition in the category — and styling is a common gift.',
    side: 'client',
    evidence: 'unverified',
    source: 'Category knowledge. No page was fetched; confirm against each service before acting.',
    detect: /\b(giftCard|gift_card|voucher|redeemCode)\b/i,
    recommendation: 'A gift card redeemable against any provider, sold to anyone, redeemed by '
      + 'somebody who may not have an account yet.',
    next: 'Check the legal position first — gift cards are regulated, with rules on expiry and '
      + 'fees that vary by state. This one needs advice before code.',
    prompt: `Add gift cards to this application.

Do not start until somebody has confirmed the legal position: gift card expiry and fees are
regulated federally and by state, and the rules constrain the data model.

1. Model a gift card as a balance with a code, a purchaser, an optional recipient and an
   issue date. Do not add an expiry until the legal answer says what it may be.
2. Let redemption happen before account creation — a recipient without an account is the
   normal case, and forcing signup first loses most of them.
3. Partial redemption leaves a balance; never round it away.
4. Record every redemption against the appointment that used it.
5. Rate-limit code lookup. A short code with no limiting is a brute-force target.

Acceptance: a card can be redeemed by somebody with no account; partial redemption leaves an
exact balance; repeated wrong codes are throttled; every movement is auditable.`,
  },
  {
    id: 'waitlist',
    capability: 'Be told when a fully booked provider has an opening',
    competitors: ['Booksy', 'Fresha'],
    intent: 'A client wants a specific provider and is willing to wait. A provider wants to fill '
      + 'a cancellation.',
    why: 'A cancellation is currently a gap in the day that earns nothing. It is also the only '
      + 'moment where demand exists, supply exists, and neither can find the other.',
    side: 'both',
    evidence: 'unverified',
    source: 'Category knowledge. No page was fetched; confirm against each service before acting.',
    detect: /\b(waitlist|wait_list|standbyList)\b/i,
    recommendation: 'Offer a freed slot to a ranked list within seconds, and let the first to '
      + 'accept take it.',
    next: 'This needs published availability to exist first — without it there is no slot to free.',
    prompt: `Add a waitlist to this application.

This depends on provider availability existing.

1. Let a client join a waitlist for a provider, optionally narrowed to a day or a time of day.
2. When a slot frees, offer it to the list in order, with a short expiry per offer so one
   unresponsive person does not hold it.
3. First acceptance wins; make the claim atomic so two people cannot both be told they got it.
4. Remove somebody from the list once they book, and cap how many offers they can decline
   before dropping off.
5. Record offers and outcomes so the fill rate is measurable.

Acceptance: a freed slot produces offers in order; two simultaneous acceptances result in
exactly one booking; an expired offer moves to the next person; nobody is offered a slot
after they have booked.`,
  },
  {
    id: 'winback',
    capability: 'Be brought back by the provider after a gap, without the provider remembering to',
    competitors: ['Vagaro', 'Fresha'],
    intent: 'A lapsed client would return if asked. A provider wants to notice who has drifted.',
    why: 'The product already holds who saw whom and when. Noticing a client who has not returned '
      + 'is arithmetic on data that exists, and it is the cheapest revenue in any booking product.',
    side: 'provider',
    evidence: 'unverified',
    source: 'Category knowledge. No page was fetched; confirm against each service before acting.',
    detect: /\b(winback|win_back|lapsed|reengage|dormantClient)\b/i,
    recommendation: 'Show the provider who has not booked in longer than their own usual gap, with '
      + 'a message drafted and nothing sent automatically.',
    next: 'Use each client\'s own cadence rather than a fixed number of days. A client who comes '
      + 'twice a year is not lapsed at ninety days.',
    prompt: `Add lapsed-client detection to this application.

1. Compute each client's usual gap between completed appointments with a provider, and flag
   them when the current gap is meaningfully longer than their own.
2. Require at least three completed appointments before computing a cadence. Two points do not
   establish a rhythm.
3. Surface it to the provider as a short list with a drafted message. Draft only — never send
   on the provider's behalf, because the relationship is theirs and a wrong message in their
   name costs them a client.
4. Let a provider dismiss somebody permanently.
5. Record whether a flagged client subsequently booked, so the feature can be measured.

Acceptance: a client with fewer than three appointments is never flagged; a twice-a-year
client is not flagged at ninety days; nothing sends without the provider pressing send.`,
  },
  {
    id: 'group',
    capability: 'Book one provider for several people at one occasion',
    competitors: ['Vagaro'],
    intent: 'A wedding party, a family or a team wants one provider for one event.',
    why: 'Every booking in this product holds exactly one client. An event is worth several times '
      + 'a single appointment, and the schema currently cannot express it at all.',
    side: 'client',
    evidence: 'unverified',
    source: 'Category knowledge. No page was fetched; confirm against each service before acting.',
    detect: /\b(groupBooking|partySize|attendees|eventBooking)\b/i,
    recommendation: 'Let one booking hold several clients and one occasion, priced per person or '
      + 'per event.',
    next: 'Check whether the appointment model can hold more than one client before estimating '
      + 'anything.',
    prompt: `Add group bookings to this application.

1. Let an appointment hold several clients against one occasion, with one organiser who books
   and is responsible for payment unless split explicitly.
2. Each attendee keeps their own record — their own notes, their own outcome — because a
   stylist needs them individually even when the booking is one.
3. Duration and price scale with the party; do not assume they scale linearly.
4. A cancellation by one attendee must not cancel the occasion.
5. Make the organiser's view show who has confirmed.

Acceptance: one booking can hold four attendees; cancelling one leaves the other three; each
attendee has their own outcome; the organiser sees confirmation status per person.`,
  },
  {
    id: 'remote',
    capability: 'Have a consultation without travelling to the provider',
    competitors: ['Fresha', 'Booksy'],
    intent: 'A client wants advice and cannot or will not travel. A provider wants to sell time '
      + 'that does not require a room.',
    why: 'Every appointment in this product is physical, so a provider can only serve people who '
      + 'can reach them. That is a ceiling on supply and demand at the same time, and it is the '
      + 'cheapest one to remove.',
    side: 'both',
    evidence: 'unverified',
    source: 'Category knowledge. No page was fetched; confirm against each service before acting.',
    detect: /\b(video|videoCall|remoteSession|meetingUrl|twilio|agora|daily\.co)\b/i,
    recommendation: 'A lower-priced remote consultation a provider can run between physical '
      + 'appointments.',
    next: 'Decide whether remote is a service type or a property of a service. It changes the '
      + 'booking flow either way.',
    prompt: `Add remote consultations to this application.

1. Make remote a property of a service, not a separate product, so pricing, availability and
   booking all work unchanged.
2. Generate a join link per appointment, valid only around the appointment window, and never
   a permanent room per provider.
3. Show the link to both sides in the same place they already see appointment detail.
4. Handle the no-show case explicitly: the outcome vocabulary already distinguishes it, and a
   remote no-show should be recorded the same way.
5. Do not record or store the session. That is a privacy and consent question nobody has
   answered, and storing it by default is how it becomes one.

Acceptance: a remote booking produces a link that works in its window and not outside it;
both parties see it; the outcome is recorded like any other appointment; nothing is recorded.`,
  },
]

export interface CapabilityGap {
  id: string
  capability: string
  competitors: string[]
  intent: string
  why: string
  side: 'client' | 'provider' | 'both'
  evidence: 'confirmed' | 'unverified'
  source: string
  recommendation: string
  next: string
  prompt: string
  /** How absence was established, in the report's own words. */
  because: string
  /** Where the detector matched, when it did. Empty for a gap. */
  files: string[]
}

export interface GapResult {
  gaps: CapabilityGap[]
  /** Entries POSCHI already satisfies. Listed so the report can say what it
   *  checked and did NOT report, which is the difference between a short list
   *  and a shallow one. */
  present: Array<{ id: string; capability: string; files: string[] }>
  /** Entries with no detector: nobody can test for them automatically. */
  unknown: Array<{ id: string; capability: string }>
}

export interface SourceFile {
  path: string
  text: string
}

/**
 * Which catalogue entries this product does not satisfy.
 *
 * The detector is the dangerous half of a gap analysis: a wrong "absent" here
 * becomes a recommendation to build something that exists. So a match is
 * reported with its files, a non-match is reported as a gap WITH the sentence
 * that says how weak that claim is, and an entry with no detector is neither.
 */
export function findGaps(
  files: readonly SourceFile[],
  catalogue: readonly CapabilityEntry[] = CAPABILITY_CATALOGUE,
): GapResult {
  const gaps: CapabilityGap[] = []
  const present: GapResult['present'] = []
  const unknown: GapResult['unknown'] = []

  for (const entry of catalogue) {
    if (!entry.detect) {
      unknown.push({ id: entry.id, capability: entry.capability })
      continue
    }
    const hits = files.filter((f) => entry.detect!.test(f.text)).map((f) => f.path)
    if (hits.length > 0) {
      present.push({ id: entry.id, capability: entry.capability, files: hits.slice(0, 4) })
      continue
    }
    gaps.push({
      id: entry.id,
      capability: entry.capability,
      competitors: entry.competitors,
      intent: entry.intent,
      why: entry.why,
      side: entry.side,
      evidence: entry.evidence,
      source: entry.source,
      recommendation: entry.recommendation,
      next: entry.next,
      prompt: entry.prompt,
      because: 'Nothing in the files read matches this capability. That means "not in this copy" '
        + 'rather than "not in the product" — confirm against the running product before building.',
      files: [],
    })
  }

  return { gaps, present, unknown }
}
