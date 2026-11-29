import { build } from 'esbuild';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = dirname(fileURLToPath(import.meta.url));

export async function buildUI(outDir, { windows = false } = {}) {
  await mkdir(outDir, { recursive: true });
  await build({
    entryPoints: [join(project, 'ui', 'app.js')],
    outfile: join(outDir, 'bundle.js'),
    define: { __LEADS_WINDOWS__: JSON.stringify(windows) },
    bundle: true, target: 'chrome130', minify: true
  });
  if (windows) {
    const html = await readFile(join(project, 'ui', 'index.html'), 'utf8');
    await writeFile(join(outDir, 'index.html'), html
      .replace(/<!-- mac:begin -->[\s\S]*?<!-- mac:end -->/g, '')
      .replace('<body>', '<body class="windows">')
      .replace('⌘ F', 'Ctrl+F'));
    await copyFile(join(project, 'ui', 'style.css'), join(outDir, 'style.css'));
  } else {
    await copyFile(join(project, 'node_modules', '@xterm', 'xterm', 'css', 'xterm.css'), join(outDir, 'xterm.css'));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await buildUI(join(project, 'ui'));
}
