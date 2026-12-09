import { classifyImport, parseTimetablePage, weekdayLabel } from './timetable-parser.js';
import { separateBreaks, sharedBreaks } from './timetable-breaks.js';
import { boldFont, readTaggedGrid } from './pdf-cards.js';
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

export async function readTimetable(pdf, progress) {
  if (pdf.numPages > 30) throw new Error('For automatic import, choose a timetable with 30 pages or fewer.');
  const rows = [];
  const text = [];
  const legacyRows = [];
  const breaks = [];
  let day = -1;
  let reader;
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
        const grid = await readTaggedGrid(page, pdf.fingerprints[0]);
        const old = parseTimetablePage(original, day, { centeredDays: !grid });
        legacyRows.push(...old.rows);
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
          const horizontal = words.filter((w) => !w.vertical);
          const markers = horizontal.filter((w) => weekdayLabel(w.text) !== undefined);
          const bands = markers.length ? sharedBreaks(words, markers.map((w) => weekdayLabel(w.text)), Math.min(...markers.map((w) => w.y))) : [];
          let plain = parseTimetablePage(horizontal, day);
          if (await shouldReadImage(page, horizontal, plain.rows)) {
            progress('Reading the image on page ' + number + ' of ' + pdf.numPages + '…');
            const { createScanReader } = await import('./scan-reader.js');
            reader ??= await createScanReader();
            const scanned = parseTimetablePage(await reader.read(page), day);
            if (scanned.rows.length || !plain.text) {
              legacyRows.push(...scanned.rows);
              plain = scanned;
            }
          }
          parsed = separateBreaks(plain.rows, bands, plain.lightCaptions);
          pageText = plain.text || pageText;
          day = plain.day;
        } else day = grid.rows.at(-1)?.day ?? day;
        rows.push(...parsed.rows);
        breaks.push(...parsed.breaks);
        if (rows.length > 150) throw new Error('Choose a smaller section with up to 150 lesson rows.');
        text.push(pageText);
      } finally {
        page.cleanup();
      }
    }
    return { rows, breaks, source: pdf.fingerprints[0], legacyRows: classifyImport(legacyRows, []).ready, text: text.join('\n\n') };
  } finally {
    if (reader) await reader.close();
  }
}
