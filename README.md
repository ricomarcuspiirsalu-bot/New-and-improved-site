# Daymark · School planner

Daymark shows the next lesson, a weekly timetable, and private self-reported check-ins. Made by Robin MK, Rico MP, Henri and Markus AL.

## Open without installing anything

Download and extract the repository ZIP, then double-click `preview.html` to open Daymark in your browser. The preview includes everything it needs, so you can also copy just that HTML file to another folder and open it offline. In the extracted repository, opening `index.html` directly takes you to the preview.

The browser stores preview data separately from the web version. Keep opening the preview from the same folder to access your saved timetable and check-ins.

## Develop locally

Requires Node.js 20.19+ or 22.12+ on a supported release line.

```sh
npm ci
npm run dev
npm run build
npm run preview
```

Open the URL Vite prints. The production files are in `dist/`.

Run `npm run build:standalone` to regenerate the checked-in `preview.html` after changing the app.

## First release

- **Today** shows the next lesson, the selected day's schedule, and a week picker. A check-in opens 15 minutes before class and closes at the scheduled end. A check-in at or before the start is **On time**. One after the start is **Late**.
- **Timetable** lets students enter and edit recurring lessons, cancel or restore individual upcoming occurrences, and review overlaps before saving. To import, use a text PDF with a weekday and time range, for example `Monday 09:00–09:45 Maths | B204`. The review screen lets you correct or add rows and inspect the extracted text. Scanned PDFs require manual entry.
- **Progress** shows when a check-in was recorded and marks lessons whose window closed without a check-in. Cancelled lessons are excluded. The school maintains its own attendance records.
- **PDF viewer** on the Timetable screen displays the pages of a local PDF, including scanned timetables and embedded pictures. Use **Add PDF** to keep a reference in this browser, then use **Previous** and **Next** to browse the pages.
- **Lootboxes** award free collectible enamel pins. Per-box odds are Gold 1 in 400, Red 1 in 160, Pink 1 in 31, Purple 1 in 6, and Blue 1 in 1.25. Exactly 571 of 74,400 equally likely outcomes award both Purple and Blue. Your collection is saved in this browser.
- **Settings** lets students enable in-app reminders and optionally allow desktop notifications. Daymark must remain open for reminders. Lessons use the browser's local time zone.
- The demo timetable and personal timetable are separate. Schedules and check-ins are stored in the browser without syncing across devices. School verification, attendance points, and rankings are planned for later phases.
