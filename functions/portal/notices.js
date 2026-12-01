/**
 * The per-kind notice copy (contract v2.2, TEAM.md Sprint 14 "Kinds").
 *
 * One builder per kind, each returning `{title, body}` for
 * `notify.sendNotice`. Copy is built from the SESSION document (`label`,
 * `date`, `time`, `type`) and the athlete's name - never from a booking's
 * 2025 fields (`sessionData`, `sessionType`, `time`, `location`), which no
 * v1+ booking carries.
 *
 * `title` is the email subject line and the ledger row's label; `body` is
 * the sentence the pin's table fixes, and is what an SMS sends verbatim.
 *
 * NAMES: the pin asks for the athlete's `firstName`, but `athletes` has no
 * such field in DATA-MODEL (or anywhere in the tree) - `name` is the only
 * one, and it holds a first name on every seeded and provisioned athlete.
 * `firstNameOf` therefore reads `firstName` when some future document does
 * carry it and otherwise takes the first word of `name`, so the copy is
 * right either way and nothing has to be backfilled.
 *
 * SINGLE TOKEN (owner rulings 2026-09-29/30): a purchased session token is
 * good through the last day of the season, so the variants below that speak
 * about one (`singleToken`, `tokenReturned`, reason 'single-purchase',
 * `bookingReleased`) never say "this period" and never promise a bonus
 * token. Every other body is byte-identical to before. A closed waitlist
 * needs no variant: it mints nothing for anyone (ruling 2026-10-01).
 */

'use strict';

const {SEASON_END} = require('./single');

/**
 * Booking changes (2026-11-11): a family may cancel or move a booking in
 * the app until the session starts. Ends `booking-confirmed` (not a 1:1
 * with Yannick) and `promoted`.
 * @const {string}
 */
const CANCEL_OR_MOVE =
    ' You can cancel or move it in the app any time before it starts.';

/**
 * Display names for a session with no `label` of its own. The type id stays
 * 'tournament'; families read "Tour event" (owner naming rule, 2026-09-30).
 * @const
 */
const TYPE_LABELS = {
  training: 'Training',
  tournament: 'Tour event',
  phil: 'Performance with Phil',
  mental: 'Mental session',
  adult: 'Adult block',
};

const dayFormat = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

/**
 * An athlete's first name for copy.
 * @param {?Object} athlete An `athletes/{id}` document body.
 * @return {string} A first name, or 'Your athlete' when unknown.
 */
function firstNameOf(athlete) {
  const raw = (athlete && (athlete.firstName || athlete.name)) || '';
  const first = String(raw).trim().split(/\s+/)[0];
  return first || 'Your athlete';
}

/**
 * A `'YYYY-MM-DD'` date as `'Wed, Nov 11'`. Formatted off UTC noon so no
 * timezone can shift the day, the same arithmetic `lib.periodFor` uses.
 * @param {?string} dateISO `'YYYY-MM-DD'`.
 * @return {string} The formatted day, or '' when the input is unusable.
 */
function dayLabel(dateISO) {
  const [y, m, d] = String(dateISO || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  return dayFormat.format(new Date(Date.UTC(y, m - 1, d, 12)));
}

/**
 * What to call a session in copy: its real event name when it has one,
 * otherwise a plain label for its type.
 * @param {?Object} session A `sessions/{id}` document body.
 * @return {string} A display label.
 */
function sessionLabel(session) {
  const s = session || {};
  return s.label || TYPE_LABELS[s.type] || 'Training';
}

/**
 * The session's start time exactly as stored (e.g. '3:00 PM').
 * @param {?Object} session A `sessions/{id}` document body.
 * @return {string} The time string, or ''.
 */
function timeLabel(session) {
  return (session && session.time) || '';
}

/**
 * "<label>, <day> at <time>", dropping whichever parts are missing.
 * @param {?Object} session A `sessions/{id}` document body.
 * @return {string} The session phrase.
 */
function sessionPhrase(session) {
  const day = dayLabel(session && session.date);
  const time = timeLabel(session);
  const when = [day, time].filter(Boolean).join(' at ');
  return [sessionLabel(session), when].filter(Boolean).join(', ');
}

/**
 * The clause naming who is actually walking in. Only a Yannick 1:1 can
 * carry `attendee: 'parent'` (contract v2.1, and the rules enforce it), so
 * this is '' for every other booking and that copy is unchanged.
 * @param {?Object} booking A `bookings/{id}` document body.
 * @return {string} The clause, or ''.
 */
function attendeeNote(booking) {
  return booking && booking.attendee === 'parent' ?
      ' A parent is attending this one.' : '';
}

/**
 * kind `booking-confirmed`. Ends with the cancel-or-move line, except for a
 * 1:1 with Yannick (`type: 'mental'`), whose own terms stand, and for a
 * session that had already started when the notice went out (a staff add
 * into today's or an earlier session, 2026-11-13), where the line is false.
 * @param {{athlete: ?Object, session: ?Object, booking: (?Object|undefined),
 *     started: (boolean|undefined)}} args Copy inputs.
 * @return {{title: string, body: string}} The notice.
 */
function bookingConfirmed(args) {
  const name = firstNameOf(args.athlete);
  const mental = Boolean(args.session) && args.session.type === 'mental';
  const tail = mental || args.started === true ? '' : CANCEL_OR_MOVE;
  return {
    title: 'Session booked',
    body: `${name} is booked: ${sessionPhrase(args.session)}.` +
        attendeeNote(args.booking) + tail,
  };
}

/**
 * kind `promoted` - a waitlist spot opened and was auto-confirmed. Says what
 * happened: the athlete is booked, a token was used, and it can still be
 * cancelled or moved until the start (owner rulings 2026-10-01 and
 * 2026-11-11). Elite has no tokens, so `elite` drops the token sentence.
 * @param {{athlete: ?Object, session: ?Object, booking: (?Object|undefined),
 *     elite: (boolean|undefined)}} args Copy inputs.
 * @return {{title: string, body: string}} The notice.
 */
function promoted(args) {
  const name = firstNameOf(args.athlete);
  return {
    title: 'A spot opened up',
    body: `A spot opened - ${name} is now booked for ` +
        `${sessionPhrase(args.session)}.` + attendeeNote(args.booking) +
        (args.elite ? '' : ' One token was used.') + CANCEL_OR_MOVE,
  };
}

/**
 * kind `booking-cancelled` - the FAMILY cancelled it themselves (owner
 * ruling, 2026-09-22: send a receipt, so the other parent sees it too).
 * Deliberately plain: the screen already confirmed it, so this is a record,
 * not news. Says the token came back, because that is the thing a family
 * wants confirmed in writing. A booking paid with a purchased single token
 * (`singleToken`) gets that token back until season end, not "this period".
 * A free comp (`comp`) or an Elite booking (`elite`, the booking's own
 * charge) spent no token, so its receipt ends at "was cancelled." (spec
 * 2026-11-11: comp and Elite copy never mentions a token).
 * @param {{athlete: ?Object, session: ?Object,
 *     singleToken: (boolean|undefined), rolledToken: (boolean|undefined),
 *     comp: (boolean|undefined), elite: (boolean|undefined)}} args Copy
 *     inputs. `rolledToken`: the booking was paid with a rolled-over token
 *     (owner ruling 2026-11-15), which comes back with the same use-by date.
 * @return {{title: string, body: string}} The notice.
 */
function bookingCancelled(args) {
  const name = firstNameOf(args.athlete);
  const lead = `${name}'s booking for ${sessionPhrase(args.session)} was ` +
      'cancelled.';
  if (args.comp || args.elite) return {title: 'Booking cancelled', body: lead};
  let back = 'The token is back in this period.';
  if (args.singleToken) {
    back = 'The session token is back - good through ' +
        `${dayLabel(SEASON_END)}.`;
  } else if (args.rolledToken) {
    back = 'The rolled-over token is back - its use-by date has not changed.';
  }
  return {title: 'Booking cancelled', body: `${lead} ${back}`};
}

/**
 * kind `session-cancelled` - the academy cancelled the block. The grace
 * token sentence is omitted when no token was minted for this session. A
 * booking paid with a purchased single token mints no bonus: the token
 * itself comes back (`tokenReturned`).
 * @param {{athlete: ?Object, session: ?Object, graceExpiresAt: ?string,
 *     tokenReturned: (boolean|undefined)}} args Copy inputs.
 * @return {{title: string, body: string}} The notice.
 */
function sessionCancelled(args) {
  const name = firstNameOf(args.athlete);
  const day = dayLabel(args.session && args.session.date);
  const where = day ? ` on ${day}` : '';
  let body = `${sessionLabel(args.session)}${where} was cancelled by the ` +
      'academy.';
  if (args.graceExpiresAt) {
    body += ` A bonus token was added to ${name}'s account ` +
        `(expires ${dayLabel(args.graceExpiresAt)}).`;
  }
  if (args.tokenReturned) {
    body += ` ${name}'s session token was returned - use it on another ` +
        'session.';
  }
  return {title: 'Session cancelled', body};
}

/**
 * kind `booking-released` - the double-spend guard (portal/single-guard.js)
 * cancelled a booking whose purchased session token was already spent on
 * another live booking.
 * @param {{athlete: ?Object, session: ?Object}} args Copy inputs.
 * @return {{title: string, body: string}} The notice.
 */
function bookingReleased(args) {
  const name = firstNameOf(args.athlete);
  return {
    title: 'Booking released',
    body: `${name}'s booking for ${sessionPhrase(args.session)} was ` +
        'released because its session token was already used for another ' +
        'booking. Buy another token to book it again.',
  };
}

/**
 * kind `booking-revoked` - ONE notice per household per billing event, not
 * one per booking.
 * @param {{count: number, reason: ?string}} args The batch the revoke
 *     cancelled and why ('lapsed' | 'downgrade').
 * @return {{title: string, body: string}} The notice.
 */
function bookingRevoked(args) {
  const count = Number(args.count || 0);
  const noun = count === 1 ? 'booking was' : 'bookings were';
  const why = args.reason === 'downgrade' ?
      'the membership plan changed' :
      'the membership lapsed';
  return {
    title: 'Upcoming bookings released',
    body: `${count} upcoming ${noun} released because ${why}. ` +
        'Book again once payment resumes.',
  };
}

/**
 * kind `reminder-24h` - tomorrow's confirmed booking.
 * @param {{athlete: ?Object, session: ?Object, booking: (?Object|undefined)}}
 *     args Copy inputs.
 * @return {{title: string, body: string}} The notice.
 */
function reminder24h(args) {
  const name = firstNameOf(args.athlete);
  const time = timeLabel(args.session);
  const when = time ? ` at ${time}` : '';
  return {
    title: 'Session tomorrow',
    body: `Reminder: ${name} has ${sessionLabel(args.session)} ` +
        `tomorrow${when}.` + attendeeNote(args.booking),
  };
}

/**
 * kind `tokens-expiring` - the period ends in EXPIRY_LEAD_DAYS days (7
 * since the 2026-09-22 ruling) with tokens left.
 * @param {{athlete: ?Object, left: number, periodEnd: string}} args Copy
 *     inputs.
 * @return {{title: string, body: string}} The notice.
 */
function tokensExpiring(args) {
  const name = firstNameOf(args.athlete);
  const left = Number(args.left || 0);
  const noun = left === 1 ? 'token' : 'tokens';
  if (args.rollsUntil) {
    return {
      title: 'Unused tokens roll over',
      body: `${name} has ${left} ${noun} left for sessions through ` +
          `${dayLabel(args.periodEnd)}. Unused tokens roll over for one ` +
          `more month - use them by ${dayLabel(args.rollsUntil)}.`,
    };
  }
  return {
    title: 'Tokens expiring soon',
    body: `${name} has ${left} ${noun} left that expire ` +
        `${dayLabel(args.periodEnd)}. Book before then.`,
  };
}

/**
 * kind `grace-expiring`, rolled-over tokens (owner ruling 2026-11-15): the
 * tokens left unused last period are in their last week. One notice for
 * however many the athlete still holds.
 * @param {{athlete: ?Object, count: number, expiresAt: string}} args Copy
 *     inputs.
 * @return {{title: string, body: string}} The notice.
 */
function rolloverExpiring(args) {
  const name = firstNameOf(args.athlete);
  const count = Number(args.count || 0);
  const one = count === 1;
  const what = one ? '1 rolled-over token' : `${count} rolled-over tokens`;
  return {
    title: 'Rolled-over tokens expiring',
    body: `${name} has ${what} to use by ${dayLabel(args.expiresAt)}. ` +
        `${one ? 'It does' : 'They do'} not roll over again.`,
  };
}

/**
 * kind `grace-expiring` - an unconsumed bonus token expires in
 * EXPIRY_LEAD_DAYS days (7). A purchased single token (reason
 * 'single-purchase') expires on the last day of the season.
 * @param {{athlete: ?Object, expiresAt: string,
 *     reason: (?string|undefined)}} args Copy inputs.
 * @return {{title: string, body: string}} The notice.
 */
function graceExpiring(args) {
  const name = firstNameOf(args.athlete);
  if (args.reason === 'single-purchase') {
    return {
      title: 'Session token expiring',
      body: `${name}'s unused session token expires ` +
          `${dayLabel(args.expiresAt)}, the last day of the season.`,
    };
  }
  return {
    title: 'Bonus token expiring',
    body: `${name}'s bonus token expires ${dayLabel(args.expiresAt)}.`,
  };
}

/**
 * kind `membership` - the three bodies the pin fixes, one per status the
 * household moved to.
 * @param {{status: string}} args The NEW `households.membership.status`.
 * @return {?{title: string, body: string}} The notice, or null for a status
 *     with no member-facing message.
 */
function membership(args) {
  const status = args && args.status;
  if (status === 'past_due') {
    return {
      title: 'Payment problem',
      body: 'A payment didn\'t go through — new bookings are paused until ' +
          'it clears.',
    };
  }
  if (status === 'lapsed') {
    return {
      title: 'Membership lapsed',
      body: 'Membership lapsed — upcoming bookings were released.',
    };
  }
  if (status === 'active') {
    return {
      title: 'Payment received',
      body: 'Payment received — booking is open again.',
    };
  }
  return null;
}

/**
 * kind `waitlist-expired` - the session passed without a spot. Nothing is
 * minted (owner ruling 2026-10-01): the held token is simply free again.
 * Elite holds no token, so `elite` drops that sentence.
 * @param {{athlete: ?Object, session: ?Object, elite: (boolean|undefined)}}
 *     args Copy inputs.
 * @return {{title: string, body: string}} The notice.
 */
function waitlistExpired(args) {
  const name = firstNameOf(args.athlete);
  return {
    title: 'Waitlist closed',
    body: `The waitlist for ${sessionPhrase(args.session)} closed without ` +
        `a spot for ${name}.` +
        (args.elite ? '' : ' The token held for it is free to use again.'),
  };
}

/**
 * kind `session-cancelled`, for a family that was WAITING on the session
 * the academy cancelled (a booked family gets `sessionCancelled` above).
 * @param {{athlete: ?Object, session: ?Object, elite: (boolean|undefined)}}
 *     args Copy inputs.
 * @return {{title: string, body: string}} The notice.
 */
function waitlistCancelled(args) {
  const name = firstNameOf(args.athlete);
  return {
    title: 'Session cancelled',
    body: `${sessionPhrase(args.session)} was cancelled by the academy. ` +
        `${name} was on its waitlist` +
        (args.elite ? '.' : '; the token held for it is free to use again.'),
  };
}

/** Why a waiting athlete could not be booked, in plain words. */
const REMOVED_REASONS = {
  'membership-inactive': 'the membership payment is not up to date',
  'no-package': 'no membership package is set',
  'no-tokens-left': 'no tokens are left for that period',
  'outside-window': 'that date is not open for booking yet',
};

/** What Elite may hold one of per day, by session type. */
const ONE_A_DAY = {
  training: 'training block',
  tournament: 'Tour event',
  phil: 'Performance with Phil session',
};

/**
 * kind `waitlist-removed` - a seat opened and this athlete was next, but a
 * check a normal booking applies refused it, so the entry was removed.
 * @param {{athlete: ?Object, session: ?Object, reason: ?string}} args Copy
 *     inputs; `reason` is the promotion gate that failed.
 * @return {{title: string, body: string}} The notice.
 */
function waitlistRemoved(args) {
  const name = firstNameOf(args.athlete);
  const type = args.session && args.session.type;
  const limit = args.session && args.session.maxHandicap;
  const why = args.reason === 'one-per-day' ?
      `Elite includes one ${ONE_A_DAY[type] || ONE_A_DAY.training} a day ` +
          'and one is already booked that day' :
      args.reason === 'handicap-reserved' && Number.isInteger(limit) ?
      `that block is reserved for handicaps of ${limit} or better` :
      REMOVED_REASONS[args.reason] || 'the booking did not go through';
  return {
    title: 'Removed from waitlist',
    body: `${name} was next on the waitlist for ` +
        `${sessionPhrase(args.session)} but could not be booked: ${why}.`,
  };
}

/**
 * kind `membership`, subject `${athleteId}_paid` - an athlete's first
 * `billing.status: 'active'` (spec 4.3). Copy 9.5.
 * @param {{bookingOpen: boolean}} args Whether `lib.bookingOpen` is true
 *     for this athlete's package right now.
 * @return {{title: string, body: string}} The notice.
 */
function paymentReceived(args) {
  const open = Boolean(args && args.bookingOpen);
  // QA 2026-09-30: a family paying for several children got identical
  // notices, so the child is named when known.
  const name = args && args.athleteName ?
      firstNameOf({name: args.athleteName}) : null;
  const who = name ? `Payment received for ${name}` : 'Payment received';
  const ready = name ? `${name} is all set to book.` :
      'you\'re all set to book.';
  return {
    title: who,
    body: open ? `${who} — ${ready}` :
      `${who} — booking opens Sat, Oct 10 at 7 AM.`,
  };
}

/**
 * kind `report-ready` (hq card 42) - a released intake report. No rating,
 * note, number or last name: the notice only says it is there.
 * @param {{athlete: ?Object, grouping: (string|undefined)}} args The athlete;
 *     grouping 'household' names no athlete.
 * @return {{title: string, body: string}} The notice.
 */
function reportReady(args) {
  if (args && args.grouping === 'household') {
    return {title: 'Your intake reports are ready', body: 'Your family\'s ' +
        'intake reports from RYP Academy are ready. Sign in to the portal ' +
        'to read them.'};
  }
  const name = firstNameOf(args && args.athlete);
  return {title: `${name}'s intake report is ready`, body: `${name}'s intake ` +
      'report from RYP Academy is ready. Sign in to the portal to read it.'};
}

module.exports = {
  TYPE_LABELS,
  attendeeNote,
  bookingCancelled,
  bookingConfirmed,
  bookingReleased,
  bookingRevoked,
  dayLabel,
  firstNameOf,
  graceExpiring,
  membership,
  paymentReceived,
  promoted,
  reminder24h,
  reportReady,
  rolloverExpiring,
  sessionCancelled,
  sessionLabel,
  sessionPhrase,
  timeLabel,
  tokensExpiring,
  waitlistCancelled,
  waitlistExpired,
  waitlistRemoved,
};
