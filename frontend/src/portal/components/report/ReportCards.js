import React from 'react';
import { useNavigate } from 'react-router-dom';
import { TOUCH_MIN, color, font } from '../../tokens';
import Button from '../Button';
import { Body, Card, SectionLabel } from '../Primitives';
import { useOwnAthlete, useReports } from '../../hooks/seasonReport';
import { CARD, REASON, STATUS, firstNameOf, isReport, reportPath, staffLine } from '../../data/seasonReport';

const titleStyle = { font: `600 16px/1.4 ${font.body}`, color: color.text, overflowWrap: 'anywhere', minWidth: 0 };

/**
 * The family home: one card per released report for these athletes
 * ("Ava's intake report" -> the report). Two athletes with two released
 * reports show two cards; none shows nothing. Models ConsentHomeCard.
 * `self` is the self-managed adult's own home: their own athlete is the one read.
 * @param {{athletes: ?Array<{id: string, name: ?string}>, self: ?boolean}} props
 */
export function ReportHomeCards({ athletes, self = false }) {
  const own = useOwnAthlete(self);
  const list = (self ? [own.data] : athletes || []).filter((a) => a && a.id);
  const { data } = useReports(list.map((a) => a.id));
  const cards = list.filter((a) => data?.[a.id]?.status === STATUS.released);
  if (!cards.length) return null;
  return cards.map((a) => <OpenCard key={a.id} athleteId={a.id} title={CARD.title(firstNameOf(a.name))} name={a.name} />);
}

function OpenCard({ athleteId, title, name }) {
  const navigate = useNavigate();
  return (
    <Card large tone="green">
      <div style={titleStyle}>{title}</div>
      <Button variant="outline" height={TOUCH_MIN} onClick={() => navigate(reportPath(athleteId), { state: { name } })} style={{ marginTop: 12 }}>
        {CARD.open}
      </Button>
    </Card>
  );
}

/**
 * The athlete page: a family sees the released report's card; staff see a
 * card with the report's state (nothing imported, hidden, released on a
 * date) that opens it. The owner releases from the report page this opens.
 */
export function ReportStateCard({ athleteId, name, role }) {
  const navigate = useNavigate();
  const staff = role !== 'parent';
  const { data } = useReports(athleteId ? [athleteId] : []);
  const report = data?.[athleteId] ?? null;
  if (!staff) return report?.status === STATUS.released ? <OpenCard athleteId={athleteId} title={CARD.title(firstNameOf(name))} name={name} /> : null;
  if (!data) return null;
  return (
    <Card>
      <SectionLabel>{CARD.staffTitle}</SectionLabel>
      <Body size={14} style={{ marginTop: 6 }}>{isReport(report) ? staffLine(report) : REASON.none}</Body>
      {isReport(report) ? (
        <Button variant="outline" height={TOUCH_MIN} onClick={() => navigate(reportPath(athleteId), { state: { name } })} style={{ marginTop: 10 }}>
          {CARD.open}
        </Button>
      ) : null}
    </Card>
  );
}
