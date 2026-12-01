/**
 * Intake reports (hq card 42, 2026-11-30): athletes/{id}/seasonReports/{reportId} and reportTexts/{reportId}.
 * Staff read every report; a family reads a RELEASED one only (a parent of the athlete's household, or the
 * athlete's own login when that login is the 18+ member who created their own household); a child's own login
 * never. Nobody creates or deletes from a browser. The owner's one update changes status, releasedAt,
 * releasedBy and releasedRev: release (both marks and an approved text exist, and releasedRev is the report's own
 * importedAt) or pull back (releasedRev back to null). reportTexts is read by staff always and
 * by any other account with a users document once the text is approved, and written by nobody. Run by scripts/verify-rules.mjs in both passes. It seeds and removes
 * everything it touches. Module scope holds constants and arrow helpers only (verify-rules.mjs imports this file
 * before its own body runs).
 */
import { BASE, call, commitAs, createAs, del, expect, listUnderAs, patchWrite, seed, t, token, uid } from '../verify-rules.mjs';

const ID = '2026-27-intake';
const ATHLETES = ['ath-active', 'ath-absent', 'ath-other', 'sr-adult-ath', 'sr-nohh-ath'];
const SR_USERS = [
  ['sr-owner', { role: 'owner' }],
  ['sr-mental', { role: 'mental', specialistId: 'mental' }],
  ['sr-phil', { role: 'coach', specialistId: 'phil' }],
  ['sr-coach2', { role: 'coach' }],
  ['sr-parent-nohh', { role: 'parent', householdId: null, athleteId: null }],
  ['sr-adult', { role: 'athlete', athleteId: 'sr-adult-ath', householdId: 'sr-adult-hh' }],
  ['sr-norole', { note: 'a users document with no role' }],
  ['sr-role5', { role: 5 }],
];
const RP = (a = 'ath-active') => `athletes/${a}/seasonReports`;
const MS = (a) => `athletes/${a}/milestones`;
const tok = (u) => token(u, { email: `${u}@example.com`, email_verified: true });
const getAs = (auth, path) => call('GET', '/' + path, null, auth).then((r) => r.status);
const delAs = (auth, path) => call('DELETE', '/' + path, null, auth).then((r) => r.status);
const IMPORTED = new Date('2026-11-30T15:00:00.000Z'); // the import time a seeded report carries; a release names exactly this moment
const report = (a, status = 'hidden', extra = {}) => ({
  athleteId: a, reportId: ID, status,
  ratings: { a1: 4, a2: 3, a3: null, a4: 5 },
  focus: { a1: 'Sample focus', a2: null, a3: null, a4: 'Sample focus' },
  notes: { enjoyed: 'Sample note', swing: 'Sample note', coach: null },
  predictedSpeed: 91.5, powerScore: 412, writtenBy: 'Sample Writer',
  importedAt: IMPORTED, releasedAt: status === 'released' ? new Date() : null, releasedBy: status === 'released' ? 'sr-owner' : null,
  releasedRev: status === 'released' ? IMPORTED : null,
  ...extra,
});
const text = (approved = true) => ({ title: 'SAMPLE TEXT: title', approved, areas: [], scale: 'SAMPLE TEXT: scale', updatedAt: new Date() });
const mark = (a, id) => seed(MS(a), id, { athleteId: a, at: new Date(), by: 'sr-owner', byName: 'Owner' });
const both = async (a) => { await mark(a, 'parallaxIntake'); await mark(a, 'fitnessAssessment'); };
// A token's own uid, so a release names its caller as the portal does and a non-owner is refused by the owner test, not by releasedBy.
const uidOf = (auth) => JSON.parse(Buffer.from(auth.split('.')[1], 'base64url').toString()).sub;
// The stored report's importedAt exactly as the emulator returns it (the REST timestamp string, to the microsecond).
const storedRev = async (a = 'ath-active') => (await call('GET', `/${RP(a)}/${ID}`, null, 'owner')).body?.fields?.importedAt?.timestampValue;
const OMIT = Symbol('no releasedRev');
// A release as the portal sends it: status, releasedBy (the caller's own uid) and releasedRev under the mask, releasedAt the server time.
// `rev` is the releasedRev's raw Firestore value: left out, it is the stored importedAt (the moment the owner was shown); OMIT sends none.
const release = async (auth, a = 'ath-active', fields = {}, mask, rev) => {
  const all = { status: 'released', releasedBy: uidOf(auth), ...fields };
  const w = patchWrite(RP(a), ID, all, mask ?? [...Object.keys(all), ...(rev === OMIT ? [] : ['releasedRev'])], ['releasedAt']);
  if (rev !== OMIT) w.update.fields.releasedRev = rev === undefined ? { timestampValue: await storedRev(a) } : rev;
  return commitAs(auth, [w]);
};
const pullBack = (auth, a = 'ath-active') => commitAs(auth,
  [patchWrite(RP(a), ID, { status: 'hidden', releasedAt: null, releasedBy: null, releasedRev: null })]);
const hidden = (a = 'ath-active') => seed(RP(a), ID, report(a));
const released = (a = 'ath-active') => seed(RP(a), ID, report(a, 'released'));

async function sweep() {
  for (const a of ATHLETES) {
    for (const sub of ['milestones', 'seasonReports']) {
      const { body } = await call('GET', `/athletes/${a}/${sub}?pageSize=300`, null, 'owner');
      for (const d of body?.documents ?? []) await call('DELETE', '/' + d.name.split('/documents/')[1], null, 'owner');
    }
  }
  await del('reportTexts', ID);
}

async function readCases(k) {
  const path = `${RP()}/${ID}`;
  const readers = [['the coach', t.coach], ['a second coach', k.coach2], ['mental', k.mental], ['ops', t.ops], ['the owner', k.owner], ['Phil', k.phil]];
  for (const state of ['hidden', 'released']) {
    await (state === 'hidden' ? hidden() : released());
    for (const [who, auth] of readers) expect(`read: ${who} reads a ${state} report`, await getAs(auth, path), 200);
    expect(`read: the household's parent reads a ${state} report`, await getAs(t.parent, path), state === 'released' ? 200 : 403);
    for (const [who, auth] of [['a parent of another household', t.other], ['a parent with no household', k.nohh], ["the athlete's own (child) login", t.athlete],
      ["another athlete's login", t.eliteLogin], ['a signed-in account with no role document', t.stranger], ['a self-managed adult on a child\'s report', k.adult]]) {
      expect(`read: ${who} reads a ${state} report refused`, await getAs(auth, path), 403);
    }
  }
  // A self-managed adult: their own report, released only.
  const own = `${RP('sr-adult-ath')}/${ID}`;
  await hidden('sr-adult-ath');
  expect('read: a self-managed adult reads their own hidden report refused', await getAs(k.adult, own), 403);
  await released('sr-adult-ath');
  expect('read: a self-managed adult reads their own released report', await getAs(k.adult, own), 200);
  expect("read: a parent of another household reads the adult's released report refused", await getAs(t.other, own), 403);
  expect("read: the child's login reads the adult's released report refused", await getAs(t.athlete, own), 403);
  // A parent with no household against an athlete with no household: null must never meet null (the `is string` guard).
  await seed('athletes', 'sr-nohh-ath', { name: 'sr-nohh-ath', householdId: null });
  await seed(RP('sr-nohh-ath'), ID, report('sr-nohh-ath', 'released'));
  expect('read: a parent with no household reads the released report of an athlete with no household refused', await getAs(k.nohh, `${RP('sr-nohh-ath')}/${ID}`), 403);
  await del(RP('sr-nohh-ath'), ID);
  // The same shape as an adult but a household someone else created: a child's claimed login.
  await seed('households', 'sr-kid-hh', { name: 'Sr kid family', createdBy: 'sr-parent-x' });
  await seed('athletes', 'sr-kid-ath', { name: 'sr-kid-ath', householdId: 'sr-kid-hh' });
  await seed('users', 'sr-kid', { role: 'athlete', athleteId: 'sr-kid-ath', householdId: 'sr-kid-hh' });
  await seed('athletes/sr-kid-ath/seasonReports', ID, report('sr-kid-ath', 'released'));
  expect('read: a claimed child login (household made by someone else) reads its own released report refused',
    await getAs(tok('sr-kid'), 'athletes/sr-kid-ath/seasonReports/' + ID), 403);
  await del('athletes/sr-kid-ath/seasonReports', ID);
  await del('users', 'sr-kid'); await del('athletes', 'sr-kid-ath'); await del('households', 'sr-kid-hh');

  // List queries: a family's list must carry the released filter.
  await hidden('ath-active');
  await released('ath-absent');
  const list = (auth, filters = {}, a = 'ath-active') => listUnderAs(auth, `athletes/${a}`, 'seasonReports', filters);
  expect('list: a parent without the released filter refused', await list(t.parent), 403);
  expect('list: a parent with status == released is allowed', await list(t.parent, { status: 'released' }), 200);
  expect('list: a parent with status == hidden refused', await list(t.parent, { status: 'hidden' }), 403);
  expect('list: a parent of another household with the filter refused', await list(t.other, { status: 'released' }), 403);
  expect('list: a child login with the filter refused', await list(t.athlete, { status: 'released' }), 403);
  expect('list: a self-managed adult with the filter on their own athlete', await list(k.adult, { status: 'released' }, 'sr-adult-ath'), 200);
  expect('list: a self-managed adult without the filter refused', await list(k.adult, {}, 'sr-adult-ath'), 403);
  expect('list: the owner lists without a filter', await list(k.owner), 200);
  expect('list: ops lists without a filter', await list(t.ops), 200);
  // Returns only the released one: a parent's filtered list of ath-active (hidden) is empty, ath-absent's holds one.
  const rows = async (auth, a) => {
    const res = await fetch(`${BASE}/athletes/${a}:runQuery`, { method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${auth}` },
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'seasonReports' }],
        where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'released' } } } } }) });
    const body = await res.json();
    return body.filter((r) => r.document).length;
  };
  expect('list: the filtered list of a hidden-only athlete returns 0 documents', await rows(t.parent, 'ath-active'), 0);
  expect('list: the filtered list of a released athlete returns 1 document', await rows(t.parent, 'ath-absent'), 1);
  expect('list: a collection-group query on seasonReports by a parent refused',
    await call('POST', ':runQuery', { structuredQuery: { from: [{ collectionId: 'seasonReports', allDescendants: true }] } }, t.parent).then((r) => (Array.isArray(r.body) ? (r.body.find((x) => x.error)?.error.code ?? r.status) : (r.body?.error?.code ?? r.status))), 403);
}

async function createDeleteCases(k) {
  await del(RP(), ID);
  for (const [who, auth] of [['the owner', k.owner], ['ops', t.ops], ['a coach', t.coach], ['a parent', t.parent], ['mental', k.mental]]) {
    expect(`create: ${who} creates a report refused`, await createAs(auth, RP(), ID, report('ath-active'), []), 403);
  }
  await hidden();
  for (const [who, auth] of [['the owner', k.owner], ['ops', t.ops], ['a coach', t.coach], ['a parent', t.parent]]) {
    expect(`delete: ${who} deletes a report refused`, await delAs(auth, `${RP()}/${ID}`), 403);
  }
}

async function releaseCases(k) {
  const doc = `${RP()}/${ID}`;
  await both('ath-active');
  await seed('reportTexts', ID, text(true));
  await hidden();
  // Each refused caller names itself in releasedBy, so only the owner test can refuse it; the report is re-seeded hidden
  // before each, so a wrongly allowed release cannot hide the next case behind the status test.
  for (const [who, auth] of [['ops', t.ops], ['a coach', t.coach], ['the mental coach', k.mental], ['a parent', t.parent], ['a self-managed adult', k.adult]]) {
    await hidden();
    expect(`release: ${who} refused`, await release(auth), 403);
  }
  await hidden();
  expect('release: the owner with both marks and an approved text', await release(k.owner), 200);
  expect('release: the released report reads as released', await getAs(t.parent, doc), 200);

  await hidden();
  await del(MS('ath-active'), 'parallaxIntake');
  expect('release: refused with the Parallax mark missing', await release(k.owner), 403);
  await mark('ath-active', 'parallaxIntake');
  await del(MS('ath-active'), 'fitnessAssessment');
  expect('release: refused with the Fitness mark missing', await release(k.owner), 403);
  await mark('ath-active', 'fitnessAssessment');
  await del('reportTexts', ID);
  expect('release: refused with no text document', await release(k.owner), 403);
  await seed('reportTexts', ID, text(false));
  expect('release: refused with approved false', await release(k.owner), 403);
  await seed('reportTexts', ID, { ...text(true), approved: 'true' });
  expect("release: refused with approved the string 'true'", await release(k.owner), 403);
  await seed('reportTexts', ID, text(true));
  expect('release: refused with a client releasedAt (a minute ago)',
    await commitAs(k.owner, [patchWrite(RP(), ID, { status: 'released', releasedBy: 'sr-owner', releasedAt: new Date(Date.now() - 60000), releasedRev: IMPORTED })]), 403);
  expect('release: refused with a releasedBy that is not the caller', await release(k.owner, 'ath-active', { releasedBy: 'sr-coach2' }), 403);
  expect('release: refused with a rating changed in the same write', await release(k.owner, 'ath-active', { ratings: { a1: 5, a2: 3, a3: null, a4: 5 } }), 403);
  expect('release: refused with a note changed in the same write', await release(k.owner, 'ath-active', { notes: { enjoyed: 'Changed', swing: 'Sample note', coach: null } }), 403);
  expect('release: refused with the status set to something else', await release(k.owner, 'ath-active', { status: 'archived' }), 403);
  expect('release: refused with a new field added', await release(k.owner, 'ath-active', { extra: 'x' }), 403);
  expect('release: the report is still hidden after the refusals (a parent still cannot read it)', await getAs(t.parent, doc), 403);
  expect('release: the owner still releases after the refusals', await release(k.owner), 200);
  expect('release: releasing an already released report refused', await release(k.owner), 403);
  expect('release: the owner edits a released rating refused', await commitAs(k.owner, [patchWrite(RP(), ID, { ratings: { a1: 1, a2: 3, a3: null, a4: 5 } })]), 403);
  expect('release: the owner edits a released note refused', await commitAs(k.owner, [patchWrite(RP(), ID, { notes: { enjoyed: 'Changed', swing: null, coach: null } })]), 403);
  expect('release: the owner changes releasedBy on a released report refused', await commitAs(k.owner, [patchWrite(RP(), ID, { releasedBy: 'sr-coach2' })]), 403);
  expect('release: the owner edits a hidden report content refused', await (async () => {
    await hidden();
    return commitAs(k.owner, [patchWrite(RP(), ID, { powerScore: 999 })]);
  })(), 403);
  await revisionCases(k);
}

// A release is bound to the report the owner was shown: it carries that report's importedAt as releasedRev (hq card 42, 2026-12-01).
async function revisionCases(k) {
  const doc = `${RP()}/${ID}`;
  await both('ath-active');
  await seed('reportTexts', ID, text(true));
  const oldRev = IMPORTED.toISOString();
  // The report is imported again after the owner opened it: its importedAt moves on, and a release of the old one is refused.
  await seed(RP(), ID, report('ath-active', 'hidden', { importedAt: new Date('2026-11-30T16:00:00.000Z') }));
  expect('revision: a release carrying an older importedAt (the report was imported again) refused', await release(k.owner, 'ath-active', {}, undefined, { timestampValue: oldRev }), 403);
  expect('revision: a release carrying a later moment than the stored importedAt refused', await release(k.owner, 'ath-active', {}, undefined, { timestampValue: '2026-11-30T17:00:00.000Z' }), 403);
  expect('revision: the report is still hidden after the refusals', await getAs(t.parent, doc), 403);
  expect('revision: a release carrying the stored importedAt succeeds', await release(k.owner), 200);
  expect('revision: a released report carries releasedRev equal to its importedAt', (await call('GET', '/' + doc, null, 'owner')).body?.fields?.releasedRev?.timestampValue, '2026-11-30T16:00:00Z');
  // The field is required, and it must be a timestamp.
  for (const [label, rev] of [['no releasedRev', OMIT], ['a null releasedRev', { nullValue: null }], ['a string releasedRev', { stringValue: IMPORTED.toISOString() }],
    ['an integer releasedRev', { integerValue: '1' }], ['a map releasedRev', { mapValue: { fields: {} } }]]) {
    await hidden();
    expect(`revision: a release with ${label} refused`, await release(k.owner, 'ath-active', {}, undefined, rev), 403);
  }
  // A stored report with no importedAt at all cannot be released.
  await seed(RP(), ID, report('ath-active', 'hidden', { importedAt: null }));
  expect('revision: a release of a report with a null importedAt refused', await release(k.owner, 'ath-active', {}, undefined, { nullValue: null }), 403);
  // A time the server set (to the microsecond), read back and sent back unchanged, compares equal.
  await seed(RP(), ID, report('ath-active', 'hidden'));
  const stamp = await commitAs('owner', [patchWrite(RP(), ID, {}, [], ['importedAt'])]);
  expect('revision: the server time set by a write (as the import writes importedAt) is stored', stamp, 200);
  expect('revision: a release carrying that server time read back unchanged succeeds', await release(k.owner), 200);
  // Pulled back, then released again: the same report releases again, and the field follows.
  expect('revision: pulled back clears releasedRev', await pullBack(k.owner), 200);
  expect('revision: releasedRev is null after the pull back', (await call('GET', '/' + doc, null, 'owner')).body?.fields?.releasedRev?.nullValue, null);
  expect('revision: released again with the same importedAt succeeds', await release(k.owner), 200);
  await hidden();
}

async function pullBackCases(k) {
  await released();
  for (const [who, auth] of [['ops', t.ops], ['a coach', t.coach], ['mental', k.mental], ['a parent', t.parent], ['a self-managed adult', k.adult]]) {
    await released();
    expect(`pull back: ${who} refused`, await pullBack(auth), 403);
  }
  await released();
  expect('pull back: the owner with a field left set refused', await commitAs(k.owner, [patchWrite(RP(), ID, { status: 'hidden', releasedAt: null, releasedRev: null })]), 403);
  expect('pull back: the owner with releasedBy still set refused', await commitAs(k.owner, [patchWrite(RP(), ID, { status: 'hidden', releasedAt: null, releasedBy: 'sr-owner', releasedRev: null })]), 403);
  expect('pull back: the owner with a rating changed refused',
    await commitAs(k.owner, [patchWrite(RP(), ID, { status: 'hidden', releasedAt: null, releasedBy: null, releasedRev: null, ratings: { a1: 1, a2: 1, a3: 1, a4: 1 } })]), 403);
  expect('pull back: the owner leaving releasedRev set refused', await commitAs(k.owner, [patchWrite(RP(), ID, { status: 'hidden', releasedAt: null, releasedBy: null })]), 403);
  // Seed a released report again: the case before may have left it hidden, and this write must be refused for its releasedRev alone.
  await released();
  expect('pull back: the owner with releasedRev set to another time refused', await commitAs(k.owner, [patchWrite(RP(), ID, { status: 'hidden', releasedAt: null, releasedBy: null, releasedRev: new Date('2026-12-01T00:00:00Z') })]), 403);
  expect('pull back: the owner', await pullBack(k.owner), 200);
  expect('pull back: the parent no longer reads it', await getAs(t.parent, `${RP()}/${ID}`), 403);
  expect('pull back: pulling back a hidden report refused', await pullBack(k.owner), 403);
  // A report released before releasedRev existed (no such field) can still be pulled back, and the pull back writes it as null.
  await seed(RP(), ID, (({ releasedRev, ...rest }) => rest)(report('ath-active', 'released')));
  expect('pull back: a released report with no releasedRev field is pulled back', await pullBack(k.owner), 200);
}

async function textCases(k) {
  const staff = [['ops', t.ops], ['a coach', t.coach], ['mental', k.mental], ['the owner', k.owner], ['Phil', k.phil], ['a second coach', k.coach2]];
  const family = [['a parent', t.parent], ['the self-managed adult', k.adult], ['a child login', t.athlete], ['an account with no role in its users document', k.norole],
    ['an account whose role is a number', k.role5], ['a parent with no household', k.nohh]];
  await seed('reportTexts', ID, text(false));
  for (const [who, auth] of staff) expect(`text: ${who} reads the unapproved text`, await getAs(auth, `reportTexts/${ID}`), 200);
  for (const [who, auth] of family) expect(`text: ${who} reads the unapproved text refused`, await getAs(auth, `reportTexts/${ID}`), 403);
  expect('text: an account with no users document reads the unapproved text refused', await getAs(t.stranger, `reportTexts/${ID}`), 403);
  await seed('reportTexts', ID, text(true));
  for (const [who, auth] of [...staff, ...family]) expect(`text: ${who} reads the approved text`, await getAs(auth, `reportTexts/${ID}`), 200);
  expect('text: a signed-in account with no users document refused', await getAs(t.stranger, `reportTexts/${ID}`), 403);
  for (const [who, auth] of [['the owner', k.owner], ['ops', t.ops], ['a parent', t.parent], ['a coach', t.coach]]) {
    expect(`text: ${who} creates a text refused`, await createAs(auth, 'reportTexts', 'sr-new', text(true), []), 403);
    expect(`text: ${who} edits the text refused`, await commitAs(auth, [patchWrite('reportTexts', ID, { approved: false })]), 403);
    expect(`text: ${who} deletes the text refused`, await delAs(auth, `reportTexts/${ID}`), 403);
  }
}

export async function taskSeasonReports() {
  console.log('Intake reports (staff read, family reads released only, owner releases and pulls back, text read-only)');
  const k = { owner: tok('sr-owner'), mental: tok('sr-mental'), phil: tok('sr-phil'), coach2: tok('sr-coach2'), nohh: tok('sr-parent-nohh'), adult: tok('sr-adult'), norole: tok('sr-norole'), role5: tok('sr-role5') };
  try {
    await sweep();
    for (const [id, fields] of SR_USERS) await seed('users', id, fields);
    await seed('households', 'sr-adult-hh', { name: 'Sr adult household', createdBy: 'sr-adult' });
    await seed('athletes', 'sr-adult-ath', { name: 'sr-adult-ath', householdId: 'sr-adult-hh' });
    await seed('reportTexts', ID, text(true));
    await readCases(k);
    await createDeleteCases(k);
    await releaseCases(k);
    await pullBackCases(k);
    await textCases(k);
  } finally {
    await sweep();
    for (const [id] of SR_USERS) await del('users', id);
    await del('athletes', 'sr-adult-ath');
    await del('athletes', 'sr-nohh-ath');
    await del('households', 'sr-adult-hh');
  }
}
