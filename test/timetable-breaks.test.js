import test from 'node:test';
import assert from 'node:assert/strict';
import { separateBreaks, sharedBreaks, taggedBreaks } from '../src/timetable-breaks.js';
import { dayEntries, history, lessonsOn, saveImportedBreaks } from '../src/schedule.js';
import { parseTimetablePage } from '../src/timetable-parser.js';

function word(text, x, y, vertical = false) {
  return { text, x, y, width: 10, height: 8, vertical };
}
const labels = [
  word('G2-6', 140, 10), word('11:30–11:55', 100, 30), word('13:05–13:30', 300, 30),
  word('G1 lõunapaus / G3 täiendav õpiaeg ja liikumine õues', 108, 200, true),
  word('G3 lõunapaus / G1 täiendav õpiaeg ja liikumine õues. G2 lõunapaus kell 12.50-13.15, täiendav õpiaeg ja liikumine õues kell 13.15-13.30', 307, 200, true),
];
test('reads grade-specific lunch and the activity after it on each listed day', () => {
  const breaks = sharedBreaks(labels, [0, 1, 4], 50);
  for (const day of [0, 1, 4]) assert.deepEqual(breaks.filter((b) => b.day === day), [
    {day, kind: 'lunch', start: '12:50', end: '13:15'}, {day, kind: 'activity', start: '13:15', end: '13:30'},
  ]);
  assert.equal(breaks.length, 6);
  const g1 = sharedBreaks([word('G1-4', 100, 10), ...labels.slice(1)], [2], 50);
  assert.deepEqual(g1.map((b) => [b.kind, b.start, b.end]), [['lunch','11:30','11:55'], ['activity','13:05','13:30']]);
  assert.deepEqual(sharedBreaks(labels.slice(1), [2], 50), []);
});

test('labels gaps between consecutive classes and keeps merged classes intact', () => {
  const periods = [
    { number: 1, start: '09:00', end: '10:10' }, { number: 2, start: '10:20', end: '11:30' },
    { number: 3, start: '11:40', end: '12:50' }, { number: 4, start: '13:30', end: '14:40' },
  ];
  const rows = [...periods.map((p) => ({...p, day: 0})), {day: 1,start:'09:00',end:'11:30'}];
  const breaks = taggedBreaks(labels, [0,1], 50, periods, rows);
  assert.deepEqual(breaks.filter((b) => b.kind === 'break'), [
    {day:0, start:'10:10', end:'10:20', kind:'break'}, {day:0, start:'11:30', end:'11:40', kind:'break'},
  ]);
});

test('a meal and text printed in its time slot cannot become lessons or missed check-ins', () => {
  const sample = {day:0, start:'12:50', end:'13:15', room:''};
  const realLesson = {...sample, subject:'Lunch Club', start:'13:30', end:'14:30'};
  const bands = [{day:0,kind:'lunch',start:'12:50',end:'13:15'}];
  const result = separateBreaks([{...sample, subject:'Lõunapaus'}, {...sample, subject:'Teacher A'}, realLesson], bands);
  assert.deepEqual(result.rows, [realLesson]);
  const data = {since:'2026-12-07', lessons:[], checkIns:{}, cancelled:{}};
  assert.ok(saveImportedBreaks(data, 'pdf-id', result.breaks, data.since));
  assert.equal(saveImportedBreaks(data, 'pdf-id', result.breaks, data.since), false);
  assert.deepEqual(dayEntries(data, 0, [], data.since), bands);
  assert.deepEqual(lessonsOn(data, data.since), []);
  assert.deepEqual(history(data, data.since, new Date('2026-12-07T17:00:00')), []);
});

test('keeps the bold subject apart from the lighter staff caption in an untagged grid', () => {
  const rows = parseTimetablePage([
    word('09:00–09:45', 100, 10), word('10:00–10:45', 200, 10),
    word('Monday', 10, 40), {...word('Muusika', 100, 40), bold:true}, word('Lunch',200,40),
    word('Teacher A',100,55),
  ]).rows;
  assert.equal(rows[0].subject, 'Muusika');
  const result = separateBreaks(rows);
  assert.equal(result.rows.length, 1);
  assert.deepEqual(result.breaks, [{day:0,kind:'lunch',start:'10:00',end:'10:45'}]);
});

test('keeps light staff-only cells for review in a grid that uses bold lesson names', () => {
  const page = parseTimetablePage([
    word('09:00–09:45', 100, 10), word('10:00–10:45', 200, 10),
    word('Monday', 10, 40), {...word('Muusika', 100, 40), bold: true}, word('Teacher A', 200, 40),
  ]);
  const { rows } = separateBreaks(page.rows, [], page.lightCaptions);
  assert.equal(rows[0].uncertain, false);
  assert.equal(rows[1].uncertain, true);
});

test('both years named on a shared break use its printed time', () => {
  for (const title of ['G1-4','G3-2','G2-6']) {
    const words = [word(title,140,10), word('11:30–11:55',100,30), word('G1 / G3 lõuna',104,24)];
    const breaks = sharedBreaks(words,[0],50);
    assert.deepEqual(breaks, title === 'G2-6' ? [] : [{day:0,kind:'lunch',start:'11:30',end:'11:55'}]);
  }
});
