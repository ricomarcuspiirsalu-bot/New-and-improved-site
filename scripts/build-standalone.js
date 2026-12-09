import { writeFile } from 'node:fs/promises';
import { build } from 'vite';

const { output } = await build({
  base: './',
  build: {
    write: false,
    modulePreload: false,
    cssCodeSplit: false,
    assetsInlineLimit: () => true,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});

const html = output.find(({ fileName }) => fileName === 'index.html');
const script = output.find(({ type }) => type === 'chunk');
const styles = output.find(({ fileName }) => fileName.endsWith('.css'));
if (!html || !script || !styles || output.length !== 3 || script.imports.length || script.dynamicImports.length) {
  throw new Error('Expected one HTML entry with a bundled script and inlineable styles.');
}

const source = String(html.source)
  .replace(/<script id="open-local-preview">[\s\S]*?<\/script>\s*/, '')
  .replace(
    '<link rel="stylesheet" crossorigin href="./' + styles.fileName + '">',
    () => '<style>\n' + String(styles.source).replace(/<\/style/gi, '\\3c /style') + '\n</style>',
  )
  .replace(
    '<script type="module" crossorigin src="./' + script.fileName + '"></script>',
    () => '<script type="module">\n' + script.code.replace(/<(\/script\b|!--)/gi, '\\x3c$1') + '\n</script>',
  );

if (source.includes(styles.fileName) || source.includes(script.fileName) || source.includes('open-local-preview')) {
  throw new Error('Could not inline the preview assets or remove the local redirect.');
}
await writeFile(new URL('../preview.html', import.meta.url), source);
