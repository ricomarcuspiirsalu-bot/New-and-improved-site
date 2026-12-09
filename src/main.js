import '@fontsource-variable/dm-sans';
import '@fontsource-variable/manrope';
import './styles.css';
import {
  ArrowDown, ArrowLeft, ArrowRight, Bell, BookOpen, Calendar, CalendarDays, Check, ChevronDown,
  ChevronLeft, ChevronRight, CircleCheck, CircleHelp, Clock3, FileUp, History, LayoutGrid,
  LockKeyhole, MapPin, Pencil, Plus, Settings, Utensils, X, CloudRain, Flame, Flower2, Gift, Moon, Sun, createIcons,
} from 'lucide';
import { drawPins, pinReel, pins } from './lootboxes.js';
import { breakKind, breakNames } from './timetable-breaks.js';
import { classifyImport, lessonKey } from './timetable-parser.js';
import { createPdfViewer } from './pdf-viewer.js';
import {
  COLORS, WEEKDAYS, WINDOW_MINUTES, activeLessons, checkIn, dateKey, dayEntries, formatDate, history, saveImportedBreaks,
  initialState, lessonStatus, lessonTime, lessonsOn, occurrenceKey, overlap, retireLesson,
  shiftDate, validLesson, weekday, weekStart,
} from './schedule.js';

const icons = {
  ArrowDown, ArrowLeft, ArrowRight, Bell, BookOpen, Calendar, CalendarDays, Check, ChevronDown,
  ChevronLeft, ChevronRight, CircleCheck, CircleHelp, Clock3, FileUp, History, LayoutGrid,
  LockKeyhole, MapPin, Pencil, Plus, Settings, Utensils, X, CloudRain, Flame, Flower2, Gift, Moon, Sun,
};
const storageKey = 'daymark-school-v1';
const pages = [
  ['today', 'Today', 'layout-grid'],
  ['timetable', 'Timetable', 'calendar-days'],
  ['progress', 'Progress', 'history'],
  ['lootboxes', 'Lootboxes', 'gift'],
  ['settings', 'Settings', 'settings'],
];
const statusNames = {
  'on-time': ['On time', 'circle-check'], late: ['Late', 'clock-3'], missed: ['No check-in', 'x'],
  open: ['Check-in open', 'circle-check'], upcoming: ['Upcoming', 'clock-3'], cancelled: ['Cancelled', 'x'],
};
const app = document.querySelector('#app');
const modal = document.querySelector('#modal');
const notice = document.querySelector('#notice');
let today = dateKey();
let selectedDate = today;
let editorDay = weekday(today);
let state = readState();
let noticeTimer;
let openingBox;
let pdfReview;
let pdfViewer;
let returnFocus;
let lastSignature;

function readState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved?.real && saved.demo) return saved;
  } catch {
    // The sample timetable is usable while browser storage is unavailable.
  }
  return initialState(today);
}

function updateState(change, redraw = true) {
  const operation = () => {
    const latest = readState();
    if (change(latest) === false) return false;
    try {
      localStorage.setItem(storageKey, JSON.stringify(latest));
    } catch {
      announce('Changes could not be saved. Check if this browser allows local storage.');
      return false;
    }
    state = latest;
    if (redraw) render();
    return true;
  };
  if (location.protocol !== 'file:' && navigator.locks) {
    return navigator.locks.request('daymark-school', operation);
  }
  return Promise.resolve(operation());
}

function currentPage() {
  const hash = location.hash.slice(1);
  return pages.some(([page]) => page === hash) ? hash : 'today';
}

function icon(name, size = 18) {
  return `<i data-lucide="${name}" width="${size}" height="${size}"></i>`;
}

function renderIcons() {
  createIcons({ icons, attrs: { 'aria-hidden': 'true', 'stroke-width': 1.8 } });
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function announce(text) {
  notice.textContent = text;
  notice.classList.add('visible');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.classList.remove('visible'), 5000);
}

function dateLabel(date, options = { weekday: 'long', month: 'long', day: 'numeric' }) {
  return formatDate(date, options);
}

function timeLabel(lesson) {
  return `${lesson.start} – ${lesson.end}`;
}

function statusBadge(status) {
  const [label, glyph] = statusNames[status];
  return `<span class="status status-${status}">${icon(glyph, 14)}${label}</span>`;
}

function subjectIcon(lesson) {
  return `<span class="subject-icon ${lesson.color}">${icon('book-open', 18)}</span>`;
}

function weekdayOptions(selected) {
  return `<option value="">Select a day</option>${WEEKDAYS.map((day, index) =>
    `<option value="${index}" ${index === selected ? 'selected' : ''}>${day}</option>`).join('')}`;
}

function brand() {
  return `<a href="#today" class="brand" aria-label="Daymark, Today">
    <span class="brand-mark" aria-hidden="true"><span></span><span></span><span></span></span>
    <span>Daymark<small>School planner</small></span>
  </a>`;
}

function navigation(page, mobile = false) {
  return `<nav aria-label="Main navigation" class="${mobile ? 'mobile-nav' : 'side-nav'}">
    ${pages.map(([key, label, glyph]) => `<a href="#${key}" ${page === key ? 'aria-current="page"' : ''}>
      ${icon(glyph, 19)}<span>${label}</span></a>`).join('')}
  </nav>`;
}

function header(title, subtitle, actions = '', eyebrow = '') {
  return `<header class="page-header">
    <div>${eyebrow ? `<div class="eyebrow">${eyebrow}</div>` : ''}
      <h1>${title}</h1><p>${subtitle}</p></div>
    ${actions ? `<div class="header-actions">${actions}</div>` : ''}
  </header>`;
}

function nextLesson(data, now) {
  for (let offset = 0; offset < (selectedDate === today ? 14 : 1); offset++) {
    const date = shiftDate(selectedDate, offset);
    for (const lesson of lessonsOn(data, date)) {
      if (!data.cancelled[occurrenceKey(date, lesson.id)] && lessonTime(date, lesson.end) >= now) {
        return { date, lesson };
      }
    }
  }
  return null;
}

function hero(data, now) {
  const next = nextLesson(data, now);
  if (!next) return `<section class="hero hero-empty">
    <div class="hero-content">
      <span class="hero-tag">${icon('calendar', 15)} Schedule</span>
      <h2>${lessonsOn(data, selectedDate).length ? 'You’re all caught up' : 'No lessons scheduled'}</h2>
      <p>${selectedDate === today ? 'Add your lessons to see what’s coming up.' : 'Pick another day or open your timetable.'}</p>
      <a href="#timetable" class="button hero-button">Open timetable ${icon('arrow-right', 17)}</a>
    </div>
  </section>`;

  const { date, lesson } = next;
  const status = lessonStatus(data, lesson, date, now);
  const isUpcoming = status === 'upcoming';
  const displayDay = date === today ? 'Today' : dateLabel(date, { weekday: 'long' });
  const result = status === 'on-time' || status === 'late';
  const opens = new Date(lessonTime(date, lesson.start).getTime() - WINDOW_MINUTES * 60_000);
  const openingTime = opens.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `<section class="hero">
    <div class="hero-content">
      <span class="hero-tag"><span class="live-dot"></span>${status === 'open' ? 'Check-in open' : result ? 'Checked in' : 'Next lesson'}</span>
      <h2>${escapeHtml(lesson.subject)}</h2>
      <div class="hero-meta">
        <span>${icon('clock-3', 17)} ${displayDay}, ${timeLabel(lesson)}</span>
        ${lesson.room ? `<span>${icon('map-pin', 17)} ${escapeHtml(lesson.room)}</span>` : ''}
      </div>
      <div class="hero-actions">
        ${result ? statusBadge(status) : `<button class="button hero-button" data-action="check-in" data-id="${lesson.id}" data-date="${date}" ${isUpcoming ? 'disabled' : ''}>${icon('check', 18)} Check in</button>`}
        <span class="hero-hint">${result ? 'Self-reported' : isUpcoming ? `Opens at ${openingTime}` : `Open until ${lesson.end}`}</span>
      </div>
    </div>
    <div class="hero-art" aria-hidden="true">
      <div class="orbit orbit-outer"></div><div class="orbit orbit-inner"></div>
      <span class="orbit-dot"></span>
      <div class="lesson-stamp">${icon('book-open', 48)}</div>
    </div>
  </section>`;
}

function breakRow(period) {
  return `<div class="lesson-row break-row" data-kind="${period.kind}">
    <span class="break-icon" aria-hidden="true">${icon(period.kind === 'lunch' ? 'utensils' : 'clock-3', 17)}</span>
    <div class="lesson-name"><span class="break-name">${breakNames[period.kind]}</span>
      <span>${timeLabel(period)}</span></div></div>`;
}

function timeline(data, now) {
  const lessons = lessonsOn(data, selectedDate);
  const entries = dayEntries(data, weekday(selectedDate), lessons, selectedDate);
  const title = selectedDate === today ? 'Today’s schedule' : `${dateLabel(selectedDate, { weekday: 'long' })}’s schedule`;
  return `<section class="timeline" aria-labelledby="schedule-heading">
    <div class="section-heading"><h2 id="schedule-heading">${title}</h2>
      <span>${lessons.length} ${lessons.length === 1 ? 'lesson' : 'lessons'}</span></div>
    <div class="card lesson-list">
      ${entries.length ? entries.map((lesson) => {
        if (lesson.kind) return breakRow(lesson);
        const status = lessonStatus(data, lesson, selectedDate, now);
        return `<div class="lesson-row ${status === 'cancelled' ? 'cancelled-row' : ''}">
          ${subjectIcon(lesson)}
          <div class="lesson-name"><strong>${escapeHtml(lesson.subject)}</strong>
            <span>${timeLabel(lesson)}${lesson.room ? ` <span class="separator">·</span> ${escapeHtml(lesson.room)}` : ''}</span>
          </div>
          ${status === 'open' ? `<button class="button compact" data-action="check-in" data-id="${lesson.id}" data-date="${selectedDate}">${icon('check', 16)} Check in</button>` : statusBadge(status)}
        </div>`;
      }).join('') : `<div class="empty-state">${icon('calendar', 23)}<p>No lessons on this day.</p><a href="#timetable">Open timetable ${icon('arrow-right', 15)}</a></div>`}
    </div>
  </section>`;
}

function weekCard(data) {
  const monday = weekStart(selectedDate);
  const sunday = shiftDate(monday, 6);
  const sameMonth = monday.slice(0, 7) === sunday.slice(0, 7);
  const first = dateLabel(monday, sameMonth ? { day: 'numeric' } : { month: 'short', day: 'numeric' });
  const last = dateLabel(sunday, { month: 'short', day: 'numeric' });
  const dates = Array.from({ length: 7 }, (_, index) => shiftDate(monday, index));
  const shownDates = dates.slice(0, (dates.slice(5).some((date) => lessonsOn(data, date).length) || selectedDate >= dates[5] || dates.slice(5).includes(today)) ? 7 : 5);
  return `<section class="card week-card">
    <div class="side-card-heading">
      <div><h2>Week at a glance</h2><p>${first} – ${last}</p></div>
      <div class="week-controls">
        <button class="icon-button" aria-label="Previous week" data-action="shift-week" data-step="-7">${icon('chevron-left', 17)}</button>
        <button class="icon-button" aria-label="Next week" data-action="shift-week" data-step="7">${icon('chevron-right', 17)}</button>
      </div>
    </div>
    <div class="week-days">
      ${shownDates.map((date) => {
        const lessons = lessonsOn(data, date).filter((lesson) => !data.cancelled[occurrenceKey(date, lesson.id)]);
        return `<button class="week-day ${date === selectedDate ? 'selected' : ''}" data-action="select-date" data-date="${date}"
          aria-pressed="${date === selectedDate}" aria-label="${dateLabel(date)}, ${lessons.length} lessons">
          <span class="day-token"><span>${dateLabel(date, { weekday: 'short' })}</span><strong>${Number(date.slice(8))}</strong></span>
          <span class="week-day-label">${date === today ? 'Today' : dateLabel(date, { weekday: 'long' })}<small>${lessons.length} ${lessons.length === 1 ? 'lesson' : 'lessons'}</small></span>
          <span class="day-dots" aria-hidden="true">${lessons.slice(0, 5).map((lesson) => `<i class="${lesson.color}"></i>`).join('')}</span>
        </button>`;
      }).join('')}
    </div>
    <a class="card-link" href="#timetable">View full timetable ${icon('arrow-right', 17)}</a>
  </section>`;
}

function progressCard(data) {
  const monday = weekStart(today);
  const count = Object.values(data.checkIns).filter((entry) => entry.date >= monday && entry.date <= today).length;
  return `<section class="card progress-card">
    <div class="progress-glyph">${icon('circle-check', 24)}</div>
    <div><h2>Private progress</h2><p><strong>${count}</strong> ${count === 1 ? 'check-in' : 'check-ins'} this week</p></div>
    <a href="#progress" class="icon-button" aria-label="Open progress">${icon('arrow-right', 19)}</a>
  </section>`;
}

function todayPage(data, now) {
  return `${header('Today', 'Your school day at a glance.',
    `<a class="button outline" href="#timetable">${icon('calendar-days', 17)} Timetable</a>`,
    `${icon('calendar', 15)} ${dateLabel(today)}`)}
    <div class="dashboard">
      <div class="day-column">${hero(data, now)}${timeline(data, now)}</div>
      <aside class="week-column" aria-label="Week and progress">${weekCard(data)}${progressCard(data)}</aside>
    </div>`;
}

function timetablePage(data) {
  const allLessons = activeLessons(data);
  const lessons = allLessons.filter((lesson) => lesson.day === editorDay).sort((a, b) => a.start.localeCompare(b.start));
  const entries = dayEntries(data, editorDay, lessons);
  const date = shiftDate(today, (editorDay - weekday(today) + 7) % 7);
  return `${header('Timetable', 'Plan your week. Edit lesson details or cancel a single occurrence.',
    `<button class="button outline" data-action="import">${icon('file-up', 18)} Import PDF</button>
     <button class="button primary" data-action="add">${icon('plus', 18)} Add lesson</button>`)}
    ${state.mode === 'demo' ? `<div class="info-panel">${icon('circle-help', 20)}
      <p>You’re viewing the demo timetable. Adding or importing lessons starts your own timetable.</p>
      <button class="button outline compact" data-action="use-real">Start empty</button></div>` : ''}
    <div class="card timetable">
      <div class="day-tabs" role="group" aria-label="Timetable day">
        ${WEEKDAYS.map((day, index) => `<button data-action="editor-day" data-day="${index}" aria-pressed="${index === editorDay}">
          <span class="long-day">${day}</span><span class="short-day">${day.slice(0, 3)}</span>
        </button>`).join('')}
      </div>
      <div class="editor-heading"><h2>${WEEKDAYS[editorDay]}</h2><span>Weekly schedule</span></div>
      ${entries.length ? entries.map((lesson) => {
        if (lesson.kind) return breakRow(lesson);
        const occurrence = lesson.from > date ? shiftDate(date, 7) : date;
        const key = occurrenceKey(occurrence, lesson.id);
        const cancelled = Boolean(data.cancelled[key]);
        return `<div class="lesson-row editor-row">
          ${subjectIcon(lesson)}<div class="lesson-name"><strong>${escapeHtml(lesson.subject)}</strong>
            <span>${timeLabel(lesson)}${lesson.room ? ` · ${escapeHtml(lesson.room)}` : ''}</span></div>
          ${cancelled ? statusBadge('cancelled') : ''}
          <div class="editor-actions">
            <button class="button outline compact" data-action="edit" data-id="${lesson.id}" ${state.mode === 'demo' ? 'disabled' : ''}>${icon('pencil', 15)} Edit</button>
            <button class="button outline compact" data-action="cancel-lesson" data-id="${lesson.id}" data-date="${occurrence}"
              ${(state.mode === 'demo' || data.checkIns[key]) ? 'disabled' : ''}>${cancelled ? 'Restore' : 'Cancel'} ${dateLabel(occurrence, { month: 'short', day: 'numeric' })}</button>
          </div>
        </div>`;
      }).join('') : `<div class="empty-state">${icon('calendar', 23)}<p>No recurring lessons on ${WEEKDAYS[editorDay]}.</p>
        <button class="button outline compact" data-action="add">${icon('plus', 16)} Add lesson</button></div>`}
    </div>`;
}

function progressPage(data, now) {
  const entries = history(data, today, now);
  return `${header('Progress', 'Review your private check-in history.')}
    <div class="info-panel">${icon('lock-keyhole', 19)}<p>Check-ins are self-reported and stored in this browser. Your school keeps its own attendance records.</p></div>
    <div class="section-heading"><h2>Check-in history</h2><span>${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}</span></div>
    <div class="card history">
      ${entries.length ? entries.map((entry) => `<details class="history-entry">
        <summary class="lesson-row">${subjectIcon(entry)}<span class="lesson-name">
          <strong>${escapeHtml(entry.subject)}</strong><span>${dateLabel(entry.date, { weekday: 'short', month: 'short', day: 'numeric' })} · ${timeLabel(entry)}</span>
        </span>${statusBadge(entry.status)}<span class="history-chevron">${icon('chevron-down', 17)}</span></summary>
        <div class="history-detail">${entry.timestamp
          ? `<p>Self-reported at ${new Date(entry.timestamp).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.</p>`
          : `<p>The check-in window closed at ${entry.end}.</p>`}
          ${entry.room ? `<p>Scheduled room · ${escapeHtml(entry.room)}</p>` : ''}</div>
      </details>`).join('') : `<div class="empty-state">${icon('history', 23)}<p>Your completed lessons and check-ins will appear here.</p><a href="#today">Go to Today ${icon('arrow-right', 15)}</a></div>`}
    </div>`;
}

function settingsPage() {
  const permission = !('Notification' in window) ? 'Unavailable' :
    ({ granted: 'Allowed', denied: 'Blocked in this browser', default: 'Ask to allow' })[Notification.permission];
  return `${header('Settings', 'Manage reminders and your timetable.')}
    <div class="settings-grid">
      <section class="card settings-card"><div class="settings-icon">${icon('bell', 22)}</div>
        <h2>Lesson reminders</h2><p>Get a reminder during the 15 minutes before a lesson while Daymark is open.</p>
        <label class="setting-row"><span>In-app reminders</span><input type="checkbox" name="reminders" ${state.reminders ? 'checked' : ''}></label>
        <div class="setting-row"><div>Desktop notifications<small>${permission}</small></div>
          ${permission === 'Ask to allow' ? '<button class="button outline compact" data-action="notifications">Allow</button>' : ''}</div>
      </section>
      <section class="card settings-card"><div class="settings-icon">${icon('lock-keyhole', 22)}</div>
        <h2>Timetable and privacy</h2><p>Your timetable, preferences, and check-ins are stored in this browser. Removing site data clears them.</p>
        <div class="setting-row"><div>Active timetable<small>${state.mode === 'demo' ? 'Demo timetable' : 'My timetable'}</small></div>
          <button class="button outline compact" data-action="${state.mode === 'demo' ? 'use-real' : 'use-demo'}">${state.mode === 'demo' ? 'Use my timetable' : 'Try demo'}</button>
        </div>
      </section>
    </div>`;
}

function pinArt(pin) {
  return `<span class="pin-art tier-${pin.tier.toLowerCase()}" aria-hidden="true">${icon(pin.icon, 28)}</span>`;
}

function reelLane({ cards, stop }) {
  return `<div class="reel-window" style="--winning-slot:${stop}">
    <div class="reel-track">${cards.map((pin, index) => `<div class="reel-card tier-${pin.tier.toLowerCase()}"${index === stop ? ' data-landing' : ''}>
      ${pinArt(pin)}<strong>${pin.name}</strong><small>${pin.tier}</small></div>`).join('')}</div>
    <div class="reel-marker"></div>
  </div>`;
}

function lootboxesPage() {
  const { counts = {}, last = [], opened = 0 } = openingBox?.before ?? state.lootboxes ?? {};
  const latest = pins.filter((pin) => last.includes(pin.tier));
  const lanes = openingBox?.reels ?? (latest.length ? latest : [pins[2]]).map((pin) => pinReel(pin));
  const collected = pins.filter((pin) => counts[pin.tier] > 0).length;
  return `${header('Lootboxes', 'Open a free box and collect all five enamel pins.')}
    <section class="card box-stage" aria-busy="${Boolean(openingBox)}">
      <div class="box-display" aria-hidden="true">${lanes.map(reelLane).join('')}</div>
      <div class="box-info">
        <p class="box-caption">${latest.length && !openingBox ? 'Latest opening' : 'Pin collection'}</p>
        <h2>${latest.length && !openingBox ? latest.map((pin) => pin.name).join(' + ') : 'Daymark pin box'}</h2>
        ${latest.length && !openingBox ? `<div class="result-tiers">${latest.map((pin) => `<span class="tier-${pin.tier.toLowerCase()}">${pin.tier}</span>`).join('')}</div>` : ''}
        <button class="button primary" data-action="open-box" ${openingBox ? 'disabled' : ''}>${icon('gift', 18)} ${openingBox ? 'Opening…' : 'Open lootbox'}</button>
        <p class="box-count">${opened} ${opened === 1 ? 'box' : 'boxes'} opened</p>
      </div>
    </section>
    <div class="section-heading"><h2>Your collection</h2><span>${collected} of 5 pins</span></div>
    <div class="pin-collection">${pins.map((pin) => `<article class="card pin-card tier-${pin.tier.toLowerCase()}">
      <div class="pin-swatch">${pinArt(pin)}</div>
      <div class="pin-details"><span class="pin-tier">${pin.tier}</span><h3>${pin.name}</h3>
        <div class="pin-stats"><span>1 in ${pin.odds} boxes</span><strong>${counts[pin.tier] ?? 0} owned</strong></div>
      </div></article>`).join('')}</div>
    <p class="odds-note">Each rate is the chance per box. About 0.77% of boxes contain both Crescent and Raincloud.</p>`;
}

function render(now = new Date()) {
  const page = currentPage();
  const data = state[state.mode];
  const content = {
    today: () => todayPage(data, now),
    timetable: () => timetablePage(data),
    progress: () => progressPage(data, now),
    lootboxes: lootboxesPage,
    settings: settingsPage,
  };
  const openHistory = [...app.querySelectorAll('.history-entry')].map((item) => item.open);
  document.title = `${pages.find(([key]) => key === page)[1]} · Daymark`;
  app.innerHTML = `<aside class="sidebar">
      ${brand()}${navigation(page)}
      <div class="sidebar-bottom">
        <div class="sidebar-note">${icon('lock-keyhole', 16)}<span>Check-ins stay private<br><small>On this browser</small></span></div>
      </div>
    </aside>
    <div class="shell">
      <div class="topbar"><div class="mobile-brand">${brand()}</div>
        <div class="workspace-label">${icon('book-open', 17)} School workspace</div>
        <div class="topbar-actions"><span class="mode-label"><span></span>${state.mode === 'demo' ? 'Demo timetable' : 'My timetable'}</span>
        <a class="icon-button top-settings" href="#settings" aria-label="Reminder settings">${icon('bell', 19)}</a></div>
      </div>
      <main id="content" tabindex="-1">${content[page]()}</main>
    </div>${navigation(page, true)}`;
  app.querySelectorAll('.history-entry').forEach((item, index) => { item.open = Boolean(openHistory[index]); });
  if (page === 'timetable') {
    pdfViewer ??= createPdfViewer(importRows, (id) => state.real.pdfClasses?.[id], (review) => {
      pdfReview = { ...review, rows: [...review.rows] };
      reviewImport();
    });
    app.querySelector('#content').append(pdfViewer.section);
  }
  renderIcons();
}

function showModal(title, body) {
  if (!modal.open) returnFocus = document.activeElement;
  modal.innerHTML = `<div class="modal-header"><h2 id="modal-title">${title}</h2>
    <button class="icon-button" data-action="close" aria-label="Close dialog">${icon('x', 21)}</button></div>${body}`;
  renderIcons();
  if (!modal.open) modal.showModal();
}

function formError(message) {
  const error = modal.querySelector('.form-error');
  error.textContent = message;
  error.focus();
}

function lessonFields(lesson) {
  return `<label class="field"><span>Subject</span><input name="subject" required maxlength="80" value="${escapeHtml(lesson.subject)}" placeholder="e.g. Mathematics"></label>
    <label class="field"><span>Day</span><select name="day" required>${weekdayOptions(lesson.day)}</select></label>
    <label class="field"><span>Starts</span><input name="start" type="time" required value="${escapeHtml(lesson.start)}"></label>
    <label class="field"><span>Ends</span><input name="end" type="time" required value="${escapeHtml(lesson.end)}"></label>
    <label class="field"><span>Room <small>optional</small></span><input name="room" maxlength="40" value="${escapeHtml(lesson.room)}" placeholder="e.g. B204"></label>`;
}

function openEditor(lesson = { day: editorDay }) {
  showModal(lesson.id ? 'Edit lesson' : 'Add a lesson', `<form data-form="lesson" data-id="${lesson.id || ''}">
    <p class="modal-intro">${lesson.id ? 'Changes apply to upcoming occurrences. Check-ins that you already saved stay in Progress.' : 'This lesson repeats every week on the selected day.'}</p>
    <div class="form-grid">${lessonFields(lesson)}</div>
    <p class="form-error" tabindex="-1" role="alert"></p>
    <div class="modal-actions">
      ${lesson.id ? `<button class="button danger" type="button" data-action="remove-lesson" data-id="${lesson.id}">Remove recurring lesson</button>` : ''}
      <button class="button outline" type="button" data-action="close">Cancel</button>
      <button class="button primary" type="submit">Save lesson</button>
    </div>
  </form>`);
}

function groupChoice(lesson, index) {
  if (!lesson.choices) return '';
  return `<label class="field"><span>Class option</span><select data-choice-row="${index}">
    <option value="">Choose your class</option>${lesson.choices.map((choice, i) =>
      `<option value="${i}" ${choice.subject === lesson.subject ? 'selected' : ''}>${escapeHtml(choice.subject)}</option>`).join('')}
    </select></label>`;
}

function reviewImport() {
  const { rows, text } = pdfReview;
  showModal('Review imported lessons', `<form data-form="review">
    <p class="modal-intro">${rows.length ? 'Choose your class where the timetable lists alternatives and check the details before adding these lessons.' : 'No lesson rows were recognised. Add rows from the extracted text or enter the timetable manually.'}</p>
    ${text.trim() ? `<details class="source-text"><summary>Extracted PDF text</summary><pre>${escapeHtml(text)}</pre></details>` : ''}
    <div class="import-rows">${rows.map((lesson, index) => `<fieldset>
      <legend>Lesson ${index + 1}</legend>${groupChoice(lesson, index)}<div class="form-grid">${lessonFields(lesson)}</div>
      <button class="button outline compact" type="button" data-action="remove-import-row" data-index="${index}">Remove row</button>
    </fieldset>`).join('')}</div>
    <button class="button outline compact add-import-row" type="button" data-action="add-import-row">${icon('plus', 16)} Add row</button>
    <p class="form-error" tabindex="-1" role="alert"></p>
    <div class="modal-actions"><button class="button outline" type="button" data-action="close">Cancel</button>
      <button class="button primary" type="submit" ${rows.length ? '' : 'disabled'}>Add lessons</button></div>
  </form>`);
}

function readFields(container) {
  const value = (name) => container.querySelector(`[name=${name}]`).value.trim();
  return {
    subject: value('subject'), start: value('start'), end: value('end'), room: value('room'),
    day: value('day') === '' ? -1 : Number(value('day')),
  };
}

function writeLessons(data, rows, existingCount, previous) {
  const now = new Date();
  const earlierOccurrence = lessonsOn(data, today).find((lesson) => lesson.id === previous?.id);
  const hasStartedToday = (lesson) => lesson?.day === weekday(today) && lessonTime(today, lesson.start) <= now;
  for (const [index, row] of rows.entries()) {
    const from = hasStartedToday(earlierOccurrence) || hasStartedToday(row) ? shiftDate(today, 1) : today;
    if (previous) retireLesson(data, previous, from);
    data.lessons.push({
      ...row, id: previous?.id || crypto.getRandomValues(new Uint32Array(4)).join('-'), from,
      color: previous?.color ?? COLORS[(existingCount + index) % COLORS.length],
    });
  }
}

async function importRows({ rows, breaks, legacyRows, source, documentId, schoolClass }) {
  const legacyKeys = new Set(legacyRows.map(lessonKey));
  const correctedKeys = new Set(rows.map(lessonKey));
  let batch;
  let replaced;
  let breaksChanged;
  let classChanged;
  const saved = await updateState((latest) => {
    const old = activeLessons(latest.real).filter((lesson) => {
      if (correctedKeys.has(lessonKey(lesson)) || (lesson.pdfSource && lesson.pdfSource !== source)) return false;
      const confirmed = breaks.find((b) => b.day === lesson.day && b.start === lesson.start && b.end === lesson.end);
      if (confirmed && breakKind(lesson.subject) === confirmed.kind) return true;
      // Previous plain-text imports had this marker. Manual edits drop it.
      return (lesson.uncertain === false || lesson.pdfSource === source) && (legacyKeys.has(lessonKey(lesson)) ||
        (confirmed && confirmed.kind !== 'break'));
    });
    replaced = old.length;
    for (const lesson of old) retireLesson(latest.real, lesson, today);
    const existing = activeLessons(latest.real);
    batch = classifyImport(rows, existing);
    breaksChanged = saveImportedBreaks(latest.real, source, breaks, today);
    classChanged = Boolean(schoolClass && latest.real.pdfClasses?.[documentId] !== schoolClass);
    if (classChanged) {
      latest.real.pdfClasses ??= {};
      latest.real.pdfClasses[documentId] = schoolClass;
    }
    if (!classChanged && !breaksChanged && !replaced && !batch.ready.length && !((batch.duplicates || breaks.length) && latest.mode === 'demo')) return false;
    writeLessons(latest.real, batch.ready.map((row) => ({ ...row, pdfSource: source })), existing.length);
    if (batch.ready.length || batch.duplicates || breaks.length || replaced) latest.mode = 'real';
  }, false);
  if (!saved && (batch.ready.length || replaced || breaksChanged || classChanged)) throw new Error('The timetable could not be saved in this browser.');
  if (saved) {
    editorDay = batch.ready[0]?.day ?? breaks[0]?.day ?? editorDay;
    render();
  }
  const parts = [];
  if (batch.ready.length) parts.push(batch.ready.length + (batch.ready.length === 1 ? ' lesson imported.' : ' lessons imported.'));
  if (replaced) parts.push(replaced + (replaced === 1 ? ' previous reading corrected.' : ' previous readings corrected.'));
  if (batch.duplicates) parts.push(batch.duplicates + ' already included.');
  if (breaks.length) parts.push(breaksChanged ? 'Break times saved.' : 'Break times already included.');
  if (batch.review.length) parts.push(batch.review.length + ' to review.');
  return { summary: parts.join(' ') || 'No lesson times were recognised. You can enter lessons from the PDF.', review: batch.review };
}

async function saveLessons(rows, id = '') {
  if (!rows.length) return;
  let error;
  const saved = await updateState((latest) => {
    const data = latest.real;
    const existing = activeLessons(data);
    const previous = existing.find((lesson) => lesson.id === id);
    if (id && !previous) {
      error = 'This lesson has changed. Close the form and open it again.';
      return false;
    }

    const remaining = existing.filter((lesson) => lesson.id !== id);
    for (const row of rows) {
      if (!validLesson(row)) {
        error = 'Each lesson needs a subject, a day, and an end time after its start.';
        return false;
      }
      const conflict = remaining.find((lesson) => overlap(row, lesson));
      if (conflict) {
        error = `${row.subject} overlaps ${conflict.subject} on ${WEEKDAYS[row.day]}. Change the times before saving.`;
        return false;
      }
      remaining.push(row);
    }

    writeLessons(data, rows, existing.length, previous);
    latest.mode = 'real';
  }, false);

  if (error) formError(error);
  if (!saved) return;
  if (pdfReview) pdfViewer.finishReview();
  editorDay = rows[0].day;
  modal.close();
  render();
  announce(rows.length === 1 ? 'Lesson saved.' : `${rows.length} lessons added to your timetable.`);
}

app.addEventListener('change', async (event) => {
  if (event.target.name !== 'reminders') return;
  const enabled = event.target.checked;
  const saved = await updateState((latest) => { latest.reminders = enabled; });
  if (saved && enabled) void remind(new Date());
  if (!saved) event.target.checked = !enabled;
});

modal.addEventListener('close', () => {
  pdfReview = null;
  if (returnFocus?.isConnected) returnFocus.focus();
});

modal.addEventListener('change', (event) => {
  const select = event.target.closest('select[data-choice-row]');
  if (!select) return;
  const choice = pdfReview.rows[Number(select.dataset.choiceRow)].choices[select.value];
  const fieldset = select.closest('fieldset');
  fieldset.querySelector('[name=subject]').value = choice?.subject || '';
  fieldset.querySelector('[name=room]').value = choice?.room || '';
});

modal.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const submit = event.submitter || form.querySelector('[type=submit]');
  submit.disabled = true;
  try {
    if (form.dataset.form === 'lesson') await saveLessons([readFields(form)], form.dataset.id);
    if (form.dataset.form === 'review') await saveLessons([...form.querySelectorAll('fieldset')].map(readFields));
  } catch (error) {
    if (modal.open && form.isConnected) formError(error.message || 'This file could not be read.');
  } finally {
    if (form.isConnected && modal.open) {
      submit.disabled = false;
    }
  }
});

document.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const { action, date, day, id, index, step } = button.dataset;
  switch (action) {
    case 'open-box': {
      if (openingBox) break;
      button.disabled = true;
      const drops = drawPins();
      openingBox = { reels: drops.map((pin) => pinReel(pin, true)), before: state.lootboxes ?? {} };
      try {
        const saved = await updateState((latest) => {
          const collection = latest.lootboxes ??= { opened: 0, counts: {}, last: [] };
          collection.opened++;
          collection.last = drops.map((pin) => pin.tier);
          for (const pin of drops) collection.counts[pin.tier] = (collection.counts[pin.tier] ?? 0) + 1;
        }, false);
        if (!saved) break;
        if (currentPage() === 'lootboxes' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          render();
          await Promise.allSettled(app.querySelector('.box-display').getAnimations({ subtree: true }).map((animation) => animation.finished));
        }
        if (currentPage() === 'lootboxes') {
          announce('You opened ' + drops.map((pin) => pin.tier + ' ' + pin.name).join(' and ') + '.');
        }
      } finally {
        openingBox = null;
        if (currentPage() === 'lootboxes') {
          render();
          app.querySelector('[data-action="open-box"]')?.focus({ preventScroll: true });
        }
      }
      break;
    }
    case 'shift-week':
    case 'select-date':
      selectedDate = date ?? shiftDate(selectedDate, Number(step));
      render();
      if (action === 'shift-week') app.querySelector(`[data-step="${step}"]`)?.focus();
      else app.querySelector(`.week-day[data-date="${selectedDate}"]`)?.focus();
      break;
    case 'editor-day':
      editorDay = Number(day);
      render();
      app.querySelector(`[data-day="${day}"]`)?.focus();
      break;
    case 'add':
      openEditor();
      break;
    case 'edit':
      openEditor(activeLessons(state.real).find((lesson) => lesson.id === id));
      break;
    case 'import':
      pdfViewer.choose();
      break;
    case 'close':
      modal.close();
      break;
    case 'remove-import-row':
    case 'add-import-row': {
      pdfReview.rows = [...modal.querySelectorAll('fieldset')].map((fieldset, i) => ({ ...pdfReview.rows[i], ...readFields(fieldset) }));
      if (action === 'add-import-row') pdfReview.rows.push({ day: editorDay });
      else pdfReview.rows.splice(Number(index), 1);
      reviewImport();
      if (action === 'add-import-row') modal.querySelector('fieldset:last-child input')?.focus();
      break;
    }
    case 'use-real':
    case 'use-demo':
      await updateState((latest) => { latest.mode = action === 'use-real' ? 'real' : 'demo'; });
      break;
    case 'check-in': {
      const now = new Date();
      const mode = state.mode;
      button.disabled = true;
      const saved = await updateState((latest) => {
        return latest.mode === mode && checkIn(latest[mode], date, id, now);
      });
      if (saved) announce('Check-in saved as self-reported.');
      else render();
      break;
    }
    case 'cancel-lesson': {
      const saved = await updateState((latest) => {
        const key = occurrenceKey(date, id);
        if (!lessonsOn(latest.real, date).some((lesson) => lesson.id === id) || latest.real.checkIns[key]) return false;
        if (latest.real.cancelled[key]) delete latest.real.cancelled[key];
        else latest.real.cancelled[key] = true;
      });
      if (saved) announce(state.real.cancelled[occurrenceKey(date, id)] ? 'Lesson cancelled for this date.' : 'Lesson restored.');
      break;
    }
    case 'remove-lesson': {
      showModal('Remove recurring lesson?', `<p class="modal-intro">Future occurrences will be removed. Earlier check-ins will remain in Progress.</p>
        <div class="modal-actions"><button class="button outline" data-action="edit" data-id="${id}">Go back</button>
        <button class="button danger-filled" data-action="confirm-remove" data-id="${id}">Remove lesson</button></div>`);
      break;
    }
    case 'confirm-remove': {
      const saved = await updateState((latest) => {
        const lesson = activeLessons(latest.real).find((item) => item.id === id);
        if (!lesson) return false;
        const hasStarted = lesson.day === weekday(today) && lessonTime(today, lesson.start) <= new Date();
        retireLesson(latest.real, lesson, hasStarted ? shiftDate(today, 1) : today);
      });
      if (saved) { modal.close(); announce('Recurring lesson removed.'); }
      break;
    }
    case 'notifications':
      try {
        const permission = await Notification.requestPermission();
        render();
        announce(permission === 'granted' ? 'Desktop notifications allowed.' : 'Desktop notifications were not granted.');
      } catch {
        announce('Desktop notifications are unavailable in this browser.');
      }
      break;
  }
});

async function remind(now) {
  if (!state.reminders || state.mode === 'demo') return;
  const pending = lessonsOn(state.real, today).find((lesson) => {
    const key = occurrenceKey(today, lesson.id);
    return !state.reminded[key] && now <= lessonTime(today, lesson.start) &&
      lessonStatus(state.real, lesson, today, now) === 'open';
  });
  if (!pending) return;

  const key = occurrenceKey(today, pending.id);
  const saved = await updateState((latest) => {
    if (latest.reminded[key] || !latest.reminders || latest.mode !== 'real' ||
        lessonStatus(latest.real, pending, today, now) !== 'open') return false;
    for (const oldKey of Object.keys(latest.reminded)) {
      if (!oldKey.startsWith(today)) delete latest.reminded[oldKey];
    }
    latest.reminded[key] = true;
  }, false);
  if (!saved) return;
  const body = `${pending.subject} starts at ${pending.start}${pending.room ? ` · ${pending.room}` : ''}.`;
  announce(body);
  if ('Notification' in window && Notification.permission === 'granted') {
    try { new Notification('Daymark lesson reminder', { body, tag: key }); } catch { /* In-app reminder is already shown. */ }
  }
}

function tick() {
  const now = new Date();
  const date = dateKey(now);
  if (date !== today) {
    if (selectedDate === today) selectedDate = date;
    today = date;
  }
  const data = state[state.mode];
  const next = nextLesson(data, now);
  const signature = `${today}|${selectedDate}|${next?.date}|${next?.lesson.id}|${[today, selectedDate].flatMap((key) =>
    lessonsOn(data, key).map((lesson) => lessonStatus(data, lesson, key, now))).join(',')}`;
  if (signature !== lastSignature && !modal.open) {
    lastSignature = signature;
    if (!openingBox || currentPage() !== 'lootboxes') render(now);
  }
  void remind(now);
}

window.addEventListener('hashchange', () => {
  if (currentPage() === 'today') selectedDate = today;
  render();
  document.querySelector('#content').focus({ preventScroll: true });
  window.scrollTo(0, 0);
});
window.addEventListener('storage', (event) => {
  if (event.key === storageKey || event.key === null) {
    state = readState();
    if (!modal.open && !(openingBox && currentPage() === 'lootboxes')) render();
  }
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) tick();
});
tick();
setInterval(tick, 1000);
