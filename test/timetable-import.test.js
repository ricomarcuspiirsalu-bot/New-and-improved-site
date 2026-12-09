import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTimetablePage, classifyImport } from '../src/timetable-parser.js';

function page(lines) {
  return lines.flatMap((cells, i) => cells.flatMap((text, j) => text
    ? [{ x: j * 150, y: i * 18, width: text.length * 5, height: 12, text }]
    : []));
}

test('reads Estonian headings, room columns, and separated start and end times', () => {
  const { rows } = parseTimetablePage(page([['Esmaspäev'], ['8.05', '8.50', 'Eesti keel', '102'], ['Tuesday 1:15 PM–2:00 PM Maths | C12']]));
  assert.deepEqual(rows.map(({ day, start, end, room, subject }) => [day, start, end, subject, room]), [
    [0, '08:05', '08:50', 'Eesti keel', '102'], [1, '13:15', '14:00', 'Maths', 'C12'],
  ]);
});

test('maps sparse weekday columns and weekly rows with periods as columns', () => {
  const { rows } = parseTimetablePage(page([['Time','Monday','Tuesday','Wednesday'], ['09:00–09:45', 'Algebra', '', 'Biology']]));
  assert.deepEqual(rows.map((r) => [r.day, r.subject]), [[0, 'Algebra'], [2, 'Biology']]);
  const transposed = parseTimetablePage(page([['Day','09:00–09:45','10:00–10:45'], ['E','History','Physics'], ['T','','Algebra']]));
  assert.deepEqual(transposed.rows.map((r) => [r.day, r.start, r.subject]), [
    [0, '09:00', 'History'], [0, '10:00', 'Physics'], [1, '10:00', 'Algebra'],
  ]);
});

test('deduplicates and isolates overlapping, incomplete and uncertain rows', () => {
  const row = {day: 0, start:'08:00', end:'08:45', subject:'Maths', room:'101'};
  const conflict = { ...row, subject:'Biology' };
  const clean = { ...row, day:1 };
  const incomplete = { ...row, day:-1 };
  const uncertain = { ...row, day:3, uncertain:true };
  const batch = classifyImport([row, conflict, clean, clean, incomplete, uncertain], [row]);
  assert.equal(batch.duplicates, 2);
  assert.deepEqual(batch.ready, [clean]);
  assert.deepEqual(batch.review, [conflict, incomplete, uncertain]);
  assert.deepEqual(classifyImport([row, conflict], []).ready, []);
});

test('keeps wrapped grid cells with their period and recognises split time headers', () => {
  const cells = page([['', '09:00 – 09:45', '10:00 – 10:45'], ['Mon', 'World', 'Biology'], ['', 'History', 'Room B9'], ['Tue', '', 'Art']]);
  const header = cells.shift();
  const words = ['09:00', '–', '09:45'].map((text, i) => ({ ...header, text, x: header.x + [0, 29, 38][i], width: text.length * 5 }));
  const { rows } = parseTimetablePage([...words, ...cells]);
  assert.deepEqual(rows.map((r) => [r.day, r.start, r.subject, r.room]), [
    [0, '09:00', 'World History', ''], [0, '10:00', 'Biology', 'B9'], [1, '10:00', 'Art', ''],
  ]);
});

test('interprets shared AM/PM suffixes and preserves subjects starting with Am', () => {
  const { rows } = parseTimetablePage(page([['Friday 1:15–2:00 PM Art'], ['11:30–1:00 p.m. Music'], ['09:00–09:45 American Literature']]));
  assert.deepEqual(rows.map((r) => [r.start, r.end, r.subject]), [
    ['13:15', '14:00', 'Art'], ['11:30', '13:00', 'Music'], ['09:00', '09:45', 'American Literature'],
  ]);
});

test('accepts both the Estonian R and the English F as Friday labels', () => {
  for (const letter of ['R', 'F']) {
    const { rows } = parseTimetablePage(page([[letter], ['09:00–09:45 Muusika']]));
    assert.equal(rows[0].day, 4);
  }
});

test('keeps wrapped lines above a centred weekday label in that weekday’s row', () => {
  const { rows } = parseTimetablePage(page([
    ['', '09:00–09:45', '10:00–10:45'],
    ['', 'World', 'Biology'], ['E', 'History', 'Room B9'], ['', '', ''],
    ['', 'Music', ''], ['T', 'Room A2', 'Art'], ['', '', 'Club'],
  ]));
  assert.deepEqual(rows.map((r) => [r.day, r.subject, r.room]), [
    [0, 'World History', ''], [0, 'Biology', 'B9'], [1, 'Music', 'A2'], [1, 'Art Club', ''],
  ]);
});
