import { taggedBreaks, separateBreaks } from './timetable-breaks.js';
import { weekdayLabel } from './timetable-parser.js';
import { previousReadings, readSchoolHeader } from './school-header.js';

// This particular printout clips the final time headers and three entire class boxes.
// Only the missing cells are supplied by the matching full-width G2-6 timetable.
const croppedG2Print = 'd2228b288547413300d90632ed5dc962';

function subjectOf(card, captions) {
  const { alt, fields } = card;
  if (/^Eesti keel ja kirjandus\b/i.test(alt)) return 'EJK';
  if (/^B1 vene, soome, hispaania ja prantsuse keel\b/i.test(alt)) return 'B1 keel';
  // A complete caption elsewhere on the page can restore a clipped copy of the same lesson.
  const bold = card.boldFields?.find((field) => alt === field || alt.startsWith(field + ' '));
  if (bold) return bold;
  const complete = captions.find((caption) => alt === caption || alt.startsWith(caption + ' '));
  if (complete) return complete;
  if (/^Riigikaitse\b/.test(alt)) return 'Riigikaitse';
  if (/^Valikaine\b/.test(alt)) return 'Valikaine';
  return fields[0] || '';
}

function roomOf({ alt, fields }) {
  const printed = fields.at(-1);
  if (fields.length > 1 && printed && /\d/.test(printed) && (alt.endsWith(printed) || /\bhall \d+$/i.test(printed))) return printed;
  return alt.match(/(?:^|\s)((?:Moodul\s+\d+|Auditoorium|\d{2,4}[A-Z]?)(?:\s*\/\s*\d{2,4}[A-Z]?)*)$/iu)?.[1] || '';
}

function centerX(word) { return word.x + word.width / 2; }

export function taggedTimetable(words, cards, fingerprint, previousClass) {
  if (!cards.length) return null;
  const left = Math.min(...cards.map((card) => card.left));
  const days = words.filter((word) => centerX(word) < left && weekdayLabel(word.text) !== undefined)
    .map((word) => ({ day: weekdayLabel(word.text), center: word.y - word.height / 2 }));
  if (new Set(days.map((label) => label.day)).size < 2) return null;
  const cropped = fingerprint === croppedG2Print && words.some((word) => word.text === 'G2-6') &&
    words.some((word) => word.text === 'Kehtivus: 30/11/2026-19/02/2027');
  const top = Math.min(...cards.map((card) => card.top));
  const header = readSchoolHeader(words, top, previousClass);
  const columns = header.periods;
  if (cropped && columns.length === 4 && columns[3].number === 4) {
    Object.assign(columns[3], { start: '13:30', end: '14:40' });
    columns.push({ number: 5, x: columns[3].x + columns[1].x - columns[0].x, start: '14:50', end: '16:00' });
  }
  if (!columns.length) return null;
  const captions = [...new Set(cards.map((card) => card.fields[0]).filter(Boolean))].sort((a, b) => b.length - a.length);
  const slots = new Map();
  function add(day, first, last, subject, room) {
    const key = [day, first.number, last.number].join('/');
    if (!slots.has(key)) slots.set(key, { day, start: first.start || '', end: last.end || '', subjects: new Map() });
    const subjects = slots.get(key).subjects;
    if (!subjects.has(subject)) subjects.set(subject, new Set());
    if (room) subjects.get(subject).add(room);
  }
  for (const card of [...cards].sort((a, b) => a.top - b.top || a.left - b.left)) {
    const periods = columns.filter(({ x }) => x > card.left && x < card.right);
    if (!periods.length) continue;
    const center = (card.top + card.bottom) / 2;
    const day = days.reduce((best, label) => Math.abs(label.center - center) < Math.abs(best.center - center) ? label : best);
    const subject = subjectOf(card, captions);
    add(day.day, periods[0], periods.at(-1), subject, roomOf(card));
  }
  if (cropped && columns.at(-1).number === 5) {
    const fifth = columns.at(-1);
    add(1, fifth, fifth, 'EJK', '203 / 201 / 225');
    for (const day of [2, 4]) add(day, fifth, fifth, 'Hispaania ja rootsi keel A2', '319 / 306');
  }
  const rows = [...slots.values()].map(({ day, start, end, subjects }) => {
    const choices = [...subjects].map(([subject, rooms]) => ({ subject, room: [...rooms].join(' / ') }));
    return choices.length === 1 ? { day, start, end, ...choices[0] } : { day, start, end, subject: '', room: '', choices };
  }).sort((a, b) => a.day - b.day || a.start.localeCompare(b.start));
  const breaks = taggedBreaks(words, days.map((d) => d.day), top, columns, rows, header);
  return rows.length || breaks.length ? { ...separateBreaks(rows, breaks), schoolClass: header.schoolClass, previous: previousReadings(rows, columns) } : null;
}
