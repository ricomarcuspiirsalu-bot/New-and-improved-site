import { classifyImport, parseTimetablePage } from './timetable-parser.js';
import { readTaggedGrid } from './pdf-cards.js';
import { validLesson } from './schedule.js';
import { getDocument, GlobalWorkerOptions, OPS } from 'pdfjs-dist';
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
  let day = -1;
  let reader;
  try {
    for (let number = 1; number <= pdf.numPages; number++) {
      progress('Reading page ' + number + ' of ' + pdf.numPages + '…');
      const page = await pdf.getPage(number);
      try {
        const { items } = await page.getTextContent();
        const words = items.filter((item) => item.str?.trim()).map((item) => ({
          text: item.str.trim(), x: item.transform[4], y: -item.transform[5],
          width: item.width, height: item.height,
        }));
        const grid = await readTaggedGrid(page, pdf.fingerprints[0]);
        let parsed = parseTimetablePage(words, day, { centeredDays: !grid });
        if (grid) {
          legacyRows.push(...parsed.rows);
          parsed = { ...parsed, rows: grid, day: grid.at(-1).day };
        } else if (await shouldReadImage(page, words, parsed.rows)) {
          progress('Reading the image on page ' + number + ' of ' + pdf.numPages + '…');
          const { createScanReader } = await import('./scan-reader.js');
          reader ??= await createScanReader();
          const scanned = parseTimetablePage(await reader.read(page), day);
          if (scanned.rows.length || !parsed.text) parsed = scanned;
        }
        day = parsed.day;
        rows.push(...parsed.rows);
        if (rows.length > 150) throw new Error('Choose a smaller section with up to 150 lesson rows.');
        text.push(parsed.text);
      } finally {
        page.cleanup();
      }
    }
    return { rows, legacyRows: classifyImport(legacyRows, []).ready, text: text.join('\n\n') };
  } finally {
    if (reader) await reader.close();
  }
}
