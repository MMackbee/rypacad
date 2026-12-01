import React, { useRef, useState } from 'react';
import { TOUCH_MIN, color, font, radius } from '../../tokens';
import Button from '../Button';
import { Body } from '../Primitives';
import { releaseReports } from '../../hooks/seasonReport';
import { CONTROL, ROSTER } from '../../data/seasonReport';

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

/**
 * "Release all ready (N)" above the roster, the owner's alone (hq card 42).
 * One tap opens the inline confirm (how many, and that each family is
 * emailed); then the reports are released one household at a time, each
 * household in one batched write, with a running count. A refusal on one
 * household leaves it listed with its reason and the rest go on. While the
 * text is not approved the control is one line saying so. While a run is going the control is replaced by the
 * running count and cannot start a second run. Ops sees neither.
 * @param {{ready: Array<{athleteId: string, householdId: ?string, name: string}>, textApproved: ?boolean,
 *   owner: boolean, onReleased: (athleteIds: string[]) => void}} props
 */
export default function ReleaseAll({ ready, textApproved, owner, onReleased }) {
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState(null);
  const [failed, setFailed] = useState([]);
  const [running, setRunning] = useState(false);
  const busy = useRef(false); // set at once, before a re-render: a second tap cannot start a second run
  if (!owner || (!ready.length && !progress)) return null;
  if (textApproved === false && !progress && !running) return <Body size={14} tone={color.textTertiary}>{ROSTER.textNotApproved}</Body>;
  if (textApproved == null && !progress && !running) return null;

  const run = async () => {
    if (busy.current) return;
    busy.current = true;
    const groups = groupByHousehold(ready);
    const total = ready.length;
    let done = 0;
    const misses = [];
    setRunning(true);
    setConfirming(false);
    setFailed([]);
    setProgress(ROSTER.progress(0, total));
    try {
      for (const group of groups) {
        try {
          await releaseReports(group.map((r) => r.athleteId));
          done += group.length;
          onReleased(group.map((r) => r.athleteId));
        } catch (err) {
          misses.push(...group.map((r) => `${r.name}: ${CONTROL.failed}`));
        }
        setProgress(ROSTER.progress(done, total));
      }
      setFailed(misses);
    } finally {
      busy.current = false;
      setRunning(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {confirming ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Body size={16} tone={color.text}>{ROSTER.confirmAll(ready.length)}</Body>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" onClick={run} style={pill(color.primary)}>{CONTROL.yes}</button>
            <button type="button" onClick={() => setConfirming(false)} style={pill(color.textSecondary)}>{CONTROL.cancel}</button>
          </div>
        </div>
      ) : ready.length && !running ? (
        <Button variant="primary" height={TOUCH_MIN} onClick={() => setConfirming(true)}>{ROSTER.all(ready.length)}</Button>
      ) : null}
      {progress ? <div role="status" style={{ font: `400 14px/1.55 ${font.body}`, color: color.textSecondary }}>{progress}</div> : null}
      {failed.map((f) => <div key={f} role="alert"><Body size={14} tone={color.error} style={{ overflowWrap: 'anywhere' }}>{f}</Body></div>)}
    </div>
  );
}
