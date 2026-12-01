/**
 * The intake sheet's file reader (hq card 42): bytes to text, and text to records of cells. Pure; imports nothing, so
 * it can never reach a database. scripts/lib/intake-report.mjs re-exports both.
 */

/** Pure: the file's bytes as text, strictly. @return {{text: string}|{error: string}} an error when the bytes are not valid UTF-8. */
export function decodeUtf8(bytes) {
  try { return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }; } catch {
    return { error: 'The file is not valid UTF-8 (letters with accents and curly quotes would be damaged). Export it again as "CSV UTF-8" in Excel, or File > Download > Comma-separated values (.csv) in Google Sheets.' };
  }
}

/**
 * Parses CSV text (BOM, CRLF or LF, quoted cells with commas, quotes and line breaks) into records of cells, strictly:
 * it throws an Error naming the row for a quote never closed, a quote inside a cell that did not start with one, text
 * after a closing quote, a row with more cells than the header's, or a cell that holds a line break followed by a line
 * with as many commas as half the header's cells (it looks like another row). A row with fewer cells is read as if its
 * missing trailing cells were empty; an empty row is left as it is.
 */
export function parseCsv(input) {
  const text = String(input).replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let closed = false; // a quoted cell has just closed: only a comma, a line break or the end may follow
  const bad = (why) => { throw new Error(`Row ${rows.length + 1}: ${why}`); };
  const endCell = () => { row.push(cell); cell = ''; closed = false; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else { quoted = false; closed = true; }
    } else if (c === ',') endCell();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      endCell(); rows.push(row); row = [];
    } else if (closed) bad('text follows a closing quote');
    else if (c === '"') { if (cell !== '') bad('a quote inside a cell that did not start with one'); quoted = true; } else cell += c;
  }
  if (quoted) bad('a quoted cell is never closed');
  if (cell !== '' || row.length || closed) { endCell(); rows.push(row); }
  const width = rows.length ? rows[0].length : 0;
  rows.forEach((r, i) => {
    if (!i) return;
    if (r.length > width && !r.every((c) => c.trim() === '')) throw new Error(`Row ${i + 1}: has ${r.length} cells; the header row has ${width}`);
    while (r.length < width && !r.every((c) => c.trim() === '')) r.push('');
  });
  rows.forEach((r, i) => {
    if (r.some((c) => c.split(/\r\n|\r|\n/).slice(1).some((line) => line.split(',').length - 1 >= width / 2))) throw new Error(`Row ${i + 1}: a cell appears to contain another row`);
  });
  return rows;
}
