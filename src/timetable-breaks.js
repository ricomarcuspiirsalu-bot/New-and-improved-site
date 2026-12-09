import { times } from './timetable-parser.js';
import { readSchoolHeader } from './school-header.js';
import { validLesson } from './schedule.js';

export const breakNames = { lunch: 'Lunch', activity: 'Study and outdoor time', break: 'Break' };

export function breakKind(label) {
  const name = label.trim().toLowerCase().replace(/^(?:g\d+\s+)+/i, '').replace(/[.!:]$/, '').trim();
  if (/^(?:lõuna(?:paus|söök|vahetund)?|söögivahetund|söögipaus|lunch(?:\s+(?:break|time))?|lunchtime|meal\s+break|eating\s+time)$/.test(name)) return 'lunch';
  if (/^(?:täiendav õpiaeg ja liikumine õues|study and outdoor time)$/.test(name)) return 'activity';
  if (/^(?:vahetund|paus|break|recess|short break)$/.test(name)) return 'break';
}

function breakClauses(text, grade, clock) {
  let applies = true;
  const sharedYears = [];
  const result = [];
  for (const clause of text.split(/\s*\/\s*|[,;]|\.\s+(?=[\p{L}])/u)) {
    const group = clause.match(/^\s*(G\d+)\b/i);
    if (group) {
      sharedYears.push(group[1].toUpperCase());
      if (clause.trim().toUpperCase() === group[1].toUpperCase()) continue;
      applies = sharedYears.includes(grade);
      sharedYears.length = 0;
    }
    if (!applies) continue;
    const range = times(clause)[0];
    const label = (range ? clause.slice(0, range.index) : clause).replace(/\s+(?:kell|at)\s*$/i, '');
    const kind = breakKind(label);
    const period = range || clock;
    if (kind && period?.end && validLesson({ ...period, day: 0, subject: kind })) {
      result.push({ kind, start: period.start, end: period.end });
    }
  }
  return result;
}

// The tall shared columns print each grade's instructions vertically. A note
// can override the default time in the header or split it into two activities.
export function sharedBreaks(words, days, headerBottom, header = readSchoolHeader(words, headerBottom)) {
  const grade = header.schoolClass?.slice(0, 2);
  const clocks = header.clocks;
  const vertical = words.filter((w) => w.vertical);
  const center = (w) => w.vertical ? w.x : w.x + w.width / 2;
  const periods = [];
  for (const clock of clocks) {
    const x = center(clock);
    const others = clocks.filter((w) => w !== clock).map((w) => Math.abs(center(w) - x));
    const radius = others.length ? Math.min(...others) / 2 : clock.width;
    const nearby = (w) => Math.abs(center(w) - x) < radius;
    const notes = vertical.filter(nearby);
    const labels = notes.length ? notes : header.fields.filter((w) => w.y < clock.y && nearby(w));
    for (const label of labels) periods.push(...breakClauses(label.text, grade, times(clock.text)[0]));
  }
  // An explicit range is readable even when its column header was cropped.
  for (const note of vertical) periods.push(...breakClauses(note.text, grade));
  const result = [];
  for (const day of new Set(days)) {
    for (const period of periods) {
      if (!result.some((b) => b.day === day && b.start === period.start && b.end === period.end && b.kind === period.kind)) {
        result.push({ day, ...period });
      }
    }
  }
  return result;
}

export function taggedBreaks(words, days, headerBottom, periods, lessons, header) {
  const breaks = sharedBreaks(words, days, headerBottom, header);
  for (const day of new Set(days)) {
    const daily = lessons.filter((r) => r.day === day);
    for (let i = 1; i < periods.length; i++) {
      const first = periods[i - 1], next = periods[i];
      if (first.number + 1 !== next.number || !first.end || !next.start || first.end >= next.start ||
        !daily.some((r) => r.end === first.end) || !daily.some((r) => r.start === next.start)) continue;
      let start = first.end;
      const labelled = breaks.filter((b) => b.day === day && b.end > start && b.start < next.start)
        .sort((a, b) => a.start.localeCompare(b.start));
      for (const b of labelled) {
        if (start < b.start) breaks.push({ day, start, end: b.start, kind: 'break' });
        if (start < b.end) start = b.end;
      }
      if (start < next.start) breaks.push({ day, start, end: next.start, kind: 'break' });
    }
  }
  return breaks.sort((a, b) => a.day - b.day || a.start.localeCompare(b.start));
}

// Ordinary line-based or scanned timetables may list lunch just like a subject.
export function separateBreaks(rows, bands = [], lightCaptions = new Set()) {
  const lessons = [], breaks = [...bands];
  for (const row of rows) {
    const kind = breakKind(row.subject);
    if (kind) {
      if (validLesson(row) && !row.uncertain) breaks.push({ day: row.day, start: row.start, end: row.end, kind });
    } else if (!bands.some((b) => b.day === row.day && row.start >= b.start && row.end && row.end <= b.end)) {
      lessons.push(lightCaptions.has(row) ? { ...row, uncertain: true } : row);
    }
  }
  return { rows: lessons, breaks };
}
