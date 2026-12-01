import React from 'react';
import { color, font, radius } from '../../tokens';
import { Card } from '../Primitives';
import { LABEL, RATING_MAX, SUMMARY_FOCUS, linkAllowed, paragraphs, ratingWords } from '../../data/seasonReport';

/*
 * The pieces of the intake report page (hq card 42). Body text is 16 px, long
 * unbroken text wraps (overflow-wrap: anywhere on a min-width 0 column), and
 * a note keeps its line breaks (white-space: pre-line).
 */

const body = { font: `400 16px/1.55 ${font.body}`, color: color.textSecondary, margin: 0, overflowWrap: 'anywhere', minWidth: 0 };
const h2 = { font: `700 18px/1.3 ${font.head}`, color: color.text, margin: 0, overflowWrap: 'anywhere' };

// A paragraph's leading **phrase** (the numbers note only): the phrase as bold text, built as React elements, the rest as written.
const LEAD_IN = /^\*\*([^*\s](?:[^*\n]{0,58}[^*\s])?)\*\*/;
const withLeadIn = (p) => {
  const m = LEAD_IN.exec(p);
  return m ? [<strong key="lead">{m[1]}</strong>, p.slice(m[0].length)] : p;
};

/** Text with blank lines as paragraphs; a single line break inside one is kept. leadIns: a leading **phrase** is bold. */
export function Paragraphs({ text, style, leadIns = false }) {
  const list = paragraphs(text);
  if (!list.length) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, ...style }}>
      {list.map((p, i) => <p key={i} style={{ ...body, whiteSpace: 'pre-line' }}>{leadIns ? withLeadIn(p) : p}</p>)}
    </div>
  );
}

/** A heading (when it has a title) with its text, or nothing when the text is empty. */
export function Section({ title, text, children }) {
  if (!text && !children) return null;
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {title ? <h2 style={h2}>{title}</h2> : null}
      {text ? <Paragraphs text={text} /> : null}
      {children}
    </section>
  );
}

/**
 * Five steps and the rating in words: the words carry it, the filled steps are the picture. An area with no rating
 * shows "Not rated" alone: five empty steps would read as a score of zero.
 */
export function RatingMark({ rating }) {
  const rated = Number.isInteger(rating) && rating >= 1 && rating <= RATING_MAX;
  const n = rated ? rating : 0;
  if (!rated) return <span style={{ font: `600 16px ${font.body}`, color: color.text }}>{ratingWords(rating)}</span>;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
      <span aria-hidden="true" style={{ display: 'flex', gap: 4, flex: 'none' }}>
        {Array.from({ length: RATING_MAX }, (_, i) => (
          <span
            key={i}
            style={{ width: 18, height: 10, borderRadius: radius.pill, boxSizing: 'border-box', border: `1.5px solid ${color.primary}`, background: i < n ? color.primary : 'transparent' }}
          />
        ))}
      </span>
      <span style={{ font: `600 16px ${font.body}`, color: color.text }}>{ratingWords(rating)}</span>
    </div>
  );
}

/**
 * One area: title, rating, body, link (https only, new tab), focus. An end-of-year area (Warrior, Artist) is muted with the
 * existing tokens, says "End-of-year metric" where the rating sits and shows no rating mark and no focus line, whatever
 * is stored; its text and link stay.
 */
export function AreaCard({ area, rating, focus, focusLabel, endOfYear = false }) {
  return (
    <Card large tone={endOfYear ? 'dimmed' : 'default'}>
      <section style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
        <h2 style={endOfYear ? { ...h2, color: color.textSecondary } : h2}>{area.title}</h2>
        {endOfYear
          ? <span style={{ font: `600 16px ${font.body}`, color: color.textSecondary }}>{LABEL.endOfYear}</span>
          : <RatingMark rating={rating} />}
        <Paragraphs text={area.body} />
        {linkAllowed(area.linkUrl) && area.linkLabel ? (
          <a
            href={area.linkUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{ ...body, color: color.primary, minHeight: 44, display: 'flex', alignItems: 'center', fontWeight: 600 }}
          >
            {area.linkLabel}
          </a>
        ) : null}
        {focus && !endOfYear ? <p style={{ ...body, color: color.text, whiteSpace: 'pre-line' }}><strong>{focusLabel}:</strong> {focus}</p> : null}
      </section>
    </Card>
  );
}

/** The summary as a stacked list at any width: area, rating, focus. An end-of-year row says so in the secondary colour and has no focus. */
export function SummaryList({ rows }) {
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
      {rows.map((r) => (
        <li key={r.key} style={{ borderTop: `1px solid ${color.rule}`, paddingTop: 10, minWidth: 0 }}>
          <div style={{ font: `600 16px ${font.body}`, color: color.text, overflowWrap: 'anywhere' }}>{r.title}</div>
          <div style={{ ...body, fontWeight: 400, color: r.endOfYear ? color.textSecondary : color.primary }}>{r.rating}</div>
          {r.focus && !r.endOfYear ? <div style={{ ...body, whiteSpace: 'pre-line' }}><strong>{SUMMARY_FOCUS}</strong> {r.focus}</div> : null}
        </li>
      ))}
    </ul>
  );
}

/** One of the two numbers, shown only when present. */
export function NumberTile({ label, value, unit }) {
  return (
    <div style={{ flex: '1 1 140px', minWidth: 0 }}>
      <div style={{ font: `700 28px ${font.head}`, color: color.text }}>{value}{unit ? <span style={{ font: `400 16px ${font.body}`, color: color.textSecondary }}> {unit}</span> : null}</div>
      <div style={{ ...body, fontSize: 14 }}>{label}</div>
    </div>
  );
}
