import { overlap, validLesson } from './schedule.js';

const dayNames = [
  ['monday', 'mon', 'esmaspäev', 'esm', 'e'], ['tuesday', 'tues', 'tue', 'teisipäev', 'tei', 't'],
  ['wednesday', 'wed', 'kolmapäev', 'kol', 'k'], ['thursday', 'thurs', 'thu', 'neljapäev', 'nel', 'n'],
  ['friday', 'fri', 'reede', 'ree', 'r', 'f'], ['saturday', 'sat', 'laupäev', 'lau', 'l'],
  ['sunday', 'sun', 'pühapäev', 'püh', 'p'],
];
const dayIndex = new Map(dayNames.flatMap((names, day) => names.map((name) => [name, day])));
const dayToken = new RegExp('(?<![\\p{L}\\d])(' + [...dayIndex.keys()].join('|') + ')(?![\\p{L}\\d])', 'giu');
const clock = '(\\d{1,2})[:.](\\d{2})(?:\\s*([ap]\\.?m\\.?)(?![a-z]))?';
const rangePattern = '(?<!\\d)' + clock + '(?:\\s*(?:[-‐‑‒–—−]|to|kuni|\\||\\s+)\\s*' + clock + ')?(?!\\d)';

function time(hour, minute, suffix) {
  if (!hour) return '';
  let h = Number(hour);
  if (suffix && h >= 1 && h <= 12) h = h % 12 + (suffix[0].toLowerCase() === 'p' ? 12 : 0);
  return String(h).padStart(2, '0') + ':' + minute;
}

export function times(text) {
  return [...text.matchAll(new RegExp(rangePattern, 'gi'))].map((match) => {
    const [, h1, m1, firstSuffix, h2, m2, lastSuffix] = match;
    let start = time(h1, m1, firstSuffix || lastSuffix);
    let end = time(h2, m2, lastSuffix || firstSuffix);
    // In a range such as 11:30–1:00 PM the first clock falls before noon.
    if (end && start > end) {
      if (!firstSuffix && lastSuffix) start = time(h1, m1, lastSuffix[0].toLowerCase() === 'p' ? 'am' : 'pm');
      if (!lastSuffix && firstSuffix) end = time(h2, m2, firstSuffix[0].toLowerCase() === 'p' ? 'am' : 'pm');
    }
    return { start, end, index: match.index, length: match[0].length };
  });
}

export function weekdayLabel(text) {
  return dayIndex.get(text.trim().toLowerCase());
}

function dayLabels(text) {
  return [...text.matchAll(dayToken)].map((match) => ({
    day: dayIndex.get(match[0].toLowerCase()), index: match.index, length: match[0].length,
  }));
}

function linesOf(items) {
  const lines = [];
  for (const item of items.sort((a, b) => a.y - b.y || a.x - b.x)) {
    const last = lines.at(-1);
    if (last && Math.abs(last.y - item.y) <= Math.max(2, item.height * 0.45)) last.items.push(item);
    else lines.push({ y: item.y, items: [item] });
  }
  return lines.map(({ items }) => items.sort((a, b) => a.x - b.x));
}

function lineText(items) {
  return items.reduce((text, item, i) => {
    const prev = items[i - 1];
    const gap = prev && item.x - prev.x - prev.width > item.height * 1.15;
    return text + (i ? (gap ? '  ' : ' ') : '') + item.text;
  }, '');
}

function positionedLabels(items, matcher) {
  // A PDF or OCR engine may split one header (09:00 – 09:45) across several words.
  const text = items.map((item) => item.text).join(' ');
  const positions = [];
  for (const item of items) {
    for (let i = 0; i < item.text.length; i++) {
      positions.push(item.x + item.width * (i + 0.5) / item.text.length);
    }
    positions.push(item.x + item.width);
  }
  return matcher(text).map((label) => ({
    ...label, x: (positions[label.index] + positions[label.index + label.length - 1]) / 2,
  }));
}

function boldSubject(items, details) {
  return items.filter(({ text, bold }) => bold && details.includes(text) && /\p{L}/u.test(text) &&
    weekdayLabel(text) === undefined && !times(text).length &&
    !/^(?:room|ruum|klassiruum|moodul)\s*[:#]?\s*\d/i.test(text) && !/[|;]/.test(text))
    .map((item) => item.text).join(' ');
}

function makeLesson(day, period, details, items) {
  const clean = details.replace(/^[\s|,;:\-–]+|[\s|,;:\-–]+$/g, '');
  const roomLabel = clean.match(/\b(?:room|ruum|klassiruum)\s*[:#]?\s*(.+)$/i);
  const fields = clean.split(/\s*[|;]\s*|\s{2,}/);
  const subject = boldSubject(items, clean) || (roomLabel ? clean.slice(0, roomLabel.index).replace(/[\s|,;:\-]+$/g, '') : fields[0]);
  return { day, start: period.start, end: period.end, subject, room: roomLabel?.[1] ?? fields.slice(1).join(' '),
    uncertain: items.some((item) => item.confidence < 65) };
}

function withoutLabel(text, label) {
  return (text.slice(0, label.index) + ' ' + text.slice(label.index + label.length)).trim();
}

// Grid cells use PDF/OCR coordinates, so a blank cell never shifts later subjects to the left.
function gridCells(items, columns, gutterX) {
  const cells = columns.map(() => []);
  const firstBoundary = gutterX ?? columns[0].x - (columns[1].x - columns[0].x) / 2;
  for (const item of items) {
    const center = item.x + item.width / 2;
    if (center < firstBoundary) continue;
    const boundary = columns.findIndex((column, i) => i > 0 && center < (columns[i - 1].x + column.x) / 2);
    cells[boundary < 0 ? columns.length - 1 : boundary - 1].push(item);
  }
  return cells;
}

// Some grids centre the weekday in a tall row of wrapped subjects. Move its
// marker to the first line in that row before assembling the cell text.
function alignCenteredWeekdays(lines, periodColumns, gutterX) {
  const headers = periodColumns ? [{ at: -1, labels: periodColumns }] : lines.map((line, at) => ({ at, labels: positionedLabels(line, times).filter((label) => label.end) }))
    .filter(({ labels }) => labels.length >= 2);
  for (const [i, header] of headers.entries()) {
    const { labels, at } = header;
    const gutter = gutterX ?? labels[0].x - (labels[1].x - labels[0].x) / 2;
    const body = lines.slice(at + 1, headers[i + 1]?.at);
    const anchors = body.flatMap((line) => {
      const item = line.find((word) => word.x + word.width / 2 < gutter && weekdayLabel(word.text) !== undefined);
      return item ? [{ item, line, y: item.y - item.height / 2 }] : [];
    });
    if (anchors.length < 2 || new Set(anchors.map(({ item }) => weekdayLabel(item.text))).size !== anchors.length) continue;
    const center = (line) => {
      const word = line.find((item) => item.x + item.width / 2 >= gutter);
      return word && word.y - word.height / 2;
    };
    const first = anchors[0];
    const above = first.y - (anchors[1].y - first.y) / 2;
    if (!body.slice(0, body.indexOf(first.line)).some((line) => center(line) >= above)) continue;
    for (const [j, anchor] of anchors.entries()) {
      const boundary = j ? (anchors[j - 1].y + anchor.y) / 2 : above;
      const target = body.find((line) => center(line) >= boundary && center(line) <= anchor.y);
      if (target && target !== anchor.line) {
        anchor.line.splice(anchor.line.indexOf(anchor.item), 1);
        target.unshift(anchor.item);
      }
    }
  }
  return lines.filter((line) => line.length);
}

export function parseTimetablePage(items, previousDay = -1, { centeredDays = true, periodColumns } = {}) {
  const original = linesOf(items);
  const text = original.map(lineText).join('\n');
  const gutterX = periodColumns && Math.max(periodColumns[0].x - (periodColumns[1].x - periodColumns[0].x) / 2,
    ...items.filter((w) => w.x + w.width < periodColumns[0].x && weekdayLabel(w.text) !== undefined).map((w) => w.x + w.width + 1));
  const lines = centeredDays ? alignCenteredWeekdays(original, periodColumns, gutterX) : original;
  const rows = [];
  let day = previousDay;
  let columns = periodColumns && { by: 'period', labels: periodColumns };
  let gridPeriod;
  let previousCells = [];
  const boldRows = new Set();
  const rowGrids = new Map();
  let dayUncertain = false;

  for (const line of lines) {
    const text = lineText(line);
    const periods = times(text);
    const days = dayLabels(text);
    const dayHeaders = positionedLabels(line, dayLabels);
    const timeHeaders = positionedLabels(line, times).filter((period) => period.end);
    if (!periodColumns && dayHeaders.length >= 2 && !periods.length) {
      columns = { by: 'day', labels: dayHeaders, uncertain: line.some((item) => item.confidence < 65) };
      previousCells = [];
      gridPeriod = undefined;
      continue;
    }
    if (!periodColumns && timeHeaders.length >= 2 && !days.length) {
      columns = { by: 'period', labels: timeHeaders, uncertain: line.some((item) => item.confidence < 65) };
      previousCells = [];
      day = -1;
      continue;
    }
    if (columns) {
      const byDay = columns.by === 'day';
      const cells = gridCells(line, columns.labels, gutterX);
      const gutter = line.filter((item) => !cells.some((cell) => cell.includes(item)));
      const gutterText = lineText(gutter);
      const rowDay = dayLabels(gutterText)[0];
      if (rowDay) {
        day = rowDay.day;
        dayUncertain = gutter.some((item) => item.confidence < 65);
      }
      const rowTime = times(gutterText)[0];
      if (byDay && rowTime) gridPeriod = rowTime;
      if (byDay ? rowTime : rowDay) previousCells = [];
      for (const [i, cell] of cells.entries()) {
        const label = columns.labels[i];
        if (label.skip) continue;
        const value = lineText(cell).trim();
        if (!value || /^[-–—]+$/.test(value)) continue;
        const localPeriod = times(value)[0];
        const prior = previousCells[i];
        if (prior && !localPeriod) {
          const continuation = makeLesson(prior.day, prior, value, cell);
          const caption = boldSubject(cell, value);
          if (caption && !boldRows.has(prior)) prior.subject = caption;
          else if (caption || !boldRows.has(prior)) prior.subject = [prior.subject, continuation.subject].filter(Boolean).join(' ');
          if (caption) boldRows.add(prior);
          prior.room = [prior.room, continuation.room].filter(Boolean).join(' ');
          prior.uncertain ||= continuation.uncertain;
          continue;
        }
        const period = byDay ? localPeriod ?? gridPeriod : label;
        if (!period) continue;
        const row = makeLesson(byDay ? label.day : day, period,
          localPeriod ? withoutLabel(value, localPeriod) : value, [...cell, ...gutter]);
        row.uncertain ||= Boolean(label.uncertain || columns.uncertain || (!byDay && dayUncertain));
        if (boldSubject(cell, value)) boldRows.add(row);
        rowGrids.set(row, columns);
        previousCells[i] = row;
        rows.push(row);
      }
      continue;
    }

    // Only weekday labels at a row's edge identify the lesson day.
    const weekday = days.find((d) => text.slice(0, d.index).trim() === '' ||
      text.slice(d.index + d.length).trim() === '' || d.length > 1);
    if (weekday) {
      day = weekday.day;
      dayUncertain = line.some((item) => item.confidence < 65);
    }
    const details = weekday ? withoutLabel(text, weekday) : text;
    const period = times(details)[0];
    if (period) {
      const row = makeLesson(day, period, withoutLabel(details, period), line);
      row.uncertain ||= dayUncertain;
      rows.push(row);
    }
  }
  const styledGrids = new Set([...boldRows].map((row) => rowGrids.get(row)));
  const lightCaptions = new Set(rows.filter((row) => styledGrids.has(rowGrids.get(row)) && !boldRows.has(row)));
  return { rows, day, text, lightCaptions };
}

export function lessonKey(row) {
  return JSON.stringify([row.day, row.start, row.end, row.subject.trim().toLowerCase(), row.room.trim().toLowerCase()]);
}

export function classifyImport(rows, existing) {
  const unique = [];
  let duplicates = 0;
  const known = new Set(existing.map(lessonKey));
  for (const row of rows) {
    if (known.has(lessonKey(row)) || row.choices?.some((choice) => known.has(lessonKey({ ...row, ...choice })))) duplicates++;
    else { unique.push(row); known.add(lessonKey(row)); }
  }
  const ready = [];
  const review = [];
  for (const row of unique) {
    const conflict = existing.some((lesson) => overlap(row, lesson)) ||
      unique.some((other) => other !== row && overlap(row, other));
    if (row.uncertain || !validLesson(row) || conflict || row.subject.length > 80 || row.room.length > 40) review.push(row);
    else ready.push(row);
  }
  return { ready, review, duplicates };
}
