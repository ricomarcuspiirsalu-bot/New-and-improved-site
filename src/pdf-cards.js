import { OPS, Util } from 'pdfjs-dist';
import { taggedTimetable } from './tagged-timetable.js';

// aSc exports mark each lesson rectangle as a Figure. Its sibling text fields
// contain the subject, group, teachers and room, in the exporter's reading order.
function collectLayout(node, fields, figures) {
  if (!node?.children) return;
  if (!node.children.some((child) => child.role === 'Figure' && child.alt)) {
    for (const child of node.children) collectLayout(child, fields, figures);
    return;
  }
  function contentIds(part) {
    return part.type === 'content' ? [part.id] : (part.children || []).flatMap(contentIds);
  }
  for (const child of node.children) {
    const ids = contentIds(child);
    if (child.role === 'Figure' && child.alt) {
      for (const id of ids) figures.set(id, child.alt);
    } else if (ids.length) fields.push(ids);
  }
}

function figureBoxes(operators, viewport, figures) {
  let matrix = viewport.transform;
  const stack = [];
  const marked = [];
  const boxes = new Map();
  for (let i = 0; i < operators.fnArray.length; i++) {
    const op = operators.fnArray[i];
    const args = operators.argsArray[i];
    switch (op) {
      case OPS.save: stack.push(matrix); break;
      case OPS.restore: matrix = stack.pop() || viewport.transform; break;
      case OPS.transform: matrix = Util.transform(matrix, args); break;
      case OPS.beginMarkedContentProps: marked.push(args[0] === 'Figure' ? args[1] : null); break;
      case OPS.beginMarkedContent: marked.push(null); break;
      case OPS.endMarkedContent: marked.pop(); break;
      case OPS.constructPath: {
        const id = marked.at(-1);
        if (!figures.has(id) || !args[2] || boxes.has(id)) break;
        const bounds = [Infinity, Infinity, -Infinity, -Infinity];
        Util.axialAlignedBoundingBox(args[2], matrix, bounds);
        const [left, top, right, bottom] = bounds;
        if (right > left && bottom > top) boxes.set(id, { left, top, right, bottom, alt: figures.get(id), fields: [], boldFields: [] });
        break;
      }
    }
  }
  return [...boxes.values()];
}

export function boldFont(page, id) {
  const font = page.commonObjs.has(id) && page.commonObjs.get(id);
  return Boolean(font && (font.bold || font.black || /bold|black|heavy/i.test(font.name)));
}

export async function readTaggedGrid(page, fingerprint, previousClass) {
  const fields = [];
  const figures = new Map();
  collectLayout(await page.getStructTree(), fields, figures);
  if (!figures.size || !fields.length) return null;
  const viewport = page.getViewport({ scale: 1 });
  const markedIds = new Map([...figures].map(([id, alt]) => [Number(id.split('_mc').at(-1)), alt]));
  const cards = figureBoxes(await page.getOperatorList(), viewport, markedIds);
  if (!cards.length) return null;
  const { items } = await page.getTextContent({ includeMarkedContent: true });
  const marked = [];
  const byId = new Map();
  const words = [];
  for (const item of items) {
    if (item.type === 'beginMarkedContentProps' || item.type === 'beginMarkedContent') marked.push(item.id);
    else if (item.type === 'endMarkedContent') marked.pop();
    else if (item.str?.trim()) {
      const [a, b, , , x, y] = Util.transform(viewport.transform, item.transform);
      const word = { text: item.str.trim(), x, y, width: item.width, height: item.height, vertical: Math.abs(b) > Math.abs(a), bold: boldFont(page, item.fontName) };
      words.push(word);
      const id = marked.at(-1);
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push(word);
    }
  }
  for (const ids of fields) {
    const lines = ids.flatMap((id) => byId.get(id) || []);
    if (!lines.length || lines[0].vertical) continue;
    const first = lines[0];
    const x = first.x + first.width / 2;
    const y = first.y - first.height / 2;
    const card = cards.find((box) => x >= box.left && x < box.right && y >= box.top && y < box.bottom);
    if (card) {
      const text = lines.map((line) => line.text).join(' ');
      card.fields.push(text);
      if (lines.every((line) => line.bold)) card.boldFields.push(text);
    }
  }
  return taggedTimetable(words, cards, fingerprint, previousClass);
}
