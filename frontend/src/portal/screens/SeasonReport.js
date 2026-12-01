import React from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { color, font } from '../tokens';
import PhoneFrame from '../components/PhoneFrame';
import { AreaCard, NumberTile, Paragraphs, Section, SummaryList } from '../components/report/ReportParts';
import ReleaseControls from '../components/report/ReleaseControls';
import { BackLink, Banner, Body, ErrorNotice, ScreenTitle } from '../components/Primitives';
import { REPORT_KEY, pullBackReport, releaseReport, useSeasonReport } from '../hooks/seasonReport';
import { bump } from '../hooks/invalidate';
import {
  AREA_KEYS, REPORT_ID, FAMILY_NOT_AVAILABLE, FAMILY_PREPARING, LABEL, LOAD_ERROR, STAND_IN_TEXT, STATUS, STAFF_TEXT_MISSING, isReport, staffLine,
  summaryRows, textUsable,
} from '../data/seasonReport';

const col = { padding: '0 22px 28px', display: 'flex', flexDirection: 'column', gap: 18, minWidth: 0 };

/**
 * One intake report (hq card 42). A family sees a released report in the
 * academy's approved text, or one plain line: "not available" when there is
 * no report, "being prepared" when the text is not approved. It never sees
 * stand-in text or a hidden report's content. Staff see any report with a line
 * saying hidden or released; with no approved text the fixed blocks are
 * stand-in text and the report cannot be released. Release and Pull back are
 * the owner's alone.
 */
export default function SeasonReport({ bare = false, athleteId, reportId = REPORT_ID, onBack }) {
  const { data, loading, error } = useSeasonReport(athleteId, reportId);
  const header = (
    <div style={{ padding: '8px 22px 14px' }}>
      <BackLink onClick={onBack}>‹ Back</BackLink>
    </div>
  );
  let content = null;
  if (!data && error) content = <ErrorNotice onRetry={() => bump(REPORT_KEY)}>{LOAD_ERROR}</ErrorNotice>;
  else if (!data && loading) content = <Body size={16}>Loading…</Body>;
  else if (data) content = <ReportBody data={data} athleteId={athleteId} reportId={reportId} />;
  return (
    <PhoneFrame bare={bare} header={header}>
      <div style={col}>{content}</div>
    </PhoneFrame>
  );
}

function ReportBody({ data, athleteId, reportId }) {
  const { report, staff, viewer, marks } = data;
  const approved = textUsable(data.text);
  // A family never reads a report that is not released, and never stand-in text.
  if (!staff) {
    if (!isReport(report) || report.status !== STATUS.released) return <Body size={16}>{FAMILY_NOT_AVAILABLE}</Body>;
    if (!approved) return <Body size={16}>{FAMILY_PREPARING}</Body>;
  } else if (!isReport(report)) {
    return <Body size={16}>{FAMILY_NOT_AVAILABLE}</Body>;
  }
  const text = approved ? data.text : STAND_IN_TEXT;
  const name = data.athlete?.name;
  const n = report.notes ?? {};
  const rating = (k) => report.ratings?.[k] ?? null;
  const owner = viewer?.role === 'owner';
  return (
    <>
      {staff ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <Banner tone={report.status === STATUS.released ? 'green' : 'yellow'}>{staffLine(report)}</Banner>
          {!approved ? <Banner tone="red">{STAFF_TEXT_MISSING}</Banner> : null}
          {owner ? (
            <ReleaseControls
              report={report}
              marks={marks}
              textApproved={approved}
              onRelease={() => releaseReport(athleteId, reportId)}
              onPullBack={() => pullBackReport(athleteId, reportId)}
            />
          ) : null}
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
        <AreaCard key={k} area={text.areas[i]} rating={rating(k)} focus={report.focus?.[k]} focusLabel={LABEL.focus} />
      ))}
      <Section title={LABEL.swing} text={n.swing} />
      {report.predictedSpeed != null || report.powerScore != null ? (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
            {report.predictedSpeed != null ? <NumberTile label={LABEL.speed} value={report.predictedSpeed} unit={LABEL.mph} /> : null}
            {report.powerScore != null ? <NumberTile label={LABEL.power} value={report.powerScore} /> : null}
          </div>
          <Paragraphs text={text.numbers} />
        </section>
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
