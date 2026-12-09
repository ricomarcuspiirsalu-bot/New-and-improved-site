import { times, weekdayLabel } from './timetable-parser.js';

const periodNumber = /^(\d{1,2})(?:\s*\.?\s*(?:tund|period)\b|\s*\.?$)/i;
const classTitle = /^G\s*([123])(?:\s*[-‐‑‒–—−]\s*([\dA-Z]+))?$/i;
const yearToken = /\bG\s*([123])\b/gi;
const breakText = /lõuna|vahetund|õpiaeg|\blunch\b|\bbreak\b|\brecess\b/i;
const punctuation = (text) => /^[-‐‑‒–—−.:]+$/.test(text);
const center = (field) => field.x + field.width / 2;

// OCR returns individual words. PDF text can also split a class title or a
// time range into several runs. Rejoin neighbours on the same printed line.
function headerFields(words, bottom) {
  const lines = [];
  for (const word of words.filter((w) => !w.vertical && w.y < bottom).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = lines.findLast((line) =>
      Math.abs(line.y - word.y) <= Math.max(1, Math.max(line.height, word.height) * 0.4));
    if (line) {
      line.words.push(word);
      line.height = Math.max(line.height, word.height);
    } else lines.push({ y: word.y, height: word.height, words: [word] });
  }
  return lines.flatMap((line) => {
    const fields = [];
    for (const word of line.words.sort((a, b) => a.x - b.x)) {
      const prev = fields.at(-1);
      const gap = prev && word.x - (prev.x + prev.width);
      const joinedPunctuation = prev && (punctuation(prev.text) || punctuation(word.text));
      const height = prev && Math.max(prev.height, word.height);
      if (prev && gap >= -height * 0.3 && gap <= height &&
        (joinedPunctuation || Math.min(prev.height, word.height) >= height * 0.68)) {
        prev.text += ' ' + word.text;
        prev.width = Math.max(prev.width, word.x + word.width - prev.x);
        prev.height = height;
        if (word.confidence != null && !punctuation(word.text)) prev.confidence = Math.min(prev.confidence ?? 100, word.confidence);
      } else fields.push({ ...word });
    }
    return fields;
  });
}

function readTitle(fields) {
  const classes = new Set();
  for (const field of fields) {
    const title = field.text.trim().replace(/^(?:tunniplaan|timetable|klass|class)\s*[:·]?\s+/i, '')
      .replace(/\s+(?:tunniplaan|timetable)$/i, '');
    const match = title.match(classTitle);
    const grade = title.match(/^(?:grade\s+(10|11|12)|(10|11|12)\s*\.?(?:\s*klass))$/i);
    if (grade) classes.add('G' + (Number(grade[1] || grade[2]) - 9));
    if (match) classes.add('G' + match[1] + (match[2] ? '-' + match[2].toUpperCase() : ''));
  }
  if (classes.size === 1) return [...classes][0];
  return null;
}

function clockRanges(field) {
  return times(field.text.replace(/\s*([:.])\s*(?=\d{2})/g, '$1'));
}

function selectTime(fields, schoolClass, clock) {
  const grade = schoolClass?.slice(0, 2);
  const overrides = [];
  const common = [];
  let hasOverrides = false;
  let years = [];
  for (const field of fields) {
    const text = field.text.replace(/\s*([:.])\s*(?=\d{2})/g, '$1');
    let offset = 0;
    for (const range of times(text)) {
      const labels = [...text.slice(offset, range.index).matchAll(yearToken)].map((m) => 'G' + m[1]);
      if (labels.length) years = labels;
      if (years.length) hasOverrides = true;
      if (years.includes(grade)) overrides.push(range);
      else if (!years.length) common.push(range);
      offset = range.index + range.length;
      years = [];
    }
    const trailing = [...text.slice(offset).matchAll(yearToken)].map((m) => 'G' + m[1]);
    if (trailing.length) { years = trailing; hasOverrides = true; }
  }
  const matches = overrides.length ? overrides : common;
  const different = new Set(matches.map((r) => r.start + '/' + r.end));
  const unknown = (hasOverrides && !grade) || years.includes(grade) || different.size > 1;
  const time = unknown ? null : matches[0] || clock;
  return { start: time?.start || '', end: time?.end || '' };
}

export function readSchoolHeader(words, bodyTop, previousClass = null) {
  const fields = headerFields(words, bodyTop);
  const clockLines = [];
  for (const field of fields.filter((f) => /^\d{1,2}\s*[:.]\s*\d{2}/.test(f.text))) {
    const line = clockLines.find((line) => Math.abs(line[0].y - field.y) <= Math.max(1, field.height * 0.5));
    if (line) line.push(field);
    else clockLines.push([field]);
  }
  const clocks = clockLines.sort((a, b) => b.length - a.length || b[0].y - a[0].y)[0] || [];
  // Class numbers and room numbers can appear above a vertically centred weekday.
  // Only the area above the regular clock row contains period headings.
  const clockY = clocks.length ? Math.min(...clocks.map((f) => f.y)) : bodyTop;
  const upper = fields.filter((f) => f.y < clockY);
  const headings = upper.filter((f) => periodNumber.test(f.text)).sort((a, b) => a.x - b.x);
  const firstHeadingY = headings.length ? Math.min(...headings.map((f) => f.y)) : clockY;
  const schoolClass = readTitle(upper.filter((f) => f.y < firstHeadingY)) || previousClass;
  const periods = [];
  if (headings.length) {
    const breakCenters = [...upper, ...words.filter((w) => w.vertical)].filter((w) => breakText.test(w.text))
      .map((w) => w.vertical ? w.x : center(w));
    for (const heading of headings) {
      // The centre of the printed regular range is the centre of its column.
      // Keep neighbouring lunch and lesson columns out of the match.
      const x = center(heading);
      const neighbours = [...headings.filter((h) => h !== heading).map(center), ...breakCenters];
      const belongs = (cx) => neighbours.every((other) => Math.abs(cx - x) < Math.abs(cx - other));
      const clock = clocks.filter((f) => belongs(center(f))).sort((a, b) => Math.abs(center(a) - x) - Math.abs(center(b) - x))[0];
      const inClockColumn = (cx) => !clock || clocks.every((other) => other === clock ||
        Math.abs(cx - center(clock)) <= Math.abs(cx - center(other)));
      const notes = fields.filter((f) => f !== clock && f.y >= heading.y - heading.height * 0.4 &&
        (!clock || f.y < clock.y) && belongs(center(f)) && inClockColumn(center(f)) && !breakText.test(f.text))
        .sort((a, b) => a.y - b.y || a.x - b.x);
      const regular = clock && clockRanges(clock)[0];
      periods.push({ number: parseInt(heading.text, 10), x: clock ? center(clock) : x,
        regularStart: regular?.start, regularEnd: regular?.end, ...selectTime(notes, schoolClass, regular) });
    }
  }
  return { schoolClass, periods, fields, clocks };
}

// Use the same physical columns for a text-only export or the words from OCR.
// Extra clock columns reserve space for breaks so later subjects stay aligned.
export function readTextGrid(words, previousClass) {
  const horizontal = words.filter((w) => !w.vertical);
  const markers = horizontal.filter((w) => weekdayLabel(w.text) !== undefined);
  const top = markers.length ? Math.min(...markers.map((w) => w.y)) : Infinity;
  const header = readSchoolHeader(words, top, previousClass);
  const first = header.clocks.length ? { x: center(header.clocks[0]) } : header.periods[0];
  const days = markers.filter((w) => !first || center(w) < first.x).map((w) => weekdayLabel(w.text));
  if ((!header.schoolClass && !header.periods.length) || header.clocks.length < 2 || !days.length) {
    return { header, body: horizontal, top, days };
  }
  const columns = [...header.periods];
  for (const clock of header.clocks) {
    const x = center(clock);
    if (columns.some((p) => p.x === x)) continue;
    const breakColumn = [...header.fields, ...words.filter((w) => w.vertical)].some((w) => {
      if (!breakText.test(w.text)) return false;
      const labelX = w.vertical ? w.x : center(w);
      return header.clocks.every((other) => Math.abs(labelX - x) <= Math.abs(labelX - center(other)));
    });
    const time = clockRanges(clock)[0];
    columns.push({ x, start: time?.start || '', end: time?.end || '', skip: breakColumn, uncertain: clock.confidence < 65 });
  }
  const end = Math.max(...header.clocks.map((f) => f.y));
  return { header, body: horizontal.filter((w) => w.y > end + 1), top, days,
    columns: columns.sort((a, b) => a.x - b.x) };
}

// Older imports could save the regular range for a class with a printed override.
// Reconstruct those precise entries so re-import can repair only matching readings.
export function previousReadings(rows, periods) {
  return rows.flatMap((row) => {
    const first = periods.find((p) => p.start && p.start === row.start);
    const last = periods.find((p) => p.end && p.end === row.end);
    const start = first?.regularStart || row.start;
    const end = last?.regularEnd || row.end;
    if (start === row.start && end === row.end) return [];
    return (row.choices || [row]).map((option) => ({ day: row.day, start, end, subject: option.subject, room: option.room }));
  });
}
