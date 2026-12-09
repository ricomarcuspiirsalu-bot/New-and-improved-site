import { classifyImport, parseTimetablePage } from './timetable-parser.js';
import { separateBreaks, sharedBreaks, taggedBreaks } from './timetable-breaks.js';
import { boldFont, readTaggedGrid } from './pdf-cards.js';
import { previousReadings, readTextGrid } from './school-header.js';
import { validLesson } from './schedule.js';
import { getDocument, GlobalWorkerOptions, OPS, Util } from 'pdfjs-dist';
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

async function shouldReadImage(page, words, rows) {
  if (!words.length) return true;
  if (rows.some(validLesson)) return false;
  const { fnArray } = await page.getOperatorList();
  return fnArray.some((op) => op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject);
}

function readPlainPage(words, day, previousClass) {
  const { header, columns, body, days, top } = readTextGrid(words, previousClass);
  const plain = parseTimetablePage(body, !header.schoolClass || header.schoolClass === previousClass ? day : -1, { periodColumns: columns });
  const breaks = columns ? taggedBreaks(words, days, top, header.periods, plain.rows, header) :
    sharedBreaks(words, days, top, header);
  const lastClockY = columns && Math.max(...header.clocks.map((f) => f.y));
  const text = columns ? [...header.fields.filter((f) => f.y <= lastClockY).map((f) => f.text), plain.text].join('\n') : plain.text;
  return { ...plain, ...separateBreaks(plain.rows, breaks, plain.lightCaptions),
    text, schoolClass: header.schoolClass, previous: previousReadings(plain.rows, header.periods) };
}

export async function readTimetable(pdf, progress) {
  if (pdf.numPages > 30) throw new Error('For automatic import, choose a timetable with 30 pages or fewer.');
  const schedules = new Map();
  let day = -1;
  let reader;
  let schoolClass;
  try {
    for (let number = 1; number <= pdf.numPages; number++) {
      progress('Reading page ' + number + ' of ' + pdf.numPages + '…');
      const page = await pdf.getPage(number);
      try {
        const { items } = await page.getTextContent();
        const itemsWithText = items.filter((item) => item.str?.trim());
        const original = itemsWithText.map((item) => ({
          text: item.str.trim(), x: item.transform[4], y: -item.transform[5], width: item.width, height: item.height,
        }));
        const grid = await readTaggedGrid(page, pdf.fingerprints[0], schoolClass);
        const old = parseTimetablePage(original, day, { centeredDays: !grid });
        const legacyRows = old.rows;
        let parsed = grid;
        let pageText = old.text;
        if (!parsed) {
          await page.getOperatorList();
          const viewport = page.getViewport({ scale: 1 });
          const words = itemsWithText.map((item) => {
            const [a, b, , , x, y] = Util.transform(viewport.transform, item.transform);
            return { text: item.str.trim(), x, y, width: item.width, height: item.height,
              vertical: Math.abs(b) > Math.abs(a), bold: boldFont(page, item.fontName) };
          });
          let plain = readPlainPage(words, day, schoolClass);
          if (await shouldReadImage(page, words, plain.rows)) {
            progress('Reading the image on page ' + number + ' of ' + pdf.numPages + '…');
            const { createScanReader } = await import('./scan-reader.js');
            reader ??= await createScanReader();
            const scan = await reader.read(page);
            const scanned = readPlainPage(scan, day, plain.schoolClass);
            if (scanned.rows.length || !plain.text) {
              legacyRows.push(...parseTimetablePage(scan, day).rows);
              plain = scanned;
            }
          }
          parsed = plain;
          pageText = plain.text || pageText;
          day = plain.day;
        } else day = grid.rows.at(-1)?.day ?? day;
        schoolClass = parsed.schoolClass;
        if (!schedules.has(schoolClass)) {
          schedules.set(schoolClass, { schoolClass, rows: [], breaks: [], legacyRows: [], previous: [], pages: [] });
        }
        const schedule = schedules.get(schoolClass);
        schedule.rows.push(...parsed.rows);
        schedule.breaks.push(...parsed.breaks);
        schedule.legacyRows.push(...legacyRows);
        schedule.previous.push(...parsed.previous);
        schedule.pages.push(pageText);
        if (schedule.rows.length > 150) throw new Error('Choose a smaller section with up to 150 lesson rows.');
      } finally {
        page.cleanup();
      }
    }
    const populated = [...schedules.values()].filter((s) => s.rows.length || s.breaks.length);
    const imports = populated.length ? populated : [...schedules.values()];
    return imports.map(({ schoolClass, rows, breaks, legacyRows, previous, pages }) => ({
      schoolClass, rows, breaks, text: pages.join('\n\n'), legacyRows: [...classifyImport(legacyRows, []).ready, ...previous],
      source: imports.length > 1 ? pdf.fingerprints[0] + '/' + (schoolClass || 'unlabelled') : pdf.fingerprints[0],
      documentId: pdf.fingerprints[0],
    }));
  } finally {
    if (reader) await reader.close();
  }
}
