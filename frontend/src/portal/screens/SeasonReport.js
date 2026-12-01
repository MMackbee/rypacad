import React, { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { color, font, tint } from '../tokens';
import PhoneFrame from '../components/PhoneFrame';
import { AreaCard, NumberTile, Paragraphs, Section, SummaryList } from '../components/report/ReportParts';
import ReleaseControls from '../components/report/ReleaseControls';
import { BackLink, Banner, Body, ErrorNotice, ScreenTitle } from '../components/Primitives';
import { REPORT_KEY, pullBackReport, readReport, recordRead, releaseReport, useSeasonReport } from '../hooks/seasonReport';
import { bump } from '../hooks/invalidate';
import {
  AREA_KEYS, CONTROL, REPORT_ID, FAMILY_HEADING, FAMILY_NOT_AVAILABLE, FAMILY_PREPARING, LABEL, LOAD_ERROR, STAND_IN_TEXT, STATUS, STAFF_TEXT_MISSING, STAFF_TEXT_UNAPPROVED, isReport, staffLine,
  isEndOfYear, revChanged, summaryRows, textComplete, textUsable,
} from '../data/seasonReport';

const col = { padding: '0 22px 28px', display: 'flex', flexDirection: 'column', gap: 18, minWidth: 0 };

/**
 * One intake report (hq card 42). A family sees a released report in the
 * academy's approved text, or one plain line: "not available" when there is
 * no report, "being prepared" when the text is not approved. It never sees
 * stand-in text or a hidden report's content. Staff see any report with a line
 * saying hidden or released; a loaded text that is not approved is shown to
 * staff under a line saying so, with no text at all the fixed blocks are
 * stand-in text, and either way the report cannot be released. Release and
 * Pull back are the owner's alone.
 */
export default function SeasonReport({ bare = false, athleteId, reportId = REPORT_ID, onBack }) {
  const { data, loading, error } = useSeasonReport(athleteId, reportId);
  // The owner's own account keeps, on this device, the importedAt of each report it opens (ids and times only): Release all leaves out a
  // report imported again since. No other role records anything.
  const readerUid = data?.viewer?.role === 'owner' ? data.viewer.uid : null;
  const shownAt = data?.report?.importedAt;
  useEffect(() => { if (readerUid) recordRead(readerUid, athleteId, shownAt); }, [readerUid, athleteId, shownAt]);
  // The result line ("Released.", "Pulled back.") lives here: the page reloads its data after a write and the body below is rebuilt.
  const [notice, setNotice] = useState(null);
  // A release names the importedAt of the report this page is showing. When it is refused and a fresh read shows another importedAt, the
  // report was imported again after the page opened: say so and show the new content; the owner presses Release and confirms again.
  const shownRev = data?.report?.importedAt;
  const onRelease = async () => {
    setNotice(null);
    try {
      await releaseReport(athleteId, shownRev, reportId);
    } catch (err) {
      const fresh = await readReport(athleteId, reportId, true).catch(() => null);
      if (!fresh || !revChanged(shownRev, fresh.importedAt)) throw err;
      setNotice(CONTROL.changedSinceOpened);
      bump(REPORT_KEY);
      return;
    }
    setNotice(CONTROL.released);
  };
  const onPullBack = async () => { setNotice(null); await pullBackReport(athleteId, reportId); setNotice(CONTROL.pulledBack); };
  const onAsk = () => setNotice(null); // opening the next question clears the last result line
  const header = (
    <div style={{ padding: '8px 22px 14px' }}>
      <BackLink onClick={onBack}>‹ Back</BackLink>
    </div>
  );
  let content = null;
  if (!data && error) content = <ErrorNotice onRetry={() => bump(REPORT_KEY)}>{LOAD_ERROR}</ErrorNotice>;
  else if (!data && loading) content = <Body size={16}>Loading…</Body>;
  else if (data) content = <ReportBody data={data} notice={notice} onRelease={onRelease} onPullBack={onPullBack} onAsk={onAsk} />;
  return (
    <PhoneFrame bare={bare} header={header}>
      <div style={col}>{content}</div>
    </PhoneFrame>
  );
}

// A label, not a box: an opaque black base with the tint laid over it (an inset shadow, so the page's text never shows through while it is pinned) and a rule on the leading edge.
const stateLine = (tone, rule) => ({
  position: 'sticky', top: 0, zIndex: 1, backgroundColor: color.bg, boxShadow: `inset 0 0 0 100vmax ${tone}`, borderLeft: `4px solid ${rule}`, borderRadius: 0, padding: '10px 14px',
  fontFamily: font.body, fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: color.text, overflowWrap: 'anywhere',
});

/** The result of a release or pull back: a status line that takes keyboard focus when it appears. */
function ResultLine({ children }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) ref.current.focus(); }, []);
  return <div ref={ref} role="status" tabIndex={-1} style={{ font: `600 16px/1.4 ${font.body}`, color: color.text, outline: 'none' }}>{children}</div>;
}

/** The family's one-line pages, under a heading that says what page this is. */
function Unavailable({ children }) {
  return (
    <>
      <ScreenTitle size={24}>{FAMILY_HEADING}</ScreenTitle>
      <Body size={16}>{children}</Body>
    </>
  );
}

function ReportBody({ data, notice, onRelease, onPullBack, onAsk }) {
  const { report, staff, viewer, marks } = data;
  const approved = textUsable(data.text);
  // A family never reads a report that is not released, and never stand-in text.
  if (!staff) {
    if (!isReport(report) || report.status !== STATUS.released) return <Unavailable>{FAMILY_NOT_AVAILABLE}</Unavailable>;
    if (!approved) return <Unavailable>{FAMILY_PREPARING}</Unavailable>;
  } else if (!isReport(report)) {
    return <Unavailable>{FAMILY_NOT_AVAILABLE}</Unavailable>;
  }
  const loaded = !approved && textComplete(data.text); // staff only: the family branch returned above
  const text = approved || loaded ? data.text : STAND_IN_TEXT;
  const name = data.athlete?.name;
  const n = report.notes ?? {};
  const rating = (k) => report.ratings?.[k] ?? null;
  const owner = viewer?.role === 'owner';
  return (
    <>
      {staff ? (
        // 16 px and sticky: at any scroll position the owner can tell whether a family can see this report.
        <div data-report-state="" style={report.status === STATUS.released ? stateLine(tint.green, color.primary) : stateLine(tint.yellow, color.secondary)}>{staffLine(report)}</div>
      ) : null}
      {staff && (!approved || owner || notice) ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {!approved ? <Banner tone="red">{loaded ? STAFF_TEXT_UNAPPROVED : STAFF_TEXT_MISSING}</Banner> : null}
          {owner ? (
            <ReleaseControls
              report={report}
              marks={marks}
              textApproved={approved}
              showTextReason={false}
              onRelease={onRelease}
              onPullBack={onPullBack}
              onAsk={onAsk}
            />
          ) : null}
          {notice ? <ResultLine>{notice}</ResultLine> : null}
        </div>
      ) : null}
      <header style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
        <ScreenTitle size={24} style={{ overflowWrap: 'anywhere' }}>{text.title}</ScreenTitle>
        {name ? <p style={{ font: `600 18px ${font.body}`, color: color.text, margin: 0, overflowWrap: 'anywhere' }}>{name}</p> : null}
        {report.writtenBy ? <p style={{ font: `400 14px ${font.body}`, color: color.textSecondary, margin: 0, overflowWrap: 'anywhere' }}>{`${LABEL.writtenBy} ${report.writtenBy}`}</p> : null}
      </header>
      <Paragraphs text={text.intro} />
      <Section title={LABEL.enjoyed} text={n.enjoyed} />
      {AREA_KEYS.map((k, i) => (
        <AreaCard key={k} area={text.areas[i]} endOfYear={isEndOfYear(k)} rating={isEndOfYear(k) ? null : rating(k)} focus={isEndOfYear(k) ? null : report.focus?.[k]} focusLabel={LABEL.focus} />
      ))}
      <Section title={LABEL.swing} text={n.swing} />
      {report.predictedSpeed != null || report.powerScore != null ? (
        // The note's own heading (the text's numbersTitle) when it has one; its leading **phrases** are bold.
        <Section title={text.numbersTitle}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
            {report.predictedSpeed != null ? <NumberTile label={LABEL.speed} value={report.predictedSpeed} unit={LABEL.mph} /> : null}
            {report.powerScore != null ? <NumberTile label={LABEL.power} value={report.powerScore} /> : null}
          </div>
          <Paragraphs text={text.numbers} leadIns />
        </Section>
      ) : null}
      <Section title={LABEL.coach} text={n.coach} />
      <Section title={LABEL.scale} text={text.scale} />
      <Section title={LABEL.summary}>
        <SummaryList rows={summaryRows(report, text)} />
      </Section>
      <Paragraphs text={text.closing} />
    </>
  );
}

/**
 * /portal/reports/:athleteId/:reportId. Back goes one entry when opened from
 * inside the app, else to the portal index (which lands the account on its home).
 */
export function SeasonReportRoute() {
  const { athleteId, reportId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  if (!athleteId) return <Navigate to="/portal" replace />;
  const onBack = () => (location.key !== 'default' ? navigate(-1) : navigate('/portal'));
  return <SeasonReport bare athleteId={athleteId} reportId={reportId} onBack={onBack} />;
}
