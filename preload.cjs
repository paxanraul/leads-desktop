const { contextBridge, ipcRenderer } = require('electron');

const calls = [
  'state', 'campaign:save', 'campaign:select', 'contact:save', 'contact:draft', 'contact:apply', 'contact:history', 'contact:mark',
  'import:choose', 'import:headers', 'import:preview', 'import:commit', 'import:discard', 'copy',
  'web:show', 'web:layout', 'web:chat', 'web:reload', 'web:external'
];
const events = ['web:update', 'shortcut'];
if (process.argv.includes('--leads-codex')) {
  calls.push('codex:choose', 'codex:path', 'codex:generate', 'codex:cancel',
    'terminal:start', 'terminal:resize', 'terminal:input', 'preferences:get', 'preferences:save',
    'auto:state', 'auto:preview', 'auto:start', 'auto:pause', 'auto:resume', 'auto:resolve', 'auto:resolve-many', 'auto:finish');
  events.push('terminal:data', 'terminal:exit', 'auto:update');
}
contextBridge.exposeInMainWorld('desktop', {
  call(name, ...args) {
    if (!calls.includes(name)) throw new Error('Недоступно.');
    return ipcRenderer.invoke(name, ...args);
  },
  on(name, callback) {
    if (!events.includes(name)) throw new Error('Недоступно.');
    ipcRenderer.on(name, (_event, ...args) => callback(...args));
  }
});
