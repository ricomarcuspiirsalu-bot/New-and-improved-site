export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const COLORS = ['violet', 'mint', 'amber', 'blue', 'rose'];
export const WINDOW_MINUTES = 15;

export function dateKey(date = new Date()) {
  const local = [date.getFullYear(), date.getMonth() + 1, date.getDate()];
  return local.map((part) => String(part).padStart(2, '0')).join('-');
}

export function asDate(key) {
  return new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10)), 12);
}

export function shiftDate(key, amount) {
  const date = asDate(key);
  date.setDate(date.getDate() + amount);
  return dateKey(date);
}

export function weekday(key) {
  return (asDate(key).getDay() + 6) % 7;
}

export function weekStart(key) {
  return shiftDate(key, -weekday(key));
}

export function formatDate(key, options) {
  return new Intl.DateTimeFormat('en-GB', options).format(asDate(key));
}

export function lessonTime(date, time) {
  const local = asDate(date);
  const [hours, minutes] = time.split(':').map(Number);
  local.setHours(hours, minutes, 0, 0);
  return local;
}

export function occurrenceKey(date, id) {
  return `${date}/${id}`;
}

export function lessonsOn(data, date) {
  return data.lessons
    .filter((lesson) => lesson.day === weekday(date) && lesson.from <= date && (!lesson.until || lesson.until > date))
    .sort((a, b) => a.start.localeCompare(b.start));
}

export function lessonStatus(data, lesson, date, now = new Date()) {
  const key = occurrenceKey(date, lesson.id);
  if (data.cancelled[key]) return 'cancelled';
  if (data.checkIns[key]) return data.checkIns[key].status;

  const start = lessonTime(date, lesson.start);
  const end = lessonTime(date, lesson.end);
  if (now > end) return 'missed';
  if (now.getTime() >= start.getTime() - WINDOW_MINUTES * 60_000) return 'open';
  return 'upcoming';
}

export function checkIn(data, date, id, now = new Date()) {
  const lesson = lessonsOn(data, date).find((item) => item.id === id);
  if (!lesson || lessonStatus(data, lesson, date, now) !== 'open') return false;

  const { subject, start, end, room, color } = lesson;
  data.checkIns[occurrenceKey(date, id)] = {
    date, id, subject, start, end, room, color,
    timestamp: now.toISOString(),
    status: now <= lessonTime(date, start) ? 'on-time' : 'late',
  };
  return true;
}

export function makeDataset(today) {
  return { since: today, lessons: [], checkIns: {}, cancelled: {} };
}

export function initialState(today) {
  const demo = makeDataset(weekStart(today));
  const subjects = [
    ['Mathematics', 'B204', 'violet', '09:00', '09:50'],
    ['English Literature', 'A108', 'mint', '10:15', '11:05'],
    ['Biology', 'Lab 2', 'amber', '11:30', '12:20'],
    ['Visual Arts', 'C302', 'rose', '13:15', '14:05'],
    ['History', 'A206', 'blue', '13:15', '14:05'],
  ];
  for (let day = 0; day < 5; day++) {
    for (const index of [0, 1, 2, 3 + day % 2]) {
      const [subject, room, color, start, end] = subjects[index];
      demo.lessons.push({ id: `demo-${day}-${index}`, day, subject, room, color, start, end, from: shiftDate(demo.since, -7) });
    }
  }
  for (let offset = -7; offset < 0; offset++) {
    const date = shiftDate(today, offset);
    for (const lesson of lessonsOn(demo, date).slice(0, 2)) {
      checkIn(demo, date, lesson.id, lessonTime(date, lesson.start));
    }
  }
  return { mode: 'demo', demo, real: makeDataset(today), reminders: false, reminded: {} };
}

export function history(data, today, now = new Date()) {
  const entries = { ...data.checkIns };
  for (let date = data.since; date <= today; date = shiftDate(date, 1)) {
    for (const lesson of lessonsOn(data, date)) {
      if (lessonStatus(data, lesson, date, now) !== 'missed') continue;
      const { id, subject, start, end, color, room } = lesson;
      entries[occurrenceKey(date, id)] = { id, date, subject, start, end, color, room, status: 'missed' };
    }
  }
  return Object.values(entries).sort((a, b) => b.date.localeCompare(a.date) || b.start.localeCompare(a.start));
}

export function overlap(a, b) {
  return a.day === b.day && a.start < b.end && b.start < a.end;
}

export function validLesson(lesson) {
  const validTime = (time) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
  return Boolean(lesson.subject.trim() && Number.isInteger(lesson.day) && WEEKDAYS[lesson.day] &&
    validTime(lesson.start) && validTime(lesson.end) && lesson.start < lesson.end);
}

export function activeLessons(data) {
  return data.lessons.filter((lesson) => !lesson.until);
}

export function retireLesson(data, lesson, today) {
  if (lesson.from < today) lesson.until = today;
  else data.lessons = data.lessons.filter((item) => item !== lesson);
}

// Breaks are recurring timetable entries. Attendance, reminders and progress
// continue to use the lesson collection exclusively.
export function saveImportedBreaks(data, source, breaks, date) {
  const unique = new Map(breaks.map((b) => [[b.day, b.start, b.end, b.kind].join('/'), b]));
  const periods = [...unique.values()].sort((a, b) => a.day - b.day || a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const previous = data.breaksByPdf?.[source];
  if (JSON.stringify(previous?.periods || []) === JSON.stringify(periods)) return false;
  data.breaksByPdf ??= {};
  if (periods.length) data.breaksByPdf[source] = { from: previous?.from || date, periods };
  else delete data.breaksByPdf[source];
  return true;
}

export function dayEntries(data, day, lessons, date) {
  const breaks = new Map();
  for (const { from, periods } of Object.values(data.breaksByPdf || {})) {
    if (date && date < from) continue;
    for (const period of periods) {
      if (period.day !== day) continue;
      const key = period.start + '/' + period.end;
      if (!breaks.has(key) || period.kind !== 'break') breaks.set(key, period);
    }
  }
  return [...lessons, ...breaks.values()].sort((a, b) => a.start.localeCompare(b.start));
}
