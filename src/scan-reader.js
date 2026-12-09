import { createWorker, OEM, PSM } from 'tesseract.js';
import workerPath from 'tesseract.js/dist/worker.min.js?url';
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import english from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url';
import estonian from '@tesseract.js-data/est/4.0.0_best_int/est.traineddata.gz?url';

export async function createScanReader() {
  // Tesseract requests models by filename. Resolve those requests to Vite's bundled
  // assets inside its worker so the same reader works from both HTTP and a single HTML file.
  const absolute = (url) => new URL(url, document.baseURI).href;
  const langPath = absolute('./ocr-models');
  const modelUrls = {
    [langPath + '/eng.traineddata.gz']: absolute(english),
    [langPath + '/est.traineddata.gz']: absolute(estonian),
  };
  const loader = `
    const modelUrls = ${JSON.stringify(modelUrls)};
    const loadResource = self.fetch.bind(self);
    self.fetch = (input, options) => loadResource(modelUrls[input] || input, options);
    importScripts(${JSON.stringify(absolute(workerPath))});
  `;
  const workerUrl = URL.createObjectURL(new Blob([loader], { type: 'text/javascript' }));
  let worker;
  try {
    let rejectWorker;
    const failure = new Promise((_, reject) => { rejectWorker = reject; });
    worker = await Promise.race([
      createWorker('eng+est', OEM.LSTM_ONLY, { workerPath: workerUrl, workerBlobURL: false,
        corePath: corePath + '#core.js', langPath, cacheMethod: 'none', errorHandler: rejectWorker }),
      failure,
    ]);
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
  } finally {
    URL.revokeObjectURL(workerUrl);
  }
  return {
    close: () => worker.terminate(),
    async read(page) {
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(3, 2500 / Math.max(size.width, size.height)) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      try {
        await page.render({ canvas, viewport }).promise;
        const { data } = await worker.recognize(canvas, {}, { blocks: true });
        return (data.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) =>
          paragraph.lines.flatMap((line) => line.words.map(({ text, bbox, confidence }) => ({
            text, x: bbox.x0, y: (bbox.y0 + bbox.y1) / 2, width: bbox.x1 - bbox.x0,
            height: bbox.y1 - bbox.y0, confidence,
          })))));
      } finally {
        canvas.width = canvas.height = 0;
      }
    },
  };
}
