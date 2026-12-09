import test from 'node:test';
import assert from 'node:assert/strict';
import { previousReadings, readSchoolHeader, readTextGrid } from '../src/school-header.js';
import { taggedTimetable } from '../src/tagged-timetable.js';
import { parseTimetablePage } from '../src/timetable-parser.js';

function w(text, x, y, height = 10) {
  return { text, x, y, width: text.length * 5, height };
}
function sheet(title) {
  return [
    ...title, w('2', 75, 43), w('3.', 233, 43), w('tund', 247, 43), w('G2', 271, 43),
    w('11.40', 285, 43), w('–', 310, 43), w('12.50', 317, 43), w('4', 458, 43),
    w('10:20–11:30', 48, 69), w('11:55', 256, 69), w('–', 283, 69), w('13:05', 291, 69),
    w('13:30–14:40', 431, 69), w('E', 10, 112), w('Music', 254, 112), w('T', 10, 152), w('Art', 254, 152),
  ];
}
for (const [title, schoolClass, expected] of [
  [[w('G',145,20,20),w('2',152,20,20),w('–',160,20,20),w('6',166,20,20)],'G2-6',['11:40','12:50']],
  [[w('Class G1-4',145,20,20)],'G1-4',['11:55','13:05']],
  [[w('G3',145,20,20)],'G3',['11:55','13:05']],
]) {
  test(schoolClass + ' uses its printed time in tagged, untagged and word-split headers', () => {
    const words = sheet(title);
    const grid = readTextGrid(words);
    assert.equal(grid.header.schoolClass, schoolClass);
    const plain = parseTimetablePage(grid.body, -1, {periodColumns: grid.columns});
    assert.deepEqual(plain.rows.map((r) => [r.day, r.start, r.end]), [[0, ...expected], [1, ...expected]]);
    const tagged = taggedTimetable(words, [{left:215,right:351,top:86,bottom:129,alt:'Music',fields:['Music']}]);
    assert.deepEqual([tagged.schoolClass, tagged.rows[0].start, tagged.rows[0].end], [schoolClass, ...expected]);
  });
}

test('reads separate G1 and G3 exceptions in the same column', () => {
  for (const [title,start,end] of [['G1-2','10:40','11:30'],['G3-1','10:50','11:40'],['G2-5','11:00','11:50']]) {
    const fields = [w(title, 100, 10), w('1', 42, 30), w('2. tund', 226, 30),
      w('G1 10:40–11:30', 215, 42), w('G3 10:50–11:40', 215, 54),
      w('09:00–09:45', 20, 72), w('11:00–11:50', 220, 72)];
    const { periods } = readSchoolHeader(fields, 90);
    assert.deepEqual([periods[1].start, periods[1].end], [start, end]);
  }
});

test('a grade in a period note cannot identify a student, and a continuation uses the preceding title', () => {
  const words = sheet([]);
  const unknown = readTextGrid(words);
  assert.equal(unknown.header.schoolClass, null);
  assert.equal(unknown.header.periods[1].start, '');
  assert.equal(readTextGrid(words, 'G2-6').header.periods[1].start, '11:40');
  assert.equal(readTextGrid(sheet([w('G1-2',120,15)]), 'G2-6').header.periods[1].start, '11:55');
});

test('older regular-time readings are identified for re-import without matching another subject', () => {
  const grid = readTextGrid(sheet([w('Tunniplaan: G2-6',120,15)]));
  const rows = parseTimetablePage(grid.body, -1, {periodColumns: grid.columns}).rows;
  assert.deepEqual(previousReadings(rows, grid.header.periods).map((r) => [r.day,r.start,r.end,r.subject]),
    [[0,'11:55','13:05','Music'],[1,'11:55','13:05','Art']]);
});

test('scanned ranges with thin dashes still work when OCR misses neighbouring period numbers', () => {
  const words = sheet([w('11. klass',120,15)]).filter((f) => !['2','4'].includes(f.text));
  const dash = words.find((f) => f.text === '–' && f.y === 69);
  dash.height = 1;
  dash.y++;
  const grid = readTextGrid(words);
  const rows = parseTimetablePage(grid.body, -1, {periodColumns: grid.columns}).rows;
  assert.equal(grid.header.schoolClass,'G2');
  assert.equal(grid.columns.length,3);
  assert.deepEqual(rows.map((r) => [r.start,r.end]), [['11:40','12:50'],['11:40','12:50']]);
});
