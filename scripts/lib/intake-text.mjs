/**
 * The academy's fixed report text (hq card 42): its limits, the check of the text file, how the plan prints it and
 * what set-report-text.mjs decides to do. Pure; imports nothing that can reach a database. Split from
 * intake-report.mjs (which re-exports all of it) to keep that file under 500 lines.
 */

export const CTRL_NOTE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069]/u;
export const len = (s) => [...s].length;

/**
 * Areas the report leaves unrated at intake: Warrior and Artist are end-of-year metrics, so a rating or focus typed into
 * their cells is refused. Pins (change one, change both): the same list is END_OF_YEAR_AREAS in the portal's
 * frontend/src/portal/data/seasonReport.js (a test compares the two). The sheet's columns are a1..a4, in AREA_ORDER's order.
 */
export const END_OF_YEAR_AREAS = ['a3', 'a4'];
/** The text file's areas in the order of the sheet's columns (a1..a4): each area in the file names itself, and the name must be in its place. */
export const AREA_ORDER = ['scientist', 'engineer', 'warrior', 'artist'];
const ORDINAL = ['first', 'second', 'third', 'fourth'];

/** Pins (change one, change both): LEAD_IN in the page's components/report/ReportParts.js (a test compares the two). A paragraph's leading **phrase** shows in bold. */
export const LEAD_IN = /^\*\*([^*\s](?:[^*\n]{0,58}[^*\s])?)\*\*/;
/** The page's paragraphs (data/seasonReport.js): a blank line starts a new one. */
const paragraphsOf = (t) => t.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/).map((p) => p.trim()).filter(Boolean);
/** Nothing but white space or invisible characters (no-break space, zero-width characters, U+FEFF). */
const NOTHING_VISIBLE = /^[\s\u180E\u200B-\u200D\u2060\uFEFF]*$/u;

/** The text document's limits (reportTexts/{reportId}). */
export const TEXT_LIMITS = { title: 80, intro: 1500, areaTitle: 60, areaBody: 2000, linkLabel: 80, scale: 800, numbersTitle: 80, numbers: 1500, closing: 2000 };

// ---- the fixed text (scripts/set-report-text.mjs) -------------------------

const TEXT_KEYS = ['title', 'intro', 'areas', 'scale', 'numbersTitle', 'numbers', 'closing'];
const AREA_KEYS = ['area', 'title', 'body', 'linkLabel', 'linkUrl'];

/** Pure: why area i (0-based) of the file does not name the right area, or null. Position never decides: each area names itself. */
function areaNameError(value, i, areas) {
  const at = `area ${i + 1}`;
  const want = `the ${ORDINAL[i]} area must be ${AREA_ORDER[i]}`;
  if (value == null || value === '') return `${at} does not say which area it is; ${want}.`;
  if (typeof value !== 'string' || !AREA_ORDER.includes(value)) return `${at} says "${value}", which is not one of ${AREA_ORDER.join(', ')}; ${want}.`;
  const first = areas.findIndex((x) => x && x.area === value);
  if (first !== -1 && first < i) return `${at} says it is ${value}, which area ${first + 1} already is; ${want}.`;
  return value === AREA_ORDER[i] ? null : `${at} says it is ${value}; ${want}.`;
}

/** Pure: null when each stored area names itself in its place, else a plain reason. */
export function storedAreasError(t) {
  const list = Array.isArray(t?.areas) ? t.areas : [];
  if (list.length !== 4 || list.some((a, i) => !a || a.area !== AREA_ORDER[i])) {
    return 'The stored text does not name its four areas in order (it was loaded before the areas named themselves): load the file again with --file.';
  }
  return null;
}

/** Pure: validates the text file's content. @return {{errors: string[], text?: object}} */
export function validateText(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { errors: ['The file must hold one JSON object.'] };
  for (const k of Object.keys(obj)) if (!TEXT_KEYS.includes(k)) errors.push(`Unknown field "${k}" (approval is a separate step: --approve).`);
  const str = (v, max, label, { optional = false } = {}) => {
    if (v == null || v === '') { if (!optional) errors.push(`${label} is required.`); return null; }
    if (typeof v !== 'string') { errors.push(`${label} must be text.`); return null; }
    if (len(v) > max) errors.push(`${label} is ${len(v)} characters; the limit is ${max}.`);
    if (CTRL_NOTE.test(v)) errors.push(`${label} holds a control character.`);
    return v;
  };
  const text = {
    title: str(obj.title, TEXT_LIMITS.title, 'title'), intro: str(obj.intro, TEXT_LIMITS.intro, 'intro', { optional: true }),
    scale: str(obj.scale, TEXT_LIMITS.scale, 'scale'), numbersTitle: str(obj.numbersTitle, TEXT_LIMITS.numbersTitle, 'numbersTitle', { optional: true }),
    numbers: str(obj.numbers, TEXT_LIMITS.numbers, 'numbers', { optional: true }),
    closing: str(obj.closing, TEXT_LIMITS.closing, 'closing', { optional: true }), areas: [],
  };
  if (text.numbersTitle != null) {
    if (/[\n\r]/.test(text.numbersTitle)) errors.push('numbersTitle must be one line: it holds a line break.');
    else if (NOTHING_VISIBLE.test(text.numbersTitle)) errors.push('numbersTitle has nothing visible in it: give a heading, or leave it out.');
    if (text.numbers == null || NOTHING_VISIBLE.test(text.numbers)) errors.push('numbersTitle is given but numbers is empty: give both, or neither.');
  }
  if (!Array.isArray(obj.areas) || obj.areas.length !== 4) errors.push('areas must be a list of exactly four.');
  else {
    obj.areas.forEach((a, i) => {
      const at = `area ${i + 1}`;
      if (!a || typeof a !== 'object') { errors.push(`${at} must be an object.`); return; }
      for (const k of Object.keys(a)) if (!AREA_KEYS.includes(k)) errors.push(`${at}: unknown field "${k}".`);
      const url = str(a.linkUrl, 2000, `${at} linkUrl`, { optional: true });
      const label = str(a.linkLabel, TEXT_LIMITS.linkLabel, `${at} linkLabel`, { optional: true });
      if (url && !/^https:\/\/[^\s]+$/.test(url)) errors.push(`${at} linkUrl must start with https:// and hold no spaces.`);
      if (!!url !== !!label) errors.push(`${at}: give both linkLabel and linkUrl, or neither.`);
      const nameError = areaNameError(a.area, i, obj.areas);
      if (nameError) errors.push(nameError);
      text.areas.push({ area: typeof a.area === 'string' ? a.area : null, title: str(a.title, TEXT_LIMITS.areaTitle, `${at} title`), body: str(a.body, TEXT_LIMITS.areaBody, `${at} body`), linkLabel: label, linkUrl: url });
    });
  }
  return errors.length ? { errors } : { errors, text };
}

/** The area's name in the plan, with the end-of-year marker from the import's list. A stored text from before the names shows none. */
const areaTag = (a, i) => (a.area ? ` (${a.area}${END_OF_YEAR_AREAS.includes(`a${i + 1}`) ? ', end-of-year, no rating' : ''})` : '');

/** Pure: the lines under the note: the phrases the page sets in bold, and each paragraph holding a ** that stays as written. */
function boldLines(numbers) {
  const bold = [];
  const plain = [];
  for (const p of paragraphsOf(numbers)) {
    const m = LEAD_IN.exec(p);
    if (m) bold.push(`"${m[1]}"`);
    if ((m ? p.slice(m[0].length) : p).includes('**')) plain.push(`Shown as written, not bold: ${[...p].slice(0, 40).join('').replace(/\s+/g, ' ')}`);
  }
  return [bold.length ? `Bold: ${bold.join(', ')}` : 'Bold: none', ...plain].join('\n');
}

/** Pure: the text as a reader sees it, block by block. */
export function formatText(t) {
  const out = [`TITLE\n${t.title}`];
  if (t.intro) out.push(`OPENING\n${t.intro}`);
  (t.areas ?? []).forEach((a, i) => out.push(`AREA ${i + 1}${areaTag(a, i)}: ${a.title}\n${a.body}${a.linkUrl ? `\nLink: ${a.linkLabel} -> ${a.linkUrl}` : ''}`));
  out.push(`RATING SCALE\n${t.scale}`);
  if (t.numbers) out.push(`NOTE ON THE TWO NUMBERS\n${t.numbersTitle ? `${t.numbersTitle}\n` : ''}${t.numbers}\n${boldLines(t.numbers)}`);
  if (t.closing) out.push(`CLOSING\n${t.closing}`);
  return out.join('\n\n');
}

/** Pure: what set-report-text does: mode 'write' (a file) or 'approve' (no file) -> {action: 'write'|'approve'|'refuse'|'none', approved?, message}. */
export function decideText({ mode, stored, replaceApproved = false }) {
  if (mode === 'approve') {
    if (!stored) return { action: 'refuse', message: 'No text is stored yet. Load one with --file first.' };
    if (stored.approved === true) return { action: 'none', message: 'The stored text is already approved; nothing to do.' };
    const bad = storedAreasError(stored);
    if (bad) return { action: 'refuse', message: bad };
    return { action: 'approve', approved: true, message: 'Would mark the stored text approved. From then on a report can be released and families read this wording.' };
  }
  if (stored?.approved === true && !replaceApproved) {
    return { action: 'refuse', message: 'The stored text is already approved, so families with a released report see it. Nothing was written. To replace it, run again with --replace-approved.' };
  }
  if (stored?.approved === true) {
    return { action: 'write', approved: true, message: 'Would replace the approved text and keep it approved: families with a released report see the new wording at once.' };
  }
  return { action: 'write', approved: false, message: `Would ${stored ? 'replace the unapproved' : 'store a new'} text, not approved. Check it, then run with --approve.` };
}
