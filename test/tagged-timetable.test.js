import test from 'node:test';
import assert from 'node:assert/strict';
import { taggedTimetable } from '../src/tagged-timetable.js';
import { classifyImport } from '../src/timetable-parser.js';

function word(text, x, y, height = 10) {
  return { text, x: x - 5, y, width: 10, height };
}
function card(left, right, top, bottom, subject, alt = subject, room = '') {
  return { left, right, top, bottom, alt, fields: [subject, room].filter(Boolean) };
}
const header = [
  word('G2-6', 220, 10), word('1', 100, 25), word('2', 200, 25),
  word('G1 lõuna', 300, 25), word('3. tund G2 11.40-12.50', 400, 25),
  word('09:00 - 10:10', 100, 40), word('10:20 - 11:30', 200, 40),
  word('11:30 - 11:55', 300, 40), word('11:55 - 13:05', 400, 40),
  word('E', 15, 105, 30), word('T', 15, 185, 30), word('F', 15, 265, 30),
];

test('maps full lesson boxes to day bands and numbered periods including the grade override', () => {
  const { rows } = taggedTimetable(header, [
    card(50, 150, 130, 210, 'Maths'), // Tuesday text can appear before the T gutter label.
    card(50, 150, 90, 130, 'Ekjk', 'Eesti keel ja kirjandus EKK-8 201', '201'),
    card(350, 450, 50, 130, 'B1 vene, soome, hispaania ja prantsuse keel'),
    card(250, 350, 50, 290, 'Lunch'), // unnumbered break column
    card(50, 150, 50, 90, 'Ekjk', 'Eesti keel ja kirjandus EKK-7 203', '203'),
    card(150, 250, 50, 130, 'Muusika', 'Muusika Moodul 2', 'Moodul 2'),
    card(50, 250, 210, 290, 'Art'),
  ]);
  assert.deepEqual(rows.map((r) => [r.day, r.start, r.end, r.subject, r.room]), [
    [0, '09:00', '10:10', 'EJK', '203 / 201'], [0, '10:20', '11:30', 'Muusika', 'Moodul 2'],
    [0, '11:40', '12:50', 'B1 keel', ''], [1, '09:00', '10:10', 'Maths', ''],
    [4, '09:00', '11:30', 'Art', ''],
  ]);
  const otherGroup = header.map((item) => item.text === 'G2-6' ? { ...item, text: 'G3-1' } : item);
  const { rows: [row] } = taggedTimetable(otherGroup, [card(350, 450, 50, 130, 'Biology')]);
  assert.deepEqual([row.start, row.end], ['11:55', '13:05']);
});

test('presents parallel subjects once and recognises the chosen option on re-import', () => {
  const { rows: [slot] } = taggedTimetable(header, [
    card(50, 250, 50, 90, 'Art', 'Art 301', '301'),
    card(50, 250, 90, 130, 'IT', 'IT 104', '104'),
  ]);
  assert.deepEqual(slot.choices, [{subject: 'Art', room: '301'}, {subject: 'IT', room: '104'}]);
  assert.deepEqual(classifyImport([slot], []).review, [slot]);
  assert.equal(classifyImport([slot], [{...slot, ...slot.choices[1]}]).duplicates, 1);
});

test('a different cropped export leaves missing times for review', () => {
  const words = [...header, word('4', 500, 25), word('13:30 - 1', 500, 40)];
  const { rows } = taggedTimetable(words, [card(450, 550, 50, 130, 'Mentortund')], 'different-file');
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].start, rows[0].end], ['13:30', '']);
  assert.deepEqual(classifyImport(rows, []).review, rows);
});

test('a numbered period with a missing clock cannot borrow the adjacent lunch time', () => {
  const words = [word('1', 100, 25), word('Lunch', 145, 25), word('2', 200, 25),
    word('12:50–13:15', 143, 40), word('13:30–14:40', 200, 40),
    word('E', 15, 105, 30), word('T', 15, 185, 30)];
  const grid = taggedTimetable(words, [card(75, 120, 50, 130, 'Maths')]);
  assert.deepEqual(grid.rows.map((r) => [r.subject,r.start,r.end]), [['Maths','','']]);
  assert.deepEqual(grid.breaks.map((b) => [b.kind,b.start,b.end]), [
    ['lunch','12:50','13:15'], ['lunch','12:50','13:15'],
  ]);
});
