import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

// Use bundled PDF.js resources for scanned images and fonts, including in the offline HTML.
const assets = import.meta.glob('/node_modules/pdfjs-dist/{cmaps/*.bcmap,standard_fonts/*.{pfb,ttf},wasm/{openjpeg,jbig2,qcms_bg}.wasm}', {
  eager: true, import: 'default', query: '?url',
});
const assetUrls = new Map(Object.entries(assets).map(([path, url]) => [path.split('/').pop(), url]));

class PdfResources {
  async fetch({ filename }) {
    const url = assetUrls.get(filename);
    if (!url) throw new Error('Missing PDF resource: ' + filename);
    const response = await fetch(url);
    if (!response.ok) throw new Error('Could not load PDF resource: ' + filename);
    return new Uint8Array(await response.arrayBuffer());
  }
}

export async function openPdf(file) {
  return getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, BinaryDataFactory: PdfResources });
}

const DAYS = /\b(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i;
const DAY_INDEX = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const TIME_RANGE = /(\d{1,2})[:.](\d{2})\s*(?:[-–—]|to)\s*(\d{1,2})[:.](\d{2})/i;

export function extractLessons(text) {
  let day = -1;
  const rows = [];
  for (const line of text.split('\n')) {
    const range = line.match(TIME_RANGE);
    const dayLabel = line.match(DAYS);
    if (dayLabel && (!range || dayLabel.index < range.index)) {
      day = DAY_INDEX.indexOf(dayLabel[0].toLowerCase().slice(0, 3));
    }
    if (!range) continue;

    const details = [line.slice(0, range.index).replace(DAYS, ''), line.slice(range.index + range[0].length)]
      .join(' ').replace(/^[\s|,;:\-]+|[\s|,;:\-]+$/g, '');
    const roomLabel = details.match(/\broom\s*[:#]?\s*(.+)$/i);
    const columns = details.split(/\s*[|;]\s*|\s{2,}/);
    const subject = roomLabel ? details.slice(0, roomLabel.index).replace(/[\s|,;:\-]+$/g, '') : columns[0];
    const room = roomLabel ? roomLabel[1].trim() : (columns[1] || '');
    const [, fromHour, fromMinute, toHour, toMinute] = range;
    rows.push({
      day,
      start: `${fromHour.padStart(2, '0')}:${fromMinute}`,
      end: `${toHour.padStart(2, '0')}:${toMinute}`,
      subject: subject.trim().slice(0, 80),
      room: room.slice(0, 40),
    });
  }
  return rows;
}

export async function readTimetable(file) {
  if (file.size > 10 * 1024 * 1024) throw new Error('Choose a PDF smaller than 10 MB.');
  const loading = await openPdf(file);
  try {
    const pdf = await loading.promise;
    if (pdf.numPages > 30) throw new Error('Choose a timetable PDF with 30 pages or fewer.');
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      const lines = [];
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const [, , , , x, y] = item.transform;
        let line = lines.find((candidate) => Math.abs(candidate.y - y) < 3);
        if (!line) {
          line = { y, items: [] };
          lines.push(line);
        }
        line.items.push({ x, end: x + item.width, text: item.str });
      }
      pages.push(lines.sort((a, b) => b.y - a.y).map(({ items }) =>
        items.sort((a, b) => a.x - b.x).reduce((result, part, index) => {
          const gap = index > 0 && part.x - items[index - 1].end > 14;
          return result + (index ? (gap ? '  ' : ' ') : '') + part.text.trim();
        }, '')
      ).join('\n'));
    }
    const text = pages.join('\n\n');
    const rows = extractLessons(text);
    if (rows.length > 150) throw new Error('This PDF contains more than 150 lesson rows. Import a smaller section.');
    return { text, rows };
  } finally {
    await loading.destroy();
  }
}
