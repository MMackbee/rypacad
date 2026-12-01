import React, { useEffect, useRef, useState } from 'react';
import { TOUCH_MIN, color, font, radius } from '../../tokens';
import Button from '../Button';
import { Body } from '../Primitives';
import { readReleaseState, releaseReports } from '../../hooks/seasonReport';
import { CONTROL, ROSTER, importedLabel, newestImport, releaseReasons, revChanged, revKey } from '../../data/seasonReport';

const NO_STATES = {};

const pill = (tone) => ({
  minHeight: TOUCH_MIN, padding: '0 16px', borderRadius: radius.pill, border: `1px solid ${tone}`, background: 'transparent',
  color: tone, font: `600 14px ${font.body}`, cursor: 'pointer',
});

/** Ready reports grouped by household, in the order they first appear. */
export function groupByHousehold(ready) {
  const groups = new Map();
  for (const r of ready) {
    const key = r.householdId ?? `solo:${r.athleteId}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()];
}

const revsOf = (list) => Object.fromEntries(list.map((r) => [r.athleteId, r.rev]));
/** Imported again since the owner read it on this device: `seen` (the importedAt key this device recorded for him) is not the report's current one. Never opened here (no `seen`) is not stale. */
const importedAgain = (r) => Boolean(r.seen) && r.seen !== revKey(r.rev);

/**
 * Why one report that is still refused cannot be released, from fresh reads: "<Name>: <real reason>". A report whose importedAt is no
 * longer the one the list loaded (it was imported again) is said to have changed, whatever else is the matter with it. When the reads
 * fail too, the connection wording; the roster is told what was read so the athlete's row follows.
 */
async function explain(r, onRefreshed) {
  try {
    const state = await readReleaseState(r.athleteId);
    if (onRefreshed) onRefreshed(r.athleteId, state);
    if (revChanged(r.rev, state.report?.importedAt)) return ROSTER.changed(r.name);
    const reasons = releaseReasons({ report: state.report, marks: state.marks, textApproved: state.textApproved });
    return `${r.name}: ${reasons.length ? reasons.join(', ') : CONTROL.failed}`;
  } catch (err) {
    return `${r.name}: ${CONTROL.failed}`;
  }
}

/**
 * "Release all ready (N)" above the roster, the owner's alone (hq card 42).
 * One tap opens the inline confirm (how many, and that each family is
 * emailed); then the reports are released one household at a time, each
 * household in one batched write, with a running count. When a household's
 * batch is refused its reports are tried again one at a time, so a sibling with
 * nothing wrong is still released; each report still refused is read afresh
 * (marks, report, text) and listed with its real reason, the connection wording
 * only when those reads fail too, and `onRefreshed(athleteId, state)` lets the
 * roster update that athlete's row. The run ends with "Done. Released i of n.",
 * which takes keyboard focus; opening the confirm moves focus to Cancel and the
 * question is an alert. While the text is not approved (as the roster reads it,
 * or as a run's fresh reads found it) the control is one line saying so, and a
 * finished run's result stays beneath it. A listed refusal goes away when that
 * athlete's entry in `rowStates` (the line the row shows) changes. While a run is
 * going the control is replaced by the running count and cannot start a second
 * run. Ops sees neither. Each report is released against the importedAt the roster loaded (`rev`): a report imported again since is not
 * released, it is listed as changed and its row is refreshed, and the owner starts a new run to release it. A report whose `seen` (the
 * importedAt this device recorded when the owner opened it) is another import than `rev` is left out of the run, hidden, and listed as
 * "imported again since you read it"; one never opened on this device is released as before, and the confirm counts those. With nothing
 * to release the button lists the left-out reports at once, with no question.
 * @param {{ready: Array<{athleteId: string, householdId: ?string, name: string, rev: ?object, seen: ?string}>, textApproved: ?boolean,
 *   owner: boolean, onReleased: (athleteIds: string[]) => void,
 *   onRefreshed: ?((athleteId: string, state: object) => void), rowStates: ?Object<string, ?string>}} props
 */
export default function ReleaseAll({ ready, textApproved, owner, onReleased, onRefreshed, rowStates = NO_STATES }) {
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState(null);
  const [failed, setFailed] = useState([]);
  const [running, setRunning] = useState(false);
  const [ended, setEnded] = useState(false);
  const cancelRef = useRef(null);
  const statusRef = useRef(null);
  useEffect(() => { if (confirming && cancelRef.current) cancelRef.current.focus(); }, [confirming]);
  useEffect(() => { if (ended && statusRef.current) statusRef.current.focus(); }, [ended]);
  // A refusal notes its athlete's row state when it is listed, and goes away when that state changes (a missing mark ticked, say).
  useEffect(() => {
    setFailed((list) => {
      const next = list.filter((f) => f.state === undefined || f.state === (rowStates[f.athleteId] ?? null)).map((f) => (f.state === undefined ? { ...f, state: rowStates[f.athleteId] ?? null } : f));
      return next.length === list.length && next.every((f, i) => f === list[i]) ? list : next;
    });
  }, [rowStates, failed]);
  const busy = useRef(false); // set at once, before a re-render: a second tap cannot start a second run
  if (!owner || (!ready.length && !progress)) return null;
  const off = textApproved === false && !running;
  if (off && !progress) return <Body size={14} tone={color.textTertiary}>{ROSTER.textNotApproved}</Body>;
  if (textApproved == null && !progress && !running) return null;

  const again = ready.filter(importedAgain);
  const go = ready.filter((r) => !importedAgain(r));

  const run = async () => {
    if (busy.current) return;
    busy.current = true;
    const groups = groupByHousehold(go);
    const total = ready.length;
    let done = 0;
    const misses = again.map((r) => ({ athleteId: r.athleteId, line: ROSTER.again(r.name) }));
    setRunning(true);
    setEnded(false);
    setConfirming(false);
    setFailed([]);
    setProgress(ROSTER.progress(0, total));
    try {
      for (const group of groups) {
        try {
          await releaseReports(group.map((r) => r.athleteId), revsOf(group));
          done += group.length;
          onReleased(group.map((r) => r.athleteId));
        } catch (err) {
          // One report with a problem must not hold back its sibling: try each alone.
          for (const r of group) {
            try {
              await releaseReports([r.athleteId], revsOf([r]));
              done += 1;
              onReleased([r.athleteId]);
            } catch (alone) {
              misses.push({ athleteId: r.athleteId, line: await explain(r, onRefreshed) });
            }
            setProgress(ROSTER.progress(done, total));
          }
        }
        setProgress(ROSTER.progress(done, total));
      }
      setFailed(misses);
      setProgress(ROSTER.done(done, total));
      setEnded(true);
    } finally {
      busy.current = false;
      setRunning(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {confirming ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div role="alert"><Body size={16} tone={color.text}>{ROSTER.confirmAll(go.length, go.filter((r) => !r.seen).length, importedLabel(newestImport(go.map((r) => r.rev))))}</Body></div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" onClick={run} style={pill(color.primary)}>{CONTROL.yes}</button>
            <button ref={cancelRef} type="button" onClick={() => setConfirming(false)} style={pill(color.textSecondary)}>{CONTROL.cancel}</button>
          </div>
        </div>
      ) : off ? (
        <Body size={14} tone={color.textTertiary}>{ROSTER.textNotApproved}</Body>
      ) : ready.length && !running ? (
        <Button variant="outline" height={TOUCH_MIN} onClick={() => (go.length ? setConfirming(true) : run())}>{ROSTER.all(ready.length)}</Button>
      ) : null}
      {progress ? <div ref={statusRef} role="status" tabIndex={-1} style={{ outline: 'none', font: `400 14px/1.55 ${font.body}`, color: color.textSecondary }}>{progress}</div> : null}
      {failed.map((f) => <div key={f.athleteId} role="alert"><Body size={14} tone={color.error} style={{ overflowWrap: 'anywhere' }}>{f.line}</Body></div>)}
    </div>
  );
}
