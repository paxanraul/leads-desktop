import { packager } from '@electron/packager';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { buildUI } from './build.mjs';

const project = dirname(fileURLToPath(import.meta.url));
const arch = process.argv[2] || 'x64';
if (!['x64', 'arm64'].includes(arch)) throw new Error('Укажи x64 или arm64.');
const release = await mkdtemp(join(tmpdir(), 'leads-windows-'));
const staging = join(release, 'source');
await mkdir(staging);
try {
  const { name, version, productName, description, dependencies, devDependencies } =
    JSON.parse(await readFile(join(project, 'package.json'), 'utf8'));
  await writeFile(join(staging, 'package.json'), JSON.stringify({
    name, productName, version, description, private: true,
    main: 'main.cjs', leadsEdition: 'windows', dependencies
  }, null, 2));

  await Promise.all([
    ...['main.cjs', 'preload.cjs', 'links.cjs', 'store.cjs', 'phone-target.cjs', 'workbook.cjs',
      'automation.cjs', 'messenger-automation.cjs', 'codex.cjs', 'codex-path.cjs',
      'message-schema.json', 'package-lock.json', 'README.md']
      .map(name => copyFile(join(project, name), join(staging, name))),
    buildUI(join(staging, 'ui'), { windows: true })
  ]);
  execFileSync(process.execPath, [process.env.npm_execpath, 'ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'],
    { cwd: staging, stdio: 'inherit' });

  const [bundle] = await packager({
    dir: staging, out: release, name: productName,
    icon: join(project, 'leads.ico'), platform: 'win32', arch,
    electronVersion: devDependencies.electron, asar: false, prune: false
  });
  const folder = join(release, productName);
  await rename(bundle, folder);
  await copyFile(join(project, 'README.md'), join(folder, 'README.md'));
  console.log(folder);
} finally {
  await rm(staging, { recursive: true, force: true });
}
