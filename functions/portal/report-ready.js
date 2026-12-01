/**
 * The email for a released intake report (hq card 42, 2026-11-30).
 * `athletes/{athleteId}/seasonReports/{reportId}` updates: when `status` goes
 * from anything else to 'released' the family is told, through
 * `notify.sendNotice` (called on the module so the tests can replace it).
 * Every other update - a pull-back, an edit, a second write to a released
 * report - does nothing.
 *
 * THE AUDIENCE. The notice names the household and NO athlete, so
 * `notify.resolveRecipients` takes its household branch
 * (`parentsForHousehold`): the household's parent accounts plus the 18+
 * member who signed up for themselves, never a child's own login. Category
 * 'progress', so it follows the family's "Progress summaries" setting.
 *
 * ONCE. The ledger row is `report-ready_<subjectKey>`. REPORT_EMAIL_GROUPING
 * picks the key: 'athlete' is one email per athlete's report, 'household'
 * one per family and report. Either way a pull-back and a second release
 * find the row and send nothing. Change one, change both: the page's copy
 * is reportReady below (its 'household' wording names no athlete).
 */

'use strict';

const functions = require('firebase-functions/v1');
const admin = require('firebase-admin');
const notify = require('./notify');
const notices = require('./notices');
const {MAIL_SECRETS} = require('./secrets');

/** 'athlete' or 'household'. @const {string} */
const REPORT_EMAIL_GROUPING = 'athlete';

/**
 * The notice copy for a released report. No rating, note, number or last
 * name: it only says the report is there. Lives here, not in notices.js,
 * which stays as the other triggers use it.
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
  const name = notices.firstNameOf(args && args.athlete);
  return {title: `${name}'s intake report is ready`, body: `${name}'s intake ` +
      'report from RYP Academy is ready. Sign in to the portal to read it.'};
}

/**
 * The notice's subject key for a grouping.
 * @param {string} grouping 'athlete' or 'household'.
 * @param {{athleteId: string, householdId: string, reportId: string}} ids
 *     The report's athlete, household and id.
 * @return {string} `<athleteId>_<reportId>` or `<householdId>_<reportId>`.
 */
function subjectKeyFor(grouping, ids) {
  const who = grouping === 'household' ? ids.householdId : ids.athleteId;
  return `${who}_${ids.reportId}`;
}

/**
 * One document body, or null (no read for a missing or unsafe id).
 * @param {!Object} store An admin Firestore.
 * @param {string} collection The collection.
 * @param {?string} id The document id, or a path under the collection when
 *     `nested` is true (the caller has checked each part).
 * @param {boolean=} nested Whether `id` is a path under the collection.
 * @return {!Promise<?Object>} The body, or null.
 */
async function bodyOf(store, collection, id, nested) {
  if (typeof id !== 'string' || id.length === 0 ||
      (!nested && id.includes('/'))) {
    return null;
  }
  const snap = await store.collection(collection).doc(id).get();
  return snap.exists ? snap.data() || {} : null;
}

/**
 * The handler over injected dependencies.
 * @param {{before: {data: function(): ?Object},
 *     after: {data: function(): ?Object}}} change The update.
 * @param {{params: {athleteId: string, reportId: string}}} context The
 *     trigger context.
 * @param {{db: (!Object|undefined), grouping: (string|undefined)}=} deps
 *     Injectable Firestore and grouping.
 * @return {!Promise<string>} 'sent' | 'duplicate' | 'skipped'; rejects when
 *     the notice could not be sent (the trigger logs it).
 */
async function handleReportReleased(change, context, deps) {
  const d = deps || {};
  const store = d.db || admin.firestore();
  const grouping = d.grouping || REPORT_EMAIL_GROUPING;
  const before = (change && change.before && change.before.data()) || {};
  const after = (change && change.after && change.after.data()) || {};
  if (after.status !== 'released' || before.status === 'released') {
    return 'skipped';
  }
  const {athleteId, reportId} = (context && context.params) || {};
  // The change event is old by the time it runs: send only for a report
  // that is still released now.
  const idsOk = typeof athleteId === 'string' && typeof reportId === 'string' &&
      !athleteId.includes('/') && !reportId.includes('/');
  const current = idsOk ? await bodyOf(store, 'athletes',
      `${athleteId}/seasonReports/${reportId}`, true) : null;
  if (!current || current.status !== 'released') return 'skipped';
  const athlete = await bodyOf(store, 'athletes', athleteId);
  const householdId = athlete && athlete.householdId;
  const household = await bodyOf(store, 'households', householdId);
  if (!athlete || !household) return 'skipped';
  const copy = reportReady({athlete, grouping});
  const res = await notify.sendNotice({
    kind: 'report-ready',
    category: 'progress',
    householdId,
    sessionId: null,
    bookingId: null,
    subjectKey: subjectKeyFor(grouping, {athleteId, householdId, reportId}),
    title: copy.title,
    body: copy.body,
  });
  if (res && res.duplicate) return 'duplicate';
  if (!res || !res.sent) {
    throw new Error('report notice not sent: ' + ((res && res.error) ||
        'unknown'));
  }
  return 'sent';
}

/**
 * `athletes/{athleteId}/seasonReports/{reportId}` onUpdate. Never throws:
 * the release itself is already saved.
 */
const onSeasonReportReleased = functions
    .runWith({secrets: MAIL_SECRETS})
    .firestore
    .document('athletes/{athleteId}/seasonReports/{reportId}')
    .onUpdate(async (change, context) => {
      try {
        await handleReportReleased(change, context);
      } catch (err) {
        console.error('onSeasonReportReleased error:', err);
      }
      return null;
    });

module.exports = {
  REPORT_EMAIL_GROUPING,
  handleReportReleased,
  onSeasonReportReleased,
  reportReady,
  subjectKeyFor,
};
