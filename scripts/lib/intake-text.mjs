/**
 * The academy's fixed report text (hq card 42): its limits, the check of the text file, how the plan prints it and
 * what set-report-text.mjs decides to do. Pure; imports nothing that can reach a database. Split from
 * intake-report.mjs (which re-exports all of it) to keep that file under 500 lines.
 */

export const CTRL_NOTE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069]/u;
export const len = (s) => [...s].length;

/** The text document's limits (reportTexts/{reportId}). */
export const TEXT_LIMITS = { title: 80, intro: 1500, areaTitle: 60, areaBody: 2000, linkLabel: 80, scale: 800, numbersTitle: 80, numbers: 1500, closing: 2000 };

// ---- the fixed text (scripts/set-report-text.mjs) -------------------------

const TEXT_KEYS = ['title', 'intro', 'areas', 'scale', 'numbersTitle', 'numbers', 'closing'];
const AREA_KEYS = ['title', 'body', 'linkLabel', 'linkUrl'];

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
      text.areas.push({ title: str(a.title, TEXT_LIMITS.areaTitle, `${at} title`), body: str(a.body, TEXT_LIMITS.areaBody, `${at} body`), linkLabel: label, linkUrl: url });
    });
  }
  return errors.length ? { errors } : { errors, text };
}

/** Pure: the text as a reader sees it, block by block. */
export function formatText(t) {
  const out = [`TITLE\n${t.title}`];
  if (t.intro) out.push(`OPENING\n${t.intro}`);
  (t.areas ?? []).forEach((a, i) => out.push(`AREA ${i + 1}: ${a.title}\n${a.body}${a.linkUrl ? `\nLink: ${a.linkLabel} -> ${a.linkUrl}` : ''}`));
  out.push(`RATING SCALE\n${t.scale}`);
  if (t.numbers) out.push(`NOTE ON THE TWO NUMBERS\n${t.numbersTitle ? `${t.numbersTitle}\n` : ''}${t.numbers}`);
  if (t.closing) out.push(`CLOSING\n${t.closing}`);
  return out.join('\n\n');
}

/** Pure: what set-report-text does: mode 'write' (a file) or 'approve' (no file) -> {action: 'write'|'approve'|'refuse'|'none', approved?, message}. */
export function decideText({ mode, stored, replaceApproved = false }) {
  if (mode === 'approve') {
    if (!stored) return { action: 'refuse', message: 'No text is stored yet. Load one with --file first.' };
    if (stored.approved === true) return { action: 'none', message: 'The stored text is already approved; nothing to do.' };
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
