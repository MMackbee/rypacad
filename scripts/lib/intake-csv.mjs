/**
 * The intake sheet's file reader (hq card 42): bytes to text, and text to records of cells. Pure; imports nothing, so
 * it can never reach a database. scripts/lib/intake-report.mjs re-exports it.
 */

/** Pure: text from a sheet or a record with its control characters shown as \uXXXX, for anything printed. */
export const visible = (s) => String(s).replace(/[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069]/gu, (c) => `\\u${c.codePointAt(0).toString(16).padStart(4, '0')}`);

/** Pure: the file's bytes as text, strictly. @return {{text: string}|{error: string}} an error when the bytes are not valid UTF-8. */
export function decodeUtf8(bytes) {
  try { return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }; } catch {
    return { error: 'The file is not valid UTF-8 (letters with accents and curly quotes would be damaged). Export it again as "CSV UTF-8" in Excel, or File > Download > Comma-separated values (.csv) in Google Sheets.' };
  }
}

/**
 * Parses CSV text (BOM, CRLF or LF, quoted cells with commas and quotes) into records of cells, strictly: it throws an
 * Error naming the row, by the file's own line number (the line a cell opened on for a quote never closed, else the line
 * the record started on), for a quote never closed, a quote inside a cell that did not start with one, text after a
 * closing quote, or a row with more cells than the header's. A quoted cell that runs over a line
 * break is read as one cell with a line feed in it, so that checkCells can name it; the file is refused whole for it. A row
 * with fewer cells is read as if its missing trailing cells were empty (the row carries a non-enumerable `padded` flag);
 * an empty row is left as it is. The records carry non-enumerable `starts` (the line each record starts on) and `opened`
 * (the line a cell that holds a line break opened on, by record and cell number).
 */
export function parseCsv(input) {
  const text = String(input).replace(/^\uFEFF/, '');
  const rows = [];
  const starts = [1];
  const opened = new Map();
  let row = [];
  let cell = '';
  let quoted = false;
  let closed = false; // a quoted cell has just closed: only a comma, a line break or the end may follow
  let line = 1; // the line of the file the reader is on
  let openLine = 1; // the line the current quoted cell opened on
  let broke = false; // the current quoted cell has run over a line break
  const bad = (why, at = starts[rows.length]) => { throw new Error(`Row ${at}: ${why}`); };
  const endCell = () => { row.push(cell); cell = ''; closed = false; broke = false; };
  const lineBreakInCell = () => { line++; if (!broke) { broke = true; opened.set(`${rows.length}:${row.length}`, openLine); } };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '\r') { cell += '\n'; lineBreakInCell(); if (text[i + 1] === '\n') i++; } else if (c === '\n') { cell += c; lineBreakInCell(); } else if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else { quoted = false; closed = true; }
    } else if (c === ',') endCell();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      endCell(); rows.push(row); row = []; line++; starts.push(line);
    } else if (closed) bad('text follows a closing quote');
    else if (c === '"') { if (cell !== '') bad('a quote inside a cell that did not start with one'); quoted = true; openLine = line; } else cell += c;
  }
  if (quoted) bad('a quoted cell is never closed', openLine);
  if (cell !== '' || row.length || closed) { endCell(); rows.push(row); }
  Object.defineProperty(rows, 'starts', { value: starts });
  Object.defineProperty(rows, 'opened', { value: opened });
  const width = rows.length ? rows[0].length : 0;
  rows.forEach((r, i) => {
    if (!i) return;
    if (r.every((c) => c.trim() === '')) return;
    if (r.length > width) throw new Error(lineBreakRefusal(rows) ?? `Row ${starts[i]}: has ${r.length} cells; the header row has ${width}`);
    if (r.length < width) {
      while (r.length < width) r.push('');
      Object.defineProperty(r, 'padded', { value: true });
    }
  });
  return rows;
}

const MAX_LISTED = 50;

/**
 * Pure: the refusal for a file whose cells hold line breaks, listing every such cell by the line it opened on, its
 * heading and its row's Name cell (invisible characters shown), or null when no cell holds one.
 */
export function lineBreakRefusal(records) {
  const head = records[0] ?? [];
  const nameAt = head.findIndex((h) => String(h).replace(/\s+/g, ' ').trim().toLowerCase() === 'name');
  const hits = [];
  records.forEach((r, i) => r.forEach((cell, n) => {
    if (!/[\r\n]/.test(cell)) return;
    const heading = String(head[n] ?? '').trim() || `Column ${n + 1}`;
    const who = i && nameAt >= 0 ? String(r[nameAt] ?? '').trim() : '';
    hits.push({ at: records.opened?.get(`${i}:${n}`) ?? records.starts?.[i] ?? i + 1, heading, who: who || 'no name' });
  }));
  if (!hits.length) return null;
  const list = hits.slice(0, MAX_LISTED).map((h, k) => `${k ? 'row' : 'Row'} ${h.at} "${h.heading}" (${h.who})`).join('; ');
  const more = hits.length > MAX_LISTED ? ` and ${hits.length - MAX_LISTED} more cells` : '';
  return visible(`a cell must be one line. ${list}${more}. Remove the line breaks inside those cells and download the sheet again.`);
}

/**
 * Checks the sheet's layout and that every cell is one line, throwing an Error. `Ready` must be the header's last
 * column (the heading is matched without regard to case or spaces). A cell with a line break refuses the file whole:
 * then every line of the file is one row, and a quote typed in one row can never take in another.
 */
export function checkCells(records) {
  const last = [...records[0]].reverse().find((h) => String(h).trim() !== '');
  if (String(last ?? '').replace(/\s+/g, ' ').trim().toLowerCase() !== 'ready') throw new Error('The "Ready" column must be the last column of the sheet. Move Ready to the end of the sheet, after every other column.');
  const refusal = lineBreakRefusal(records);
  if (refusal) throw new Error(refusal);
}
