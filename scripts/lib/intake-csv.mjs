/**
 * The intake sheet's file reader (hq card 42): bytes to text, and text to records of cells. Pure; imports nothing, so
 * it can never reach a database. scripts/lib/intake-report.mjs re-exports it.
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
 * after a closing quote, or a row with more cells than the header's. A line break inside a cell (CRLF, a lone CR or LF)
 * is read as one line feed. A row with fewer cells is read as if its missing trailing cells were empty (the row carries
 * a non-enumerable `padded` flag); an empty row is left as it is.
 */
export function parseCsv(input) {
  const text = String(input).replace(/^\uFEFF/, '');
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
      if (c === '\r') { cell += '\n'; if (text[i + 1] === '\n') i++; } else if (c !== '"') cell += c;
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
    if (r.every((c) => c.trim() === '')) return;
    if (r.length > width) throw new Error(`Row ${i + 1}: has ${r.length} cells; the header row has ${width}`);
    if (r.length < width) {
      while (r.length < width) r.push('');
      Object.defineProperty(r, 'padded', { value: true });
    }
  });
  return rows;
}

/**
 * Checks the sheet's layout and its data rows' line breaks, throwing an Error that names the row and the column's heading.
 * `Ready` must be the header's last column. Only a note (`noteColumns`: the notes' column numbers) may hold a line break.
 * A later line of a note that holds as many comma-separated fields as the note's own column position is the start of
 * another row: a cell that takes in the next row's start always takes in every cell of that row up to its own column.
 */
export function checkCells(records, noteColumns) {
  const notes = new Set(noteColumns);
  // What the later-line rule below relies on: only a full-width row can be ready, because the reader pads a short row
  // and Ready is the last column, so a padded row's Ready cell is empty. In a full-width row, the last cell that
  // swallowed a line break closes in the same column position it opened in, so its last line holds at least as many
  // fields as that position, and the later-line rule refuses the file.
  const last = [...records[0]].reverse().find((h) => String(h).trim() !== '');
  if (String(last ?? '').replace(/\s+/g, ' ').trim().toLowerCase() !== 'ready') throw new Error('The "Ready" column must be the last column of the sheet. Move Ready to the end of the sheet, after every other column.');
  records.forEach((r, i) => {
    if (!i) return;
    r.forEach((cell, n) => {
      if (!/[\r\n]/.test(cell)) return;
      const heading = String(records[0][n] ?? '').trim() || `Column ${n + 1}`;
      if (!notes.has(n)) throw new Error(`Row ${i + 1}: the "${heading}" cell holds a line break; only a note may hold more than one line`);
      const commas = cell.split(/\r\n|\r|\n/).slice(1).map((line) => line.split(',').length - 1).find((c) => c + 1 >= n + 1);
      if (commas !== undefined) throw new Error(`Row ${i + 1}: the "${heading}" cell has a later line with ${commas} commas, which reads as another row. Join the lines, or use fewer commas on that line.`);
    });
  });
}
