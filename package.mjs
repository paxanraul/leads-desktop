import { packager } from '@electron/packager';
import { chmod, mkdir, mkdtemp } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = dirname(fileURLToPath(import.meta.url));
const iconSet = join(root, 'build', 'Contact.iconset');
const icon = join(root, 'build', 'Contact.icns');
await mkdir(iconSet, { recursive: true });
execFileSync('swift', [join(root, 'icon.swift'), iconSet]);
execFileSync('iconutil', ['-c', 'icns', iconSet, '-o', icon]);
await chmod(join(root, 'node_modules', 'node-pty', 'prebuilds', 'darwin-arm64', 'spawn-helper'), 0o755);

const release = await mkdtemp(join(tmpdir(), 'contact-release-'));
const [folder] = await packager({
  dir: root,
  out: release,
  name: 'Лиды',
  appBundleId: 'local.contact.dispatch',
  helperBundleId: 'local.contact.dispatch.helper',
  icon, platform: 'darwin', arch: 'arm64', overwrite: true,
  electronVersion: require('electron/package.json').version,
  ignore: [/^\/(build|test)(\/|$)/, /^\/(build|package|package-windows)\.mjs$/, /^\/ui\/(app|codex|automation)\.js$/, /^\/(icon\.swift|leads\.ico)$/],
  asar: false
});
const bundle = join(folder, 'Лиды.app');
await chmod(join(bundle, 'Contents', 'Resources', 'app', 'node_modules', 'node-pty', 'prebuilds', 'darwin-arm64', 'spawn-helper'), 0o755);
execFileSync('xattr', ['-cr', bundle]);
execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'inherit' });
execFileSync('codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'inherit' });
console.log(bundle);
