/**
 * How a decoded Firestore document is shaped for the scripts (hq card 42, 2026-12-01): its stored fields, then its own id.
 * The id is set last, so a stored field that happens to be named `id` can never stand in for the document's id.
 * Imports nothing, so a test can run it without reaching a database; scripts/lib/firestore-rest.mjs and
 * scripts/import-intake-reports.mjs use it.
 */

/** Pure: `fields` (a decoded document) with `id` set to the document's own id. */
export const withDocId = (id, fields) => ({ ...fields, id });
