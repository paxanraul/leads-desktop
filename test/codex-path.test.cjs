const assert = require('node:assert/strict');
const { test } = require('node:test');
const { codexCandidates, codexEnvironment } = require('../codex-path.cjs');

const windows = { platform: 'win32', arch: 'x64', home: String.raw`C:\Users\Raul`, env: {
  Path: String.raw`"C:\My tools";C:\Windows\System32`
} };

test('Windows finds the standalone CLI or the native binary behind the npm launcher', () => {
  const paths = codexCandidates(windows);
  assert.equal(paths[0], String.raw`C:\My tools\codex.exe`);
  assert.ok(paths.includes(String.raw`C:\Users\Raul\AppData\Local\Programs\OpenAI\Codex\bin\codex.exe`));
  assert.ok(paths.includes(String.raw`C:\Users\Raul\AppData\Roaming\npm\node_modules\@openai\codex-win32-x64\vendor\x86_64-pc-windows-msvc\bin\codex.exe`));
  const launcher = String.raw`D:\Program Files\npm\codex.cmd`;
  assert.ok(codexCandidates({ ...windows, arch: 'arm64', custom: launcher }).includes(
    String.raw`D:\Program Files\npm\node_modules\@openai\codex-win32-arm64\vendor\aarch64-pc-windows-msvc\bin\codex.exe`
  ));
  assert.deepEqual(codexCandidates({ ...windows, custom: 'codex.exe' }), []);
});

test('the Windows terminal preserves a single case-insensitive PATH and keeps other environment settings', () => {
  const env = codexEnvironment(String.raw`C:\Codex\codex.exe`, {
    Path: String.raw`C:\Windows\System32`, PATH: 'duplicate', TEMP: 'kept'
  }, 'win32');
  assert.deepEqual(env, { Path: String.raw`C:\Codex;C:\Windows\System32`, TEMP: 'kept' });
});
