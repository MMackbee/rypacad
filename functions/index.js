/**
 * Cloud Functions for the RYP Academy portal.
 *
 * Sprint 12 (TEAM.md "Sprint 12 pins", section I) deleted the 2025
 * unauthenticated onRequest endpoints - createPaymentIntent,
 * handlePaymentSuccess, processRefund, notifyWaitlist, sendSMS,
 * sendBookingConfirmation, sendSessionReminder, testCourier, addTokens,
 * useTokens, getUserTokens, linkParentToChild, fundChildAccount - and the
 * 2025-model helpers they wrapped. None of them could ship under a token
 * model: open CORS, no auth, and addTokens wrote balances for any caller.
 *
 * Sprint 13 (pins F, H, I) adds the first two production server-side
 * WRITERS this app has, both under the admin SDK, both in ./portal:
 *
 *   stripeWebhook            portal/stripe.js     - signature-verified,
 *                                                   idempotent on event.id
 *   onSessionBookedDecrease  portal/promotion.js  - waitlist promotion
 *
 * Sprint 14 (contract v2.2) adds the notification pipeline. Every sender is
 * portal/notify.js's `sendNotice`, which is idempotent on the ledger row
 * `notifications/{kind}_{subjectKey}`; the triggers and jobs below only
 * decide WHEN a notice is owed and build its copy (portal/notices.js):
 *
 *   onBookingCreated       bookings onCreate, status 'confirmed'
 *   onBookingCancelled     bookings onUpdate, cancelReason 'session-cancelled'
 *   onHouseholdMembership  households onUpdate, membership.status changed
 *   sessionReminders       daily 17:00 America/Chicago
 *   tokenExpiryReminders   daily 09:00 America/Chicago
 *   sweepWaitlist          daily 06:00 America/Chicago (Sprint 17, v2.5)
 *   mentalCheckinReminders Monday 08:00 America/Chicago (mental, 2026-10-28)
 *
 * Waitlist hardening (owner rulings 2026-10-01) adds one callable,
 * waitlistPositions (portal/waitlist-positions.js), and widens
 * onSessionBookedDecrease: it is the one sessions trigger, and now also
 * answers a raised capacity, an un-cancel and an academy cancel. A waitlist
 * never mints a bonus token.
 *
 *   moveBooking            callable, portal/move.js (booking changes,
 *                          2026-11-11): a family moves a booking in one step
 *   rollTokenAhead         callable, portal/roll-ahead.js (2026-11-16): a
 *                          family books next month with this month's
 *                          leftover token before the month ends
 *   staffCancelBooking     callable, portal/staff-cancel.js (2026-11-12):
 *                          owner or ops cancels a family's bookings on one
 *                          session from staff Billing; token back, no email
 *   staffBookSession       callable, portal/staff-book.js (2026-11-13):
 *                          owner or ops adds an athlete to a session
 *
 * The marketing site's scholarship form posts to submitScholarship
 * (portal/scholarship.js, 2026-10-01): public, origin-checked, validated.
 *
 * The portal's Feedback button calls submitFeedback (portal/feedback.js,
 * 2026-10-15): signed-in, rate-limited, posted to a private Slack channel.
 *
 * The facility door button (2026-11-17) adds unlockDoor (portal/door.js:
 * opens the member door through Avigilon Alta) and signDoorRules
 * (portal/door-rules.js: a family login signs the door rules once).
 *
 * Mental performance consent (2026-11-05, portal/mental-consent.js and
 * portal/mental-consent-request.js) asks at the top of onBookingCreated and
 * in sessionReminders, and adds two functions:
 *
 *   requestMentalConsent   callable, Yannick's "Send a reminder"
 *   onMentalConsentSigned  mentalConsents onCreate, the signed receipt
 *
 * The 2025 `onBookingCreateNotifyChild` is DELETED with them: it read
 * `parentId` / `userId` / `childId`, fields no v1+ booking has ever carried,
 * so it could never fire. `booking-revoked` is NOT a trigger - portal/
 * revoke.js knows the count after its batch and sends one notice per
 * household per Stripe event.
 *
 * Sprint 15 (contract v2.3) retires SMS: the Twilio sender, the YES/NO
 * reply webhook (handleSMSResponse) and the smsLogs sweep (cleanupSMSLogs)
 * are deleted. The phone channel is web push through Firebase Cloud
 * Messaging (portal/push.js, no vendor, no key); email goes through
 * portal/email.js (SMTP or Courier).
 *
 * Single token (owner rulings 2026-09-29/30) adds the 15th function, a
 * guard rules cannot express - one live booking per purchased token:
 *
 *   onSingleTokenSpent     bookings onWrite, portal/single-guard.js
 *
 * `onSessionUpdateNotifyWaitlist` and `notifyWaitlistForSession` are DELETED
 * here: they read `sessions.participants` / `sessions.waitlist` arrays that
 * no v1+ session has ever carried, so the trigger could never fire.
 * portal/promotion.js replaces them against the real `waitlist` collection.
 *
 * THE FUNCTIONS ENTRY POINT IS firebase-functions/v1 ON PURPOSE. In
 * firebase-functions v6 the package's main export is the v2 namespace, where
 * `functions.firestore.document` and `functions.pubsub.schedule` do not
 * exist - requiring this file through the bare 'firebase-functions' specifier
 * threw `functions.firestore.document is not a function` at load, so NOTHING
 * here was deployable. Importing v1 explicitly keeps every kept 2025 trigger
 * behaving exactly as written. Migrating these to v2 is a separate,
 * deliberate change.
 */

'use strict';

const functions = require('firebase-functions/v1');
const admin = require('firebase-admin');

// Initialize Firebase Admin before anything reads Firestore.
admin.initializeApp();

const db = admin.firestore();

const notify = require('./portal/notify');
const notices = require('./portal/notices');
const {memberCancelKey, shouldNoticeBookingCreated, shouldNoticeMemberCancel,
  shouldNoticeMoveReconfirm} = require('./portal/notify-gates');
const jobs = require('./portal/jobs');
const lib = require('./portal/lib');
const contractCheckins = require('./portal/contract-checkins');
const mentalConsent = require('./portal/mental-consent');
const sweep = require('./portal/sweep');
const rollover = require('./portal/rollover');
const {stripeWebhook} = require('./portal/stripe');
const {onSessionBookedDecrease} = require('./portal/promotion');
const {MAIL_SECRETS} = require('./portal/secrets');
const family = require('./portal/family');
const {createCheckoutSession} = require('./portal/checkout');
const {openBillingPortal} = require('./portal/billing-portal');
const {calendlyWebhook} = require('./portal/calendly');
const {waitlistPositions} = require('./portal/waitlist-positions');
const single = require('./portal/single');
const {onSingleTokenSpent} = require('./portal/single-guard');
const {submitScholarship} = require('./portal/scholarship');
const {submitFeedback} = require('./portal/feedback');
const {requestMentalConsent} = require('./portal/mental-consent-request');
const {moveBooking, sendMoveReconfirm} = require('./portal/move');
const {rollTokenAhead} = require('./portal/roll-ahead');
const {staffCancelBooking} = require('./portal/staff-cancel');
const {staffBookSession} = require('./portal/staff-book');
const {unlockDoor} = require('./portal/door');
const {onSeasonReportReleased} = require('./portal/report-ready');
const {signDoorRules} = require('./portal/door-rules');
const {isFreeComp} = require('./portal/move-decide');
const {sessionStarted} = require('./portal/session-time');

// ==========================================================================
// PORTAL SERVER-SIDE WRITERS (Sprint 13, contract v2.1)
// ==========================================================================

exports.stripeWebhook = stripeWebhook;
// The one sessions trigger (waitlist hardening, 2026-10-01): fills a seat
// freed by a cancel, a raised capacity or an un-cancel, and closes the
// waitlist when the academy cancels the session.
exports.onSessionBookedDecrease = onSessionBookedDecrease;
// A family's place on a waitlist, in the order promotion uses (callable).
exports.waitlistPositions = waitlistPositions;
// Single token (rulings 2026-09-29/30): one live booking per purchased token.
exports.onSingleTokenSpent = onSingleTokenSpent;
// A family moves a booking in one transaction (2026-11-11, portal/move.js).
exports.moveBooking = moveBooking;
// A family uses this month's leftover token on a next-month session before
// the month ends (2026-11-16, portal/roll-ahead.js).
exports.rollTokenAhead = rollTokenAhead;
// Owner or ops cancels bookings of one family on one session, token back,
// no email (2026-11-12, portal/staff-cancel.js).
exports.staffCancelBooking = staffCancelBooking;
// Owner or ops adds an athlete to a session (2026-11-13, portal/staff-book.js).
exports.staffBookSession = staffBookSession;

// ==========================================================================
// SPRINT 20 LAUNCH (contract v3.0.1): instant sign-up, child-login claim,
// Checkout Sessions, Calendly. Handlers live in ./portal; this file exports
// the functions and nothing else (the secret lists stay in
// ./portal/secrets). Secret binding (spec 8): every function declares its
// secrets with runWith - a 1st-gen function sees only what it declares.
// ==========================================================================

exports.createFamily = family.createFamily;
exports.addAthletes = family.addAthletes;
exports.claimInvite = family.claimInvite;
exports.createCheckoutSession = createCheckoutSession;
exports.openBillingPortal = openBillingPortal;
exports.calendlyWebhook = calendlyWebhook;
// The public website's scholarship form (owner 2026-10-01): a public POST
// that stores the application and emails the director. It is not part of
// the portal's contract and no client rule opens its collection.
exports.submitScholarship = submitScholarship;
// The portal's Feedback button (owner 2026-10-15): a signed-in callable that
// posts a note and a screenshot to a private Slack channel. It binds
// SLACK_FEEDBACK_TOKEN, which must exist before any functions deploy.
exports.submitFeedback = submitFeedback;
// Mental performance consent (2026-11-05): Yannick's reminder callable and
// the receipt for a portal signature. Both send mail.
exports.requestMentalConsent = requestMentalConsent;
exports.onMentalConsentSigned = mentalConsent.onMentalConsentSigned;
// Intake reports (hq card 42, 2026-11-30): one email when the owner releases
// a family's report. Binds the mail secrets.
exports.onSeasonReportReleased = onSeasonReportReleased;
// The facility door button (2026-11-17): unlockDoor binds ALTA_UNLOCK_URL,
// which must exist before any functions deploy that includes it.
exports.unlockDoor = unlockDoor;
exports.signDoorRules = signDoorRules;

// ==========================================================================
// NOTIFICATION TRIGGERS (Sprint 14, contract v2.2)
// ==========================================================================

/**
 * One document body, or null.
 * @param {string} collection The collection.
 * @param {?string} id The document id.
 * @return {!Promise<?Object>} The body or null.
 */
async function docBody(collection, id) {
  if (!id) return null;
  const snap = await db.collection(collection).doc(id).get();
  return snap.exists ? snap.data() : null;
}

/**
 * The expiry date of the grace token minted for one athlete by one
 * session's cancellation, when one exists. Two equality filters need no
 * composite index.
 * @param {?string} athleteId The athlete.
 * @param {?string} sessionId The cancelled session.
 * @return {!Promise<?string>} `'YYYY-MM-DD'`, or null when none was minted.
 */
async function graceExpiryFor(athleteId, sessionId) {
  if (!athleteId || !sessionId) return null;
  const snap = await db.collection('graceTokens')
      .where('athleteId', '==', athleteId)
      .where('sourceSessionId', '==', sessionId)
      .get();
  const dates = snap.docs
      .map((d) => (d.data() || {}).expiresAt)
      .filter(Boolean)
      .sort();
  return dates.length > 0 ? dates[0] : null;
}

/**
 * A household's effective membership status; absent == active (DATA-MODEL
 * households.membership).
 * @param {?Object} household A `households/{id}` document body.
 * @return {string} The status.
 */
function membershipStatus(household) {
  const status = household && household.membership &&
      household.membership.status;
  return status || 'active';
}

/**
 * A confirmed booking was created: tell the athlete and their parents.
 *
 * A PROMOTION IS NOT THIS NOTICE. portal/promotion.js writes its booking
 * with `promotedFromWaitlist: true` and `createdBy: 'system'` and sends
 * 'promoted' itself, so this trigger steps over it - otherwise a promoted
 * family would get two messages about one seat.
 *
 * NOR IS A REPEAT WEEKLY COPY. The portal's bookRecurring writes each week
 * with `createdVia: 'repeat'`: the family just saw the on-screen summary,
 * so a six-week repeat no longer sends six notices at once (owner report
 * 2026-09-30); the auto-booking feature will send a weekly digest instead.
 * Every gate lives in portal/notify-gates.js, unit-tested.
 */
exports.onBookingCreated = functions
    .runWith({secrets: MAIL_SECRETS})
    .firestore
    .document('bookings/{bookingId}')
    .onCreate(async (snap, context) => {
      const booking = snap.data() || {};
      // Mental consent (2026-11-05): its own gate, BEFORE the
      // booking-confirmed gate, which skips every Calendly booking.
      try {
        await mentalConsent.onMentalBookingCreated({booking,
          bookingId: context.params.bookingId, store: db, now: new Date()});
      } catch (err) {
        console.error('onBookingCreated consent error:', err);
      }
      if (!shouldNoticeBookingCreated(booking)) return null;
      try {
        const [session, athlete] = await Promise.all([
          docBody('sessions', booking.sessionId),
          docBody('athletes', booking.athleteId),
        ]);
        const copy = notices.bookingConfirmed({athlete, session, booking,
          started: sessionStarted(session, new Date())});
        await notify.sendNotice({
          kind: 'booking-confirmed',
          category: 'schedule',
          householdId: booking.householdId || null,
          athleteId: booking.athleteId || null,
          sessionId: booking.sessionId || null,
          bookingId: context.params.bookingId,
          subjectKey: context.params.bookingId,
          title: copy.title,
          body: copy.body,
        });
      } catch (err) {
        console.error('onBookingCreated error:', err);
      }
      return null;
    });

/**
 * The academy cancelled a whole session: tell everyone who was booked into
 * it, and name the bonus token's expiry when one was minted for them.
 *
 * A member's own single cancel (`cancelReason == 'member'`) sends the
 * 'booking-cancelled' receipt instead; one week of a series cancel
 * (`cancelledVia == 'series'`) sends nothing. A billing revoke is one
 * household notice from portal/revoke.js, not one per booking.
 * A move onto a row cancelled earlier is confirmed here (portal/move.js).
 */
exports.onBookingCancelled = functions
    .runWith({secrets: MAIL_SECRETS})
    .firestore
    .document('bookings/{bookingId}')
    .onUpdate(async (change, context) => {
      const before = change.before.data() || {};
      const after = change.after.data() || {};
      // moveBooking or staffBookSession re-confirmed a row cancelled
      // earlier: no create trigger fires for it, so its booking-confirmed
      // notice goes from here.
      if (shouldNoticeMoveReconfirm(before, after)) {
        await sendMoveReconfirm(context.params.bookingId, after);
        return null;
      }
      if (before.status !== 'confirmed' || after.status !== 'cancelled') {
        return null;
      }
      // A Calendly cancellation is Calendly's own email (spec 6.2).
      if (after.cancelledBy === 'calendly') return null;
      // Two different cancellations reach this trigger. The academy
      // cancelling a block mints a bonus token and says so; a family
      // cancelling their own booking gets a plain receipt (owner ruling,
      // 2026-09-22). `cancelReason` is the only honest way to tell them
      // apart - the rules pin it to 'member' for a self-cancel.
      const byMember = after.cancelReason === 'member';
      if (!byMember && after.cancelReason !== 'session-cancelled') return null;
      if (byMember) {
        // One week of a series cancel (cancelledVia 'series') sends nothing:
        // the family saw one summary on screen, not a notice per week. A
        // single cancel still sends (portal/notify-gates.js, unit-tested).
        if (!shouldNoticeMemberCancel(after)) return null;
        try {
          const [session, athlete] = await Promise.all([
            docBody('sessions', after.sessionId),
            docBody('athletes', after.athleteId),
          ]);
          const copy = notices.bookingCancelled({athlete, session,
            singleToken: single.isSingleTokenId(after.graceTokenId),
            rolledToken: rollover.isRolloverTokenId(after.graceTokenId),
            comp: isFreeComp(after), elite: after.chargedFrom === 'elite'});
          await notify.sendNotice({
            kind: 'booking-cancelled',
            category: 'schedule',
            householdId: after.householdId || null,
            athleteId: after.athleteId || null,
            sessionId: after.sessionId || null,
            bookingId: context.params.bookingId,
            // One receipt per cancel (portal/notify-gates.js).
            subjectKey: memberCancelKey(context.params.bookingId, before,
                after),
            title: copy.title,
            body: copy.body,
          });
        } catch (err) {
          console.error('onBookingCancelled (member) error:', err);
        }
        return null;
      }
      try {
        const [session, athlete, graceExpiresAt] = await Promise.all([
          docBody('sessions', after.sessionId),
          docBody('athletes', after.athleteId),
          graceExpiryFor(after.athleteId, after.sessionId),
        ]);
        const copy = notices.sessionCancelled({
          athlete, session, graceExpiresAt,
          tokenReturned: single.isSingleTokenId(after.graceTokenId),
        });
        await notify.sendNotice({
          kind: 'session-cancelled',
          category: 'schedule',
          householdId: after.householdId || null,
          athleteId: after.athleteId || null,
          sessionId: after.sessionId || null,
          bookingId: context.params.bookingId,
          subjectKey: context.params.bookingId,
          title: copy.title,
          body: copy.body,
        });
      } catch (err) {
        console.error('onBookingCancelled error:', err);
      }
      return null;
    });

/**
 * `households.membership.status` changed: tell the parents.
 *
 * The ledger id carries `context.eventId` - the trigger's own retry-stable
 * id - so a Firestore redelivery of the same change sends nothing twice,
 * while a genuine second flip (past_due -> lapsed) is its own notice.
 * 'active' only speaks after a freeze or a lapse; nothing else to say.
 */
exports.onHouseholdMembership = functions
    .runWith({secrets: MAIL_SECRETS})
    .firestore
    .document('households/{householdId}')
    .onUpdate(async (change, context) => {
      const before = membershipStatus(change.before.data());
      const after = membershipStatus(change.after.data());
      if (before === after) return null;
      if (after === 'active' &&
          before !== 'past_due' && before !== 'lapsed') {
        return null;
      }
      const copy = notices.membership({status: after});
      if (!copy) return null;
      try {
        const householdId = context.params.householdId;
        await notify.sendNotice({
          kind: 'membership',
          category: 'billing',
          householdId,
          athleteId: null,
          subjectKey: `${householdId}_${context.eventId}`,
          title: copy.title,
          body: copy.body,
        });
      } catch (err) {
        console.error('onHouseholdMembership error:', err);
      }
      return null;
    });

// ==========================================================================
// SCHEDULED NOTIFICATION JOBS (Sprint 14)
// ==========================================================================

/**
 * Daily 17:00 America/Chicago - tomorrow's confirmed bookings. The body is
 * portal/jobs.js's plain function so the emulator harness can run it with a
 * fixed clock; scheduled functions never fire in the emulator.
 */
exports.sessionReminders = functions
    .runWith({secrets: MAIL_SECRETS})
    .pubsub
    .schedule('0 17 * * *')
    .timeZone('America/Chicago')
    .onRun(async () => {
      try {
        await jobs.runSessionReminders({now: new Date(), db});
      } catch (err) {
        console.error('sessionReminders error:', err);
      }
      return null;
    });

/**
 * Daily 09:00 America/Chicago - period tokens and bonus tokens expiring in
 * exactly three days.
 */
exports.tokenExpiryReminders = functions
    .runWith({secrets: MAIL_SECRETS})
    .pubsub
    .schedule('0 9 * * *')
    .timeZone('America/Chicago')
    .onRun(async () => {
      try {
        await jobs.runTokenExpiryReminders({now: new Date(), db});
      } catch (err) {
        console.error('tokenExpiryReminders error:', err);
      }
      return null;
    });

/**
 * Yannick's check-in reminder (2026-10-28): Monday 08:00 America/Chicago,
 * one email to the role-'mental' user naming every athlete overdue for a
 * check-in; nothing while config/contract.enabled is false.
 */
exports.mentalCheckinReminders = functions
    .runWith({secrets: MAIL_SECRETS})
    .pubsub
    .schedule('0 8 * * 1')
    .timeZone('America/Chicago')
    .onRun(async () => {
      try {
        const out = await contractCheckins.remindMentalCheckins({
          db, today: lib.todayISO(new Date())});
        console.log('mentalCheckinReminders:', JSON.stringify(out));
      } catch (err) {
        console.error('mentalCheckinReminders error:', err);
      }
      return null;
    });

/**
 * Daily 00:05 America/Chicago - one-month rollover (owner ruling
 * 2026-11-15): every paid monthly token athlete gets the tokens left unused
 * in the period that just ended as rolled-over tokens, good through the
 * period now running (portal/rollover.js). It runs every day, not only on
 * the 1st: periods can start on other days, and each run looks at the ended
 * period again, so a late change or a failed run is picked up the next
 * night. A run with nothing new writes nothing. Sends no mail.
 */
exports.tokenRollover = functions
    // One athlete at a time, a few reads each: well past the 60 s default
    // once the academy is full. A run cut short heals on the next one.
    .runWith({timeoutSeconds: 540})
    .pubsub
    .schedule('5 0 * * *')
    .timeZone('America/Chicago')
    .onRun(async () => {
      try {
        await rollover.runTokenRollover({now: new Date(), db});
      } catch (err) {
        console.error('tokenRollover error:', err);
      }
      return null;
    });

/**
 * Daily 06:00 America/Chicago - close every waitlist entry whose session
 * date has passed: delete the entry, which frees the token it held, and
 * notify. Nothing is minted (owner ruling 2026-10-01; portal/sweep.js).
 * The manual scripts/sweep-waitlist.mjs does the delete by hand.
 */
exports.sweepWaitlist = functions
    .runWith({secrets: MAIL_SECRETS})
    .pubsub
    .schedule('0 6 * * *')
    .timeZone('America/Chicago')
    .onRun(async () => {
      try {
        await sweep.runWaitlistSweep({now: new Date(), db});
      } catch (err) {
        console.error('sweepWaitlist error:', err);
      }
      return null;
    });
