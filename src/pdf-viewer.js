// The PDF is stored separately so large documents do not use the timetable's localStorage quota.
function storedFile(action, file) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('daymark-pdf', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('documents');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('documents', action === 'get' ? 'readonly' : 'readwrite');
      const store = tx.objectStore('documents');
      const request = action === 'put' ? store.put(file, 'reference') : store[action]('reference');
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

async function renderPage(pdf, number) {
  const page = await pdf.getPage(number);
  const original = page.getViewport({ scale: 1 });
  const scale = Math.min(2, 2200 / Math.max(original.width, original.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'PDF page ' + number + ' of ' + pdf.numPages);
  try {
    await page.render({ canvas, viewport }).promise;
  } finally {
    page.cleanup();
  }
  return canvas;
}

export function createPdfViewer(importRows, showReview) {
  const section = document.createElement('section');
  section.className = 'card pdf-reference';
  section.setAttribute('aria-labelledby', 'pdf-reference-heading');
  section.innerHTML = `<div class="pdf-heading"><div><h2 id="pdf-reference-heading">PDF viewer</h2>
    <p class="pdf-description">Add a timetable PDF to import lessons and view its pages.</p></div>
    <button class="button outline choose-pdf" type="button">Add PDF</button>
    <input type="file" accept=".pdf,application/pdf" aria-label="PDF to display" hidden></div>
    <p class="pdf-message" role="status"></p><p class="pdf-import-status" role="status"></p>
    <button class="button compact outline review-pdf" type="button" hidden>Review lessons</button><div class="pdf-paper" hidden></div>
    <div class="pdf-controls" hidden><div class="pdf-pagination">
    <button class="button compact outline prev" type="button">Previous</button>
    <span class="pdf-page-number" aria-live="polite"></span>
    <button class="button compact outline next" type="button">Next</button></div>
    <button class="button compact outline reread" type="button">Import lessons again</button>
    <button class="button compact outline remove" type="button">Remove PDF</button></div>`;
  const find = (selector) => section.querySelector(selector);
  const paper = find('.pdf-paper');
  const message = find('.pdf-message');
  const picker = find('input');
  let documentTask;
  let pdf;
  let pageNumber = 0;
  let review;
  let busy = false;
  let queue = Promise.resolve();

  function controls() {
    find('.choose-pdf').disabled = busy;
    find('.prev').disabled = busy || pageNumber <= 1;
    find('.next').disabled = busy || pageNumber >= (pdf?.numPages ?? 0);
    find('.remove').disabled = busy;
    find('.reread').disabled = busy;
    find('.pdf-controls').hidden = !pdf;
    paper.hidden = !pdf;
    find('.choose-pdf').textContent = pdf ? 'Replace PDF' : 'Add PDF';
    find('.pdf-page-number').textContent = pdf ? 'Page ' + pageNumber + ' of ' + pdf.numPages : '';
  }

  function run(operation) {
    queue = queue.then(async () => {
      busy = true;
      controls();
      try {
        await operation();
      } catch (error) {
        message.textContent = error.name === 'PasswordException'
          ? 'Choose an unlocked copy of this PDF.'
          : 'Could not display this PDF. Check that the file opens in a PDF reader.';
      } finally {
        busy = false;
        controls();
      }
    });
    return queue;
  }

  async function display(file, save) {
    message.textContent = 'Opening PDF…';
    const { openPdf } = await import('./pdf.js');
    const task = await openPdf(file);
    try {
      const next = await task.promise;
      const canvas = await renderPage(next, 1);
      const old = documentTask;
      pdf = next;
      documentTask = task;
      pageNumber = 1;
      paper.replaceChildren(canvas);
      find('.pdf-description').textContent = file.name;
      find('.pdf-import-status').textContent = '';
      clearReview();
      controls();
      if (old) await old.destroy();
    } finally {
      if (task !== documentTask) await task.destroy();
    }
    message.textContent = '';
    if (save) {
      try { await storedFile('put', file); }
      catch { message.textContent = 'This PDF is available for this visit. Browser storage could not save it.'; }
      await importDocument();
    }
  }

  function clearReview() {
    review = null;
    find('.review-pdf').hidden = true;
  }
  async function importDocument() {
    const status = find('.pdf-import-status');
    clearReview();
    try {
      const { readTimetable } = await import('./pdf.js');
      const parsed = await readTimetable(pdf, (text) => { status.textContent = text; });
      const result = await importRows(parsed);
      status.textContent = result.summary;
      if (result.review.length || (!parsed.rows.length && !parsed.breaks.length)) {
        review = { rows: result.review, text: parsed.text };
        find('.review-pdf').hidden = false;
      }
    } catch (error) {
      status.textContent = 'Automatic import could not finish. ' + (error.message || 'Try reading the PDF again.');
    }
  }
  find('.review-pdf').onclick = () => showReview(review);
  find('.reread').onclick = () => run(importDocument);

  function select(file) {
    return run(() => display(file, true));
  }
  function changePage(step) {
    return run(async () => {
      const number = pageNumber + step;
      paper.replaceChildren(await renderPage(pdf, number));
      pageNumber = number;
    });
  }
  find('.choose-pdf').onclick = () => picker.click();
  picker.onchange = () => {
    const file = picker.files[0];
    if (file) {
      section.scrollIntoView({ block: 'start' });
      void select(file);
    }
    picker.value = '';
  };
  find('.prev').onclick = () => changePage(-1);
  find('.next').onclick = () => changePage(1);
  find('.remove').onclick = () => run(async () => {
    let status = '';
    try { await storedFile('delete'); }
    catch { status = 'PDF closed. Browser storage could not confirm removal of the saved copy.'; }
    await documentTask.destroy();
    documentTask = pdf = undefined;
    pageNumber = 0;
    paper.replaceChildren();
    find('.pdf-description').textContent = 'Add a timetable PDF to import lessons and view its pages.';
    message.textContent = status;
    clearReview();
    find('.pdf-import-status').textContent = '';
  });

  void run(async () => {
    let saved;
    try { saved = await storedFile('get'); } catch { return; }
    if (saved) await display(saved, false);
  });
  return {
    section, choose: () => picker.click(),
    finishReview() {
      clearReview();
      find('.pdf-import-status').textContent = 'Reviewed lessons saved to your timetable.';
    },
  };
}
