# Daymark · School planner

Daymark shows the next lesson, a weekly timetable, and private self-reported check-ins. Made by Robin MK, Rico MP, Henri and Markus AL.

## Run locally

Requires Node.js 20.19+ or 22.12+ on a supported release line.

```sh
npm ci
npm run dev
npm run build
npm run preview
```

Open the URL Vite prints. The production files are in `dist/`.

## First release

- **Today** shows the next lesson, the selected day's schedule, and a week picker. A check-in opens 15 minutes before class and closes at the scheduled end. A check-in at or before the start is **On time**. One after the start is **Late**.
- **Timetable** lets students enter and edit recurring lessons, cancel or restore individual upcoming occurrences, and review overlaps before saving. To import, use a text PDF with a weekday and time range, for example `Monday 09:00–09:45 Maths | B204`. The review screen lets you correct or add rows and inspect the extracted text. Scanned PDFs require manual entry.
- **Progress** shows when a check-in was recorded and marks lessons whose window closed without a check-in. Cancelled lessons are excluded. The school maintains its own attendance records.
- **Settings** lets students enable in-app reminders and optionally allow desktop notifications. Daymark must remain open for reminders. Lessons use the browser's local time zone.
- The demo timetable and personal timetable are separate. Schedules and check-ins are stored in the browser without syncing across devices. The first release covers the timetable and private progress phases of the design. School verification, points, rankings, and rewards are planned for later phases.
