import React, { useMemo, useState } from 'react';
import { TOUCH_MIN, color, font, radius } from '../tokens';
import { useAthleteRoster } from '../hooks/athleteRoster';
import BottomTabBar from '../components/BottomTabBar';
import Field from '../components/Field';
import PhoneFrame from '../components/PhoneFrame';
import ParallaxTick from '../components/combine/ParallaxTick';
import ReleaseAll from '../components/report/ReleaseAll';
import { readRecord, useTextApproved } from '../hooks/seasonReport';
import { ROSTER as REPORT_COPY, readRevOf, rosterLine, rosterReady, rosterReleased } from '../data/seasonReport';
import { BackLink, Body, Card, ErrorNotice, ScreenTitle } from '../components/Primitives';
import { academyDateISO } from '../data/calendar';
import { FITNESS_DOC_ID, INTAKE_DOC_ID, markWords } from '../data/combine';
import {
  COUNT_EMPTY, LOADING_COPY, LOAD_ERROR_TITLE, REPORT_FILTER, ROSTER_FILTERS, SCREEN_TITLE, SEARCH_PLACEHOLDER,
  countLine, filterRows, markFlags, markOf, missingMarks, rosterRows, searchRows, sortRows,
} from '../data/athleteRoster';

// A long name or family name wraps anywhere rather than pushing the row wider than a 320 px phone.
const WRAP = { overflowWrap: 'anywhere', minWidth: 0 };

const chip = (on) => ({
  flex: 'none',
  whiteSpace: 'nowrap',
  minHeight: TOUCH_MIN,
  padding: '0 14px',
  borderRadius: radius.pill,
  border: `1px solid ${on ? color.primary : color.border}`,
  background: on ? color.primary : 'transparent',
  font: `${on ? 600 : 500} 13px ${font.body}`,
  color: on ? '#000' : color.textTertiary,
  cursor: 'pointer',
});

// The small line is 14 px tall. The family link is 44 px to the finger (15 px of padding above and
// below) without making the line any taller: the negative margins take the padding back.
const SMALL_LINE = 14;
const TAP_PAD = (TOUCH_MIN - SMALL_LINE) / 2;
// The intake report line (finding 1, round 4): 14 px, 44 px to the finger by 13 px of padding either side of an 18 px line.
const REPORT_LINE = 18;
const REPORT_PAD = (TOUCH_MIN - REPORT_LINE) / 2;
const reportLine = (released) => ({
  padding: `${REPORT_PAD}px 0`, border: 'none', background: 'none', textAlign: 'left', cursor: 'pointer', textDecoration: 'underline', ...WRAP,
  fontFamily: font.body, fontSize: 14, fontWeight: released ? 400 : 500, lineHeight: `${REPORT_LINE}px`, color: released ? color.primary : color.textSecondary,
});

const familyLink = {
  padding: `${TAP_PAD}px 0`,
  margin: `-${TAP_PAD}px 0`,
  border: 'none',
  background: 'none',
  textAlign: 'left',
  font: `500 11px ${font.body}`,
  lineHeight: `${SMALL_LINE}px`,
  color: color.primary,
  textDecoration: 'underline',
  cursor: 'pointer',
  ...WRAP,
};

/**
 * Athletes (hq card 14, 2026-11-23) - owner and ops. Every real athlete, by
 * last name, with the two one-time marks: the Parallax intake swings and the
 * fitness assessment. The owner ticks and undoes them here, one tap, exactly
 * as a coach does on the attendance screen (components/combine/ParallaxTick.js);
 * ops sees them read-only. The family's name opens the family page. The list
 * is read once per open (hooks/athleteRoster.js); a tick updates its row only.
 */
export default function AdminAthletes({ bare = false, role = 'owner', onBack, onOpenHousehold, onOpenReport }) {
  const { data, loading, error, retry, tick, undo } = useAthleteRoster();
  const textApprovedRead = useTextApproved();
  // Reports released from this screen show as released at once (the roster reads once per open).
  const [releasedNow, setReleasedNow] = useState({});
  // What Release all read afresh for a report it could not release: the report, the marks it found gone, the text.
  const [refreshed, setRefreshed] = useState({});
  const [textNow, setTextNow] = useState(null);
  const textApproved = textNow ?? textApprovedRead;
  const onRefreshed = (athleteId, state) => {
    setRefreshed((o) => ({ ...o, [athleteId]: { report: state.report, parallax: state.marks.parallax, fitness: state.marks.fitness } }));
    setTextNow(state.textApproved);
  };
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  // Rows ticked while this filter and search have been on: they stay (done, with their undo) until either changes.
  const [kept, setKept] = useState(() => new Set());
  const changeSearch = (value) => { setSearch(value); setKept(new Set()); };
  // The filter that is already on does nothing, so a row just ticked under it (and its undo) stays.
  const changeFilter = (key) => { if (key === filter) return; setFilter(key); setKept(new Set()); };
  const tickKeeping = (athleteId, docId) => {
    setKept((prev) => new Set(prev).add(athleteId));
    // A mark ticked here replaces what Release all found missing for this athlete.
    setRefreshed((o) => (o[athleteId] ? { ...o, [athleteId]: { ...o[athleteId], [docId === INTAKE_DOC_ID ? 'parallax' : 'fitness']: undefined } } : o));
    return tick(athleteId, docId);
  };
  // The rows come from the athletes and households alone, so a tick (marks only) never re-sorts the list.
  const athletes = data?.athletes;
  const households = data?.households;
  const rows = useMemo(
    () => sortRows(rosterRows({ athletes, households, today: academyDateISO() })),
    [athletes, households]
  );
  // A mark Release all found gone is shown as not done at once, so the row, the ready count and the filter follow.
  const marks = useMemo(() => {
    if (!data?.marks) return data?.marks;
    const now = { ...data.marks };
    for (const [id, r] of Object.entries(refreshed)) {
      if (!now[id]) continue;
      if (r.parallax === false) now[id] = { ...now[id], [INTAKE_DOC_ID]: null };
      if (r.fitness === false) now[id] = { ...now[id], [FITNESS_DOC_ID]: null };
    }
    return now;
  }, [data?.marks, refreshed]);
  const reports = useMemo(() => {
    if (!data?.reports) return undefined;
    const now = { ...data.reports };
    for (const [id, r] of Object.entries(refreshed)) if (r.report !== undefined) now[id] = r.report;
    for (const [id, at] of Object.entries(releasedNow)) now[id] = { ...(now[id] ?? {}), status: 'released', releasedAt: at };
    return now;
  }, [data?.reports, releasedNow, refreshed]);
  // The line each row shows for its report: Release all drops a listed refusal when its athlete's line changes.
  const rowStates = useMemo(
    () => Object.fromEntries(rows.map((r) => [r.athleteId, rosterLine(reports?.[r.athleteId], markFlags(marks, r.athleteId))])),
    [rows, reports, marks]
  );
  const shown = filterRows(searchRows(rows, search), filter, marks, kept, reports);
  const readyRows = rows.filter((r) => rosterReady(reports?.[r.athleteId], markFlags(marks, r.athleteId)));
  const canTick = data?.viewer?.role === 'owner';
  // Which import of each report this account opened on this device (the report page keeps it): a small local read each time the list is drawn.
  const viewerUid = data?.viewer?.uid;
  const reads = canTick ? readRecord(viewerUid) : [];
  const missing = missingMarks(rows, marks);
  const ready = !loading && !error;

  return (
    <PhoneFrame
      bare={bare}
      header={
        <div style={{ padding: '8px 22px 14px' }}>
          {onBack ? <BackLink onClick={onBack}>‹ Admin</BackLink> : null}
          <ScreenTitle size={22} style={{ marginTop: onBack ? 8 : 0 }}>{SCREEN_TITLE}</ScreenTitle>
          {ready ? (
            <>
              <Field label="Search" placeholder={SEARCH_PLACEHOLDER} value={search} onChange={changeSearch} style={{ marginTop: 12 }} />
              {/* The four chips wrap onto a second line at narrow widths: none is scrolled out of view. */}
              <div role="group" aria-label="Filter" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '10px 0 0' }}>
                {[...ROSTER_FILTERS, REPORT_FILTER].map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={filter === key} onClick={() => changeFilter(key)} style={chip(filter === key)}>
                    {label}
                  </button>
                ))}
              </div>
            </>
          ) : null}
        </div>
      }
      footer={<BottomTabBar role={role} active="admin" />}
    >
      <div style={{ padding: '4px 22px 24px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {loading ? (
          <Body size={12}>{LOADING_COPY}</Body>
        ) : error ? (
          <ErrorNotice title={LOAD_ERROR_TITLE} onRetry={retry}>Check your connection and try again.</ErrorNotice>
        ) : (
          <>
            <div role="status" style={{ font: `400 12px/1.55 ${font.body}`, color: color.textSecondary }}>
              {countLine({ rows, shown, marks, reports })}
            </div>
            <ReleaseAll
              ready={readyRows.map((r) => ({ athleteId: r.athleteId, householdId: r.householdId, name: r.name, rev: reports?.[r.athleteId]?.importedAt, seen: readRevOf(reads, r.athleteId) }))}
              textApproved={textApproved}
              owner={canTick}
              onReleased={(ids) => setReleasedNow((o) => ({ ...o, ...Object.fromEntries(ids.map((id) => [id, new Date()])) }))}
              onRefreshed={onRefreshed}
              rowStates={rowStates}
            />
            {shown.length === 0 ? (missing > 0 ? null : (
              <Body size={12} tone={color.textTertiary}>{COUNT_EMPTY}</Body>
            )) : (
              shown.map((row) => (
                <AthleteRow
                  key={row.athleteId}
                  row={row}
                  marks={marks}
                  report={reports?.[row.athleteId]}
                  onOpenReport={onOpenReport}
                  viewer={data.viewer}
                  canTick={canTick}
                  onTick={tickKeeping}
                  onUndo={undo}
                  onOpenHousehold={onOpenHousehold}
                />
              ))
            )}
          </>
        )}
      </div>
    </PhoneFrame>
  );
}

function AthleteRow({ row, marks, report, onOpenReport, viewer, canTick, onTick, onUndo, onOpenHousehold }) {
  const { athleteId, name } = row;
  const markControl = (docId) => {
    const words = markWords(docId);
    const milestone = markOf(marks, athleteId, docId);
    return (
      <ParallaxTick
        name={name}
        milestone={milestone}
        loadError={milestone === undefined}
        label={words.label}
        loadErrorText={words.loadError}
        viewer={viewer}
        canTick={canTick}
        readOnly={!canTick}
        onTick={() => onTick(athleteId, docId)}
        onUndo={() => onUndo(athleteId, docId)}
      />
    );
  };
  const family = row.householdName;
  const familyOpens = Boolean(family) && Boolean(onOpenHousehold) && Boolean(row.householdId);
  return (
    <Card large style={{ padding: '12px 14px' }}>
      <div data-roster-name style={{ font: `600 14px ${font.body}`, color: color.text, ...WRAP }}>{name}</div>
      {row.line || family ? (
        <div data-roster-line style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', marginTop: 2, font: `400 11px/${SMALL_LINE}px ${font.body}`, color: color.textTertiary }}>
          {row.line ? <span style={WRAP}>{row.line}</span> : null}
          {row.line && family ? <span aria-hidden="true" style={{ whiteSpace: 'pre' }}>{' · '}</span> : null}
          {family ? (
            familyOpens ? (
              <button type="button" data-roster-family onClick={() => onOpenHousehold(row.householdId)} style={familyLink}>{family}</button>
            ) : (
              <span style={{ font: `500 11px/${SMALL_LINE}px ${font.body}`, color: color.textSecondary, ...WRAP }}>{family}</span>
            )
          ) : null}
        </div>
      ) : null}
      {/* Two equal columns at every width (a label wraps inside its own); above the line's tap padding so the marks win the overlap. */}
      <div data-roster-marks style={{ position: 'relative', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', alignItems: 'start', gap: '4px 10px', marginTop: 6 }}>
        {markControl(INTAKE_DOC_ID)}
        {markControl(FITNESS_DOC_ID)}
      </div>
      <ReportLine report={report} flags={markFlags(marks, athleteId)} name={name} onOpen={onOpenReport ? () => onOpenReport(athleteId, name) : null} />
    </Card>
  );
}

/** The intake report line of one row: released carries a check mark and normal weight; hidden stays muted. Named with its athlete. */
function ReportLine({ report, flags, name, onOpen }) {
  const line = rosterLine(report, flags);
  if (!line) return null;
  const released = rosterReleased(report);
  const label = REPORT_COPY.reportLabel(name, line);
  const text = (
    <>
      {released ? <span aria-hidden="true">✓ </span> : null}
      {line}
    </>
  );
  return (
    <div data-roster-report style={{ marginTop: 6 }} aria-label={onOpen ? undefined : label} role={onOpen ? undefined : 'group'}>
      {onOpen ? (
        <button type="button" aria-label={label} onClick={onOpen} style={reportLine(released)}>{text}</button>
      ) : (
        <span style={{ ...reportLine(released), padding: 0, textDecoration: 'none' }}>{text}</span>
      )}
    </div>
  );
}
