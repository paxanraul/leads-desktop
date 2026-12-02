const { accessSync, constants, statSync } = require('node:fs');
const { win32, posix } = require('node:path');

function getPathEntry(env, platform) {
  const name = platform === 'win32'
    ? Object.keys(env).find(key => key.toLowerCase() === 'path') || 'Path'
    : 'PATH';
  return { name, value: env[name] || '' };
}

function windowsNpmBinaries(prefix, arch) {
  const targets = {
    x64: 'x86_64-pc-windows-msvc',
    arm64: 'aarch64-pc-windows-msvc'
  };
  if (!targets[arch]) return [];
  const root = win32.join(prefix, 'node_modules', '@openai');
  return ['codex', 'codex-win32-' + arch].map(name =>
    win32.join(root, name, 'vendor', targets[arch], 'bin', 'codex.exe'));
}

function codexCandidates({ custom, home, platform = process.platform, arch = process.arch, env = process.env }) {
  const windows = platform === 'win32';
  const paths = windows ? win32 : posix;
  if (custom) {
    if (!paths.isAbsolute(custom)) return [];
    if (!windows || paths.extname(custom).toLowerCase() === '.exe') return [custom];
    if (/^codex\.(cmd|bat|ps1)$/i.test(paths.basename(custom))) {
      return windowsNpmBinaries(paths.dirname(custom), arch);
    }
    return [];
  }
  const pathDirs = getPathEntry(env, platform).value.split(paths.delimiter)
    .map(dir => dir.trim().replace(/^"(.*)"$/, '$1'));
  if (!windows) {
    return [...new Set([...pathDirs, '/opt/homebrew/bin', '/usr/local/bin',
      paths.join(home, '.local', 'bin'), paths.join(home, '.npm-global', 'bin')]
      .filter(paths.isAbsolute).map(dir => paths.join(dir, 'codex')))];
  }
  const local = env.LOCALAPPDATA || paths.join(home, 'AppData', 'Local');
  const npm = paths.join(env.APPDATA || paths.join(home, 'AppData', 'Roaming'), 'npm');
  const dirs = [...pathDirs, env.CODEX_INSTALL_DIR, paths.join(local, 'Programs', 'OpenAI', 'Codex', 'bin'),
    paths.join(local, 'Microsoft', 'WinGet', 'Links'), paths.join(home, '.local', 'bin'), npm, env.npm_config_prefix]
    .filter(dir => dir && paths.isAbsolute(dir));
  return [...new Set(dirs.flatMap(dir => [paths.join(dir, 'codex.exe'), ...windowsNpmBinaries(dir, arch)]))];
}

function findCodex(options) {
  return codexCandidates(options).find(candidate => {
    try {
      accessSync(candidate, constants.X_OK);
      return statSync(candidate).isFile();
    } catch { return false; }
  });
}

function codexEnvironment(binary, env = process.env, platform = process.platform) {
  const windows = platform === 'win32';
  const paths = windows ? win32 : posix;
  const { name, value } = getPathEntry(env, platform);
  const defaults = windows ? [] : ['/opt/homebrew/bin', '/usr/local/bin'];
  const inherited = value || (windows ? '' : '/usr/bin:/bin');
  const result = { ...env };
  if (windows) {
    for (const key of Object.keys(result)) if (key.toLowerCase() === 'path') delete result[key];
  }
  result[name] = [paths.dirname(binary), ...defaults, inherited].filter(Boolean).join(paths.delimiter);
  return result;
}

module.exports = { findCodex, codexCandidates, codexEnvironment };
