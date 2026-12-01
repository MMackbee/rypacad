import React, { useEffect, useRef, useState } from 'react';
import { TOUCH_MIN, color, font, radius } from '../../tokens';
import Button from '../Button';
import { Body } from '../Primitives';
import { CONTROL, REASON, STATUS, releaseReasons } from '../../data/seasonReport';

const pill = (tone) => ({
  minHeight: TOUCH_MIN, padding: '0 16px', borderRadius: radius.pill, border: `1px solid ${tone}`, background: 'transparent',
  color: tone, font: `600 14px ${font.body}`, cursor: 'pointer',
});

/**
 * Release / Pull back, for the owner only (the page decides who sees this).
 * Each sits behind an inline confirm; a report that cannot be released shows
 * its reasons in place of the button. `showTextReason` false leaves "the text is not approved" out of the reasons (the
 * page already says so once, at the top): with nothing else wrong, this draws nothing. Opening the confirm moves keyboard
 * focus to Cancel, and the question is an alert so it is announced; `onAsk` (optional) is called when it opens, so a page can clear
 * the last result line.
 */
export default function ReleaseControls({ report, marks, textApproved, onRelease, onPullBack, onAsk, showTextReason = true }) {
  const [confirming, setConfirming] = useState(false);
  const cancelRef = useRef(null);
  useEffect(() => { if (confirming && cancelRef.current) cancelRef.current.focus(); }, [confirming]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const released = report?.status === STATUS.released;
  const reasons = releaseReasons({ report, marks, textApproved }).filter((r) => showTextReason || r !== REASON.text);
  const blockedByText = !showTextReason && !released && !textApproved;

  const run = async (write) => {
    setBusy(true);
    setProblem(null);
    try {
      await write();
      setConfirming(false);
    } catch (err) {
      setProblem(CONTROL.failed);
    }
    setBusy(false);
  };

  if (!released && (reasons.length || blockedByText)) {
    if (!reasons.length) return null;
    return (
      <div role="note" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {reasons.map((r) => <Body key={r} size={14} tone={color.errorMid}>{r}</Body>)}
      </div>
    );
  }
  const action = released ? { label: CONTROL.pullBack, ask: CONTROL.confirmPullBack, go: onPullBack } : { label: CONTROL.release, ask: CONTROL.confirmRelease, go: onRelease };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {confirming ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div role="alert"><Body size={16} tone={color.text}>{action.ask}</Body></div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" disabled={busy} onClick={() => run(action.go)} style={pill(released ? color.error : color.primary)}>{CONTROL.yes}</button>
            <button ref={cancelRef} type="button" disabled={busy} onClick={() => { setConfirming(false); setProblem(null); }} style={pill(color.textSecondary)}>{CONTROL.cancel}</button>
          </div>
        </div>
      ) : (
        <Button variant={released ? 'outline' : 'primary'} height={TOUCH_MIN} onClick={() => { setConfirming(true); if (onAsk) onAsk(); }}>{action.label}</Button>
      )}
      {problem ? <div role="alert"><Body size={14} tone={color.error}>{problem}</Body></div> : null}
    </div>
  );
}
