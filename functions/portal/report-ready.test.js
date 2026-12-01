/**
 * The release email's handler over a stand-in Firestore, with
 * notify.sendNotice replaced by a recorder that keeps the sender's ledger
 * rule (a kind_subjectKey it has seen answers duplicate).
 *   node portal/report-ready.test.js
 */
'use strict';
const assert = require('node:assert/strict');
const {test, run} = require('./tiny');
const {fakeDb} = require('./fake-firestore');
const notify = require('./notify');
const RR = require('./report-ready');

const sent = [];
const seen = new Set();
let forced = null;
notify.sendNotice = async (args) => {
  if (forced) return forced;
  const id = `${args.kind}_${args.subjectKey}`;
  if (seen.has(id)) return {id, duplicate: true, sent: false};
  seen.add(id);
  sent.push(args);
  return {id, duplicate: false, sent: true};
};
/** Clears the recorder before a case. */
function reset() {
  sent.length = 0;
  seen.clear();
  forced = null;
}

const ID = '2026-27-intake';
const ctx = {params: {athleteId: 'ava', reportId: ID}};
const change = (b, a) => ({before: {data: () => b}, after: {data: () => a}});
const HIDDEN = {status: 'hidden', ratings: {a1: 4}};
const RELEASED = {status: 'released', ratings: {a1: 4}};
const docs = () => ({
  [`athletes/ava/seasonReports/${ID}`]: RELEASED,
  'households/hh': {name: 'Test family', createdBy: 'mom'},
  'athletes/ava': {name: 'Ava Testwood', householdId: 'hh'},
  'users/mom': {role: 'parent', householdId: 'hh', email: 'mom@example.test'},
  'users/kid': {role: 'athlete', athleteId: 'ava', householdId: 'hh',
    email: 'kid@example.test'},
});

test('a release sends one report-ready notice to the household, with no ' +
    'athleteId, category progress and the athlete\'s first name', async () => {
  reset();
  const out = await RR.handleReportReleased(change(HIDDEN, RELEASED), ctx,
      {db: fakeDb(docs())});
  assert.equal(out, 'sent');
  assert.equal(sent.length, 1);
  const n = sent[0];
  assert.equal(n.kind, 'report-ready');
  assert.equal(n.category, 'progress');
  assert.equal(n.householdId, 'hh');
  assert.ok(!n.athleteId, 'no athleteId: the audience is the household');
  assert.equal(n.subjectKey, `ava_${ID}`);
  assert.equal(n.title, 'Ava\'s intake report is ready');
  assert.equal(n.body, 'Ava\'s intake report from RYP Academy is ready. ' +
      'Sign in to the portal to read it.');
  assert.doesNotMatch(n.body + n.title, /Testwood|4/);
});

test('nothing on any update that is not a change to released', async () => {
  reset();
  const db = fakeDb(docs());
  for (const [b, a] of [[RELEASED, RELEASED], [RELEASED, HIDDEN],
    [HIDDEN, HIDDEN], [RELEASED, {...RELEASED, ratings: {a1: 5}}],
    [undefined, undefined]]) {
    assert.equal(await RR.handleReportReleased(change(b, a), ctx, {db}),
        'skipped');
  }
  assert.equal(sent.length, 0);
});

test('a pull-back and a second release send nothing: the ledger row ' +
    'is there', async () => {
  reset();
  const db = fakeDb(docs());
  assert.equal(await RR.handleReportReleased(change(HIDDEN, RELEASED), ctx,
      {db}), 'sent');
  assert.equal(await RR.handleReportReleased(change(RELEASED, HIDDEN), ctx,
      {db}), 'skipped');
  assert.equal(await RR.handleReportReleased(change(HIDDEN, RELEASED), ctx,
      {db}), 'duplicate');
  assert.equal(sent.length, 1);
});

test('a report released and pulled back before the handler runs sends ' +
    'nothing; a report that is gone sends nothing; a release that is still ' +
    'released sends', async () => {
  reset();
  const pulled = docs();
  pulled[`athletes/ava/seasonReports/${ID}`] = HIDDEN;
  assert.equal(await RR.handleReportReleased(change(HIDDEN, RELEASED), ctx,
      {db: fakeDb(pulled)}), 'skipped');
  const gone = docs();
  delete gone[`athletes/ava/seasonReports/${ID}`];
  assert.equal(await RR.handleReportReleased(change(HIDDEN, RELEASED), ctx,
      {db: fakeDb(gone)}), 'skipped');
  assert.equal(sent.length, 0, 'no notice row and no email');
  assert.equal(seen.size, 0, 'the ledger is untouched, so a real release ' +
      'later still sends');
  assert.equal(await RR.handleReportReleased(change(HIDDEN, RELEASED), ctx,
      {db: fakeDb(docs())}), 'sent');
});

test('a missing athlete, a missing household or no household id is ' +
    'skipped without a throw', async () => {
  reset();
  const d = docs();
  delete d['athletes/ava'];
  assert.equal(await RR.handleReportReleased(change(HIDDEN, RELEASED), ctx,
      {db: fakeDb(d)}), 'skipped');
  const e = docs();
  delete e['households/hh'];
  assert.equal(await RR.handleReportReleased(change(HIDDEN, RELEASED), ctx,
      {db: fakeDb(e)}), 'skipped');
  const f = docs();
  f['athletes/ava'] = {name: 'Ava Testwood'};
  assert.equal(await RR.handleReportReleased(change(HIDDEN, RELEASED), ctx,
      {db: fakeDb(f)}), 'skipped');
  assert.equal(await RR.handleReportReleased(change(HIDDEN, RELEASED),
      {params: {athleteId: 'a/b', reportId: ID}}, {db: fakeDb(docs())}),
  'skipped');
  assert.equal(sent.length, 0);
});

test('a sender that did not send is a failure the trigger logs', async () => {
  reset();
  forced = {id: 'x', duplicate: false, sent: false, error: 'boom'};
  await assert.rejects(RR.handleReportReleased(change(HIDDEN, RELEASED), ctx,
      {db: fakeDb(docs())}), /report notice not sent: boom/);
});

test('REPORT_EMAIL_GROUPING is athlete; the key follows the grouping, ' +
    'both branches', async () => {
  assert.equal(RR.REPORT_EMAIL_GROUPING, 'athlete');
  const ids = {athleteId: 'ava', householdId: 'hh', reportId: ID};
  assert.equal(RR.subjectKeyFor('athlete', ids), `ava_${ID}`);
  assert.equal(RR.subjectKeyFor('household', ids), `hh_${ID}`);
  reset();
  const db = fakeDb({...docs(), 'athletes/bo': {name: 'Bo Testwood',
    householdId: 'hh'}, [`athletes/bo/seasonReports/${ID}`]: RELEASED});
  const other = {params: {athleteId: 'bo', reportId: ID}};
  assert.equal(await RR.handleReportReleased(change(HIDDEN, RELEASED), ctx,
      {db, grouping: 'household'}), 'sent');
  assert.equal(await RR.handleReportReleased(change(HIDDEN, RELEASED), other,
      {db, grouping: 'household'}), 'duplicate', 'a sibling shares the key');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].subjectKey, `hh_${ID}`);
  assert.equal(sent[0].title, 'Your intake reports are ready');
  assert.doesNotMatch(sent[0].body, /Ava|Bo/);
  assert.equal(await RR.handleReportReleased(change(HIDDEN, RELEASED), other,
      {db}), 'sent', 'per athlete: the sibling has its own row');
});

test('the audience a household-only notice resolves to: parents, and the ' +
    'self-managed adult, never a child\'s login', async () => {
  const uids = (rs) => rs.map((r) => r.uid).sort();
  assert.deepEqual(uids(await notify.householdAudience(fakeDb(docs()), 'hh')),
      ['mom']);
  const adult = fakeDb({
    'households/hh': {createdBy: 'self'},
    'users/self': {role: 'athlete', athleteId: 'ava', householdId: 'hh',
      email: 'adult@example.test'},
    'users/kid': {role: 'athlete', athleteId: 'ava', householdId: 'hh',
      email: 'kid@example.test'},
  });
  assert.deepEqual(uids(await notify.householdAudience(adult, 'hh')),
      ['self']);
});

test('LINKS: report-ready opens the family home; the copy names no ' +
    'rating, note or number', () => {
  assert.equal(notify.LINKS['report-ready'], '/portal');
  assert.deepEqual(RR.reportReady({athlete: {name: 'Ava Testwood'}}), {
    title: 'Ava\'s intake report is ready',
    body: 'Ava\'s intake report from RYP Academy is ready. Sign in to the ' +
        'portal to read it.',
  });
  assert.deepEqual(RR.reportReady({athlete: {name: 'Ava'},
    grouping: 'household'}), {
    title: 'Your intake reports are ready',
    body: 'Your family\'s intake reports from RYP Academy are ready. Sign ' +
        'in to the portal to read them.',
  });
  assert.equal(RR.reportReady({athlete: null}).title,
      'Your athlete\'s intake report is ready');
});

test('reportReady: the first name and nothing else; the household wording ' +
    'names no athlete (hq card 42)', () => {
  assert.deepEqual(RR.reportReady({athlete: {name: 'Ava Testwood',
    ratings: {a1: 5}}}), {
    title: 'Ava\'s intake report is ready',
    body: 'Ava\'s intake report from RYP Academy is ready. Sign in to the ' +
        'portal to read it.',
  });
  const family = RR.reportReady({athlete: {name: 'Ava Testwood'},
    grouping: 'household'});
  assert.equal(family.title, 'Your intake reports are ready');
  assert.doesNotMatch(family.title + family.body, /Ava|Testwood/);
});

run();
