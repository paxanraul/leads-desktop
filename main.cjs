const { app, BrowserWindow, WebContentsView, Menu, dialog, ipcMain, session, shell, clipboard, nativeTheme } = require('electron');
const { mkdirSync, statSync } = require('node:fs');
const { readFile } = require('node:fs/promises');
const { basename, extname, join } = require('node:path');
const { pathToFileURL } = require('node:url');
const readXlsx = require('read-excel-file/node');
const { createStore, guess, headersFor, parseCsv, preview } = require('./store.cjs');
const { services: { vk, ...commonServices }, chatTarget } = require('./links.cjs');

const windowsEdition = require('./package.json').leadsEdition === 'windows' || process.platform === 'win32';
const services = windowsEdition ? { ...commonServices, vk } : commonServices;

const appPage = join(__dirname, 'ui', 'index.html');
const webViews = new Map();
const layouts = ['draft', ...Object.keys(services)];
const tableStatuses = ['pending', 'sent', 'skipped'];
let win, store, closeCodex, workbook, selectedView;
let tabBounds;

function emit(event, ...args) {
  if (win && !win.isDestroyed()) win.webContents.send(event, ...args);
}

function keyHandler(event, input) {
  const modifier = windowsEdition ? input.control && !input.meta : input.meta && !input.control;
  if (input.type !== 'keyDown' || !modifier || input.alt || input.shift) return;
  const key = input.key.toLowerCase();
  if (key !== 'f' && (!/^[1-9]$/.test(key) || Number(key) > layouts.length)) return;
  event.preventDefault();
  emit('shortcut', key);
}

function showView() {
  for (const [channel, item] of webViews) {
    const visible = channel === selectedView && !!tabBounds;
    if (visible) item.view.setBounds(tabBounds);
    item.view.setVisible(visible);
  }
}

function getView(channel) {
  if (webViews.has(channel)) return webViews.get(channel);
  const service = services[channel];
  const browserSession = session.fromPartition('persist:contact-' + channel);
  browserSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  browserSession.setPermissionCheckHandler(() => false);
  browserSession.on('will-download', event => event.preventDefault());

  const view = new WebContentsView({
    webPreferences: {
      session: browserSession, nodeIntegration: false, contextIsolation: true, sandbox: true,
      navigateOnDragDrop: false, spellcheck: false, devTools: false
    }
  });
  const wc = view.webContents;
  // Browser requests require an ASCII user agent. Electron inserts the localized product name by default.
  wc.setUserAgent(wc.getUserAgent().replace(/\) [^()]+?(?= Chrome\/)/, ')'));
  const item = { view, target: chatTarget(channel), error: '', loading: false };
  webViews.set(channel, item);
  view.setBackgroundColor('#151517');
  view.setVisible(false);
  win.contentView.addChildView(view);
  const accepts = url => {
    try { return service.origins.includes(new URL(url).origin); }
    catch { return false; }
  };
  function navigate(event) {
    if (!accepts(event.url)) event.preventDefault();
  }
  wc.on('will-navigate', navigate);
  wc.on('will-redirect', navigate);
  wc.setWindowOpenHandler(({ url }) => {
    if (accepts(url)) wc.loadURL(url).catch(() => {});
    return { action: 'deny' };
  });
  wc.on('before-input-event', keyHandler);
  wc.on('did-start-loading', () => {
    item.error = '';
    item.loading = true;
    publishWeb(channel);
  });
  wc.on('did-stop-loading', () => {
    item.loading = false;
    publishWeb(channel);
  });
  wc.on('did-navigate', (_event, _url, status) => {
    if (status < 400) return;
    item.error = service.title + ' не открылся (HTTP ' + status + '). Обнови вкладку или попробуй открыть браузер.';
    publishWeb(channel);
  });
  wc.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    item.error = 'Не удалось загрузить ' + service.title + '. Попробуй обновить вкладку или открыть браузер.';
    publishWeb(channel);
  });
  wc.on('render-process-gone', () => {
    item.error = 'Вкладка закрылась. Обнови её, чтобы продолжить.';
    publishWeb(channel);
  });
  wc.loadURL(service.home).catch(() => {});
  return item;
}

function publishWeb(channel) {
  const item = webViews.get(channel);
  if (item) emit('web:update', { channel, loading: item.loading, error: item.error });
}

function sameAppFrame(event) {
  return win && !win.isDestroyed() && event.sender === win.webContents &&
    event.senderFrame === win.webContents.mainFrame && event.senderFrame.url === pathToFileURL(appPage).href;
}

function handle(name, handler) {
  ipcMain.handle(name, (event, ...args) => {
    if (!sameAppFrame(event)) throw new Error('Недоступно.');
    return handler(...args);
  });
}

function serviceKey(channel) {
  if (!Object.hasOwn(services, channel)) throw new Error('Неизвестный мессенджер.');
  return channel;
}

function loadChat({ channel, raw, draft }) {
  const item = getView(serviceKey(channel));
  item.target = chatTarget(channel, raw, draft);
  const wc = item.view.webContents;
  if (wc.getURL() !== item.target.url) wc.loadURL(item.target.url).catch(() => {});
  if (draft) clipboard.writeText(draft);
  return { direct: item.target.direct, profile: item.target.profile === true };
}

function configureIpc() {
  handle('state', id => store.state(id));
  handle('campaign:save', data => store.saveCampaign(data));
  handle('campaign:select', (id, contactId) => store.select(id, contactId));
  handle('contact:save', (id, data) => store.saveContact(id, data));
  handle('contact:draft', (id, value) => store.draft(id, value));
  handle('contact:apply', data => store.apply(data));
  handle('contact:history', id => store.history(id));
  handle('contact:mark', (id, status, channel) => {
    if (tableStatuses.includes(status)) store.mark(id, status, channel);
  });
  handle('import:choose', async () => {
    const answer = await dialog.showOpenDialog(win, {
      title: 'Выбрать таблицу', properties: ['openFile'], filters: [{ name: 'Excel или CSV', extensions: ['xlsx', 'csv'] }]
    });
    if (answer.canceled) return null;
    const [path] = answer.filePaths;
    if (statSync(path).size > 30 * 1024 * 1024) throw new Error('Выбери таблицу меньше 30 МБ.');
    try {
      workbook = extname(path).toLowerCase() === '.csv'
        ? [{ sheet: 'CSV', data: parseCsv(await readFile(path)) }]
        : await readXlsx(path);
    } catch {
      throw new Error('Не удалось прочитать таблицу. Проверь формат Excel (.xlsx) или CSV.');
    }
    return { name: basename(path), sheets: workbook.map(({ sheet, data }) => ({ sheet, rows: Math.max(data.length - 1, 0) })) };
  });
  handle('import:headers', index => {
    const headers = headersFor(workbook[index].data);
    const mapping = guess(headers);
    if (!windowsEdition) delete mapping.vk;
    return { headers, mapping };
  });
  handle('import:preview', (index, mapping, id) => {
    const rows = preview(workbook[index].data, mapping, store.contacts(id));
    const counts = { ready: 0, noName: 0, noContact: 0, duplicate: 0 };
    rows.forEach(row => counts[row.status]++);
    return { rows: rows.slice(0, 100), counts, total: rows.length };
  });
  handle('import:commit', (index, mapping, id) => {
    const count = store.import(id, workbook[index].data, mapping);
    workbook = undefined;
    return count;
  });
  handle('import:discard', () => { workbook = undefined; });
  handle('copy', value => clipboard.writeText(value));
  handle('web:show', channel => {
    selectedView = layouts.includes(channel) ? channel : 'draft';
    if (selectedView !== 'draft') {
      getView(selectedView);
      publishWeb(selectedView);
    }
    showView();
  });
  handle('web:layout', bounds => {
    const [width, height] = win.getContentSize();
    tabBounds = bounds && {
      x: Math.max(0, Math.floor(bounds.x)), y: Math.max(0, Math.floor(bounds.y)),
      width: Math.max(0, Math.min(Math.ceil(bounds.width), width - bounds.x)),
      height: Math.max(0, Math.min(Math.ceil(bounds.height), height - bounds.y))
    };
    if (tabBounds && (!tabBounds.width || !tabBounds.height)) tabBounds = null;
    showView();
  });
  handle('web:chat', loadChat);
  handle('web:reload', channel => getView(serviceKey(channel)).view.webContents.reload());
  handle('web:external', channel => shell.openExternal(getView(serviceKey(channel)).target.external));
  if (!windowsEdition) {
    closeCodex = require('./codex.cjs')({ store, getWindow: () => win, handle, emit });
  }
}

function createWindow() {
  win = new BrowserWindow({
    title: 'Лиды', width: 1200, height: 800, minWidth: 770, minHeight: 540,
    ...(!windowsEdition && { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 17, y: 17 } }),
    autoHideMenuBar: windowsEdition,
    backgroundColor: '#0B0B0C',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true,
      additionalArguments: windowsEdition ? [] : ['--leads-codex']
    }
  });
  win.webContents.on('before-input-event', keyHandler);
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('closed', () => {
    closeCodex?.();
    for (const { view } of webViews.values()) view.webContents.close();
    webViews.clear();
    selectedView = undefined;
    tabBounds = undefined;
    workbook = undefined;
    win = undefined;
  });
  win.loadFile(appPage);
}

// Keep existing campaigns and messenger profiles after the display name changes.
if (!app.commandLine.hasSwitch('user-data-dir')) {
  const profile = join(app.getPath('appData'), windowsEdition ? 'Лиды' : 'Контакт');
  mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.whenReady().then(() => {
    // Race address families so a stalled IPv6 route does not strand a web tab.
    app.configureHostResolver({ enableHappyEyeballs: true });
    nativeTheme.themeSource = 'dark';
    if (process.platform === 'win32') app.setAppUserModelId('local.contact.dispatch');
    store = createStore(join(app.getPath('userData'), 'contacts.sqlite'));
    configureIpc();
    Menu.setApplicationMenu(windowsEdition ? null : Menu.buildFromTemplate([
      { role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }
    ]));
    createWindow();
    app.on('activate', () => { if (!win) createWindow(); });
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => store?.close());
}
