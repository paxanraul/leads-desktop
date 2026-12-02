const { candidates, targetValue } = require('../phone-target.cjs');
const $ = id => document.getElementById(id);
const call = (name, ...args) => window.desktop.call(name, ...args);
const channels = { telegram: 'Telegram', whatsapp: 'WhatsApp', max: 'MAX', ...(__LEADS_WINDOWS__ && { vk: 'ВК' }) };
const tabs = ['draft', ...Object.keys(channels)];
const fieldLabels = { name: 'Компания или имя', sector: 'Сфера', ...channels, notes: 'Заметка', draft: 'Готовый текст', phone: 'Телефон' };
const statuses = { pending: 'К отправке', sent: 'Отправлено вручную', skipped: 'Пропущено' };
const iconShapes = {
  brand: '<path d="M5 5h14v10h-8l-4 4v-4H5z"/><path d="M9 10h6"/>',
  history: '<path d="M4 13a8 8 0 1 0 2-6l-2 2m0-5v5h5m3-1v5l3 2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2m0-14-2 2M7 17l-2 2"/><circle cx="12" cy="12" r="7"/>',
  import: '<path d="M12 3v12m-4-4 4 4 4-4M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  edit: '<path d="M12 20h8M4 20l5-1 11-11-4-4L5 15zM14 6l4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>',
  draft: '<path d="M7 3h7l4 4v14H6V3h1zm7 0v5h5M9 12h6m-6 4h6"/>',
  telegram: '<path d="m3 11 17-7-3 16-6-5-3 3v-6l9-5-11 6z"/>',
  whatsapp: '<path d="M20 11.6a8 8 0 0 1-12 7l-4 1 1-4a8 8 0 1 1 15-4Z"/><path d="M9 8.5c0 3 2 5 5 6l1-1.5-2-1-1 1c-1.3-.5-2.2-1.4-2.6-2.5l.8-.9-.8-1.6Z"/>',
  max: '<path d="M20 11.4a7.5 7.5 0 0 1-11 7l-4 1 .8-3.1a7.5 7.5 0 1 1 14.2-4.9Z"/><path d="M9 12.5c2-3 4-3 6 0"/>',
  vk: '<path d="M4 7c.3 5.4 3.2 9 7.6 9H13v-3.2c1.7.2 3 1.4 3.5 3.2H20c-.6-2.1-1.8-3.6-3.4-4.4 1.4-.9 2.5-2.5 2.9-4.6h-3.2c-.5 1.8-1.7 3-3.3 3.2V7H9.8v5.1C8.3 11.3 7.4 9.4 7.3 7Z"/>',
  layers: '<path d="m12 4 8 4-8 4-8-4 8-4zm-8 8 8 4 8-4m-16 4 8 4 8-4"/>',
  spark: '<path d="M12 2c1 6 3 8 9 10-6 1-8 3-9 10-1-7-3-9-9-10 6-2 8-4 9-10Z"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.2 6M20 5v6h-6"/>',
  external: '<path d="M13 5h6v6m0-6-9 9m-2-7H5v12h12v-3"/>',
  terminal: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m7 9 3 3-3 3m6 0h4"/>',
  paste: '<path d="M8 5H5v16h14V5h-3M8 3h8v4H8zM9 12h6m-6 4h6"/>',
  check: '<path d="m5 12 4 4 10-9"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>'
};

function icon(name) {
  const part = document.createElement('template');
  part.innerHTML = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">' +
    iconShapes[name] + '</svg>';
  return part.content.firstElementChild;
}
if (__LEADS_WINDOWS__) {
  document.body.classList.add('windows');
  $('search-shortcut').textContent = 'Ctrl+F';
  const tab = document.createElement('button');
  tab.type = 'button';
  tab.dataset.tab = 'vk';
  tab.dataset.icon = 'vk';
  tab.setAttribute('aria-pressed', 'false');
  tab.textContent = channels.vk;
  $('tabs').append(tab);
}
document.querySelectorAll('[data-icon]').forEach(node => node.prepend(icon(node.dataset.icon)));

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, className, action) {
  const node = el('button', text, 'button ' + className);
  node.type = 'button';
  if (action) node.addEventListener('click', run(action));
  return node;
}

function run(action) {
  return async event => {
    try { await action(event); }
    catch (error) { notify(message(error)); }
  };
}

function message(error) {
  return String(error.message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

let toastTimer;
function notify(text) {
  const toast = $('toast');
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4000);
}

let state, selectedId, chosenChannel, attempt;
let filter = 'pending';
let activeTab = 'draft';
let modalEpoch = 0;
const webState = {};

function sentLabel(entry) {
  if (entry.delivery === 'auto') return 'Отправлено автоматически';
  if (entry.delivery === 'reconciled') return 'Отправка подтверждена вручную';
  return statuses.sent;
}

function contact() {
  return state?.contacts.find(item => item.id === selectedId);
}

async function load(campaignId, preferred) {
  state = await call('state', campaignId);
  selectedId = preferred ?? state.campaign.selected_id ?? state.contacts.find(item => item.status === 'pending')?.id;
  if (contact()) filter = contact().status;
  else {
    selectedId = state.contacts.find(item => item.status === 'pending')?.id;
    filter = 'pending';
  }
  chosenChannel = undefined;
  attempt = undefined;
  $('search').value = '';
  render();
  await switchTab('draft');
}

async function refresh(preferred = selectedId) {
  state = await call('state', state.campaign.id);
  if (selectedId !== preferred) chosenChannel = undefined;
  selectedId = preferred;
  if (contact()) filter = contact().status;
  render();
}

async function refreshAfterAutomation(campaignId) {
  if (!state || state.campaign.id !== campaignId) return;
  const updated = await call('state', campaignId);
  if (!state || state.campaign.id !== campaignId) return;
  state = updated;
  const selected = contact();
  if (filter === 'pending' && selected?.status !== 'pending') {
    selectedId = state.contacts.find(item => item.status === 'pending')?.id;
    chosenChannel = undefined;
    attempt = undefined;
  }
  render();
}

function render() {
  const campaignPicker = $('campaign');
  campaignPicker.replaceChildren(...state.campaigns.map(campaign => new Option(campaign.name, campaign.id)));
  campaignPicker.value = state.campaign.id;
  renderQueue();
  renderEditor();
  renderWeb();
}

function renderQueue() {
  const sent = state.contacts.filter(item => item.status === 'sent').length;
  $('progress-count').textContent = sent + ' / ' + state.contacts.length;
  $('progress').max = state.contacts.length || 1;
  $('progress').value = sent;
  document.querySelectorAll('[data-filter]').forEach(node => node.setAttribute('aria-pressed', node.dataset.filter === filter));

  const query = $('search').value.trim().toLocaleLowerCase('ru');
  const results = state.contacts.filter(item => item.status === filter &&
    [item.name, item.sector, item.phone, ...Object.keys(channels).map(key => item[key])].join(' ').toLocaleLowerCase('ru').includes(query));
  const queue = $('queue');
  const scrollTop = queue.scrollTop;
  const rows = results.map(row => {
    const node = el('button', null, 'contact-row');
    node.setAttribute('aria-current', row.id === selectedId);
    node.dataset.contact = row.id;
    const label = el('span', null, 'contact-copy');
    label.append(el('strong', row.name));
    if (row.sector) label.append(el('small', row.sector));
    const serviceIcons = el('span', null, 'row-icons');
    for (const key of Object.keys(channels)) {
      if (row[key] || candidates(row, key).length) {
        const wrapper = el('span');
        wrapper.title = channels[key] + (row[key] ? '' : ' · по номеру телефона');
        wrapper.dataset.icon = key;
        wrapper.append(icon(key));
        serviceIcons.append(wrapper);
      }
    }
    node.append(label, serviceIcons);
    node.addEventListener('click', run(async () => selectContact(row.id)));
    return node;
  });
  const placeholders = { pending: 'Нет контактов к отправке', sent: 'Здесь появятся отмеченные отправки', skipped: 'Нет пропущенных контактов' };
  queue.replaceChildren(...(rows.length ? rows : [el('p', query ? 'Ничего не найдено' : placeholders[filter], 'queue-message')]));
  queue.scrollTop = scrollTop;
}

async function selectContact(id) {
  if (selectedId !== id) {
    selectedId = id;
    chosenChannel = undefined;
    attempt = undefined;
  }
  await call('campaign:select', state.campaign.id, id);
  renderQueue();
  renderEditor();
  await switchTab('draft');
  $('queue').querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
}

function updateDraftCount() {
  $('draft-count').textContent = new Intl.NumberFormat('ru').format(Array.from($('draft').value).length) + ' симв.';
}

function renderEditor() {
  const row = contact();
  $('editor').hidden = !row;
  $('empty').hidden = !!row;
  if (!row) {
    $('empty-heading').textContent = state.contacts.length ? 'Выбери контакт' : 'Добавь контакты';
    $('empty-copy').textContent = state.contacts.length ? 'Открой карточку в очереди, чтобы проверить сообщение или продолжить отправку.' :
      'Загрузи таблицу Excel или CSV, чтобы подготовить черновики и по очереди открыть нужные чаты.';
    $('empty-import').hidden = state.contacts.length > 0;
    $('empty-add').hidden = state.contacts.length > 0;
    return;
  }
  $('contact-name').textContent = row.name;
  $('contact-sector').textContent = row.sector || 'Сфера не указана';
  $('notes').textContent = row.notes;
  $('notes').hidden = !row.notes;
  $('draft').value = row.draft;
  $('draft').readOnly = row.status === 'sent';
  const channelKeys = Object.keys(channels);
  if (!chosenChannel || !(targetValue(row, chosenChannel) || candidates(row, chosenChannel).length)) chosenChannel = channelKeys.find(channel => targetValue(row, channel) || candidates(row, channel).length);
  $('channel-picker').replaceChildren(...channelKeys.map(channel => {
    const node = button(channels[channel], 'secondary', () => {
      chosenChannel = channel;
      renderChannels();
    });
    node.dataset.channel = channel;
    node.dataset.icon = channel;
    node.prepend(icon(channel));
    node.disabled = !(targetValue(row, channel) || candidates(row, channel).length);
    node.title = targetValue(row, channel) || (candidates(row, channel).length ? 'Выбрать номер телефона' : 'Добавь контакт в карточке');
    return node;
  }));
  renderChannels();
  const status = $('contact-status');
  status.dataset.status = row.status;
  status.hidden = row.status === 'pending';
  status.textContent = row.status === 'sent'
    ? sentLabel(row) + ' в ' + channels[row.channel] + ' · ' + new Date(row.sent_at).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })
    : statuses[row.status];
  $('skip').textContent = row.status === 'pending' ? 'Пропустить' : 'Вернуть в очередь';
  $('common-text').disabled = row.status === 'sent';
  $('generate').disabled = row.status === 'sent';
  updateDraftCount();
}

function renderChannels() {
  $('channel-picker').querySelectorAll('button').forEach(node => node.setAttribute('aria-pressed', node.dataset.channel === chosenChannel));
  const link = $('open-chat');
  link.textContent = chosenChannel ? 'Открыть ' + channels[chosenChannel] : 'Открыть чат';
  link.disabled = !chosenChannel;
  $('mark-sent-editor').disabled = !chosenChannel || contact()?.status !== 'pending';
  $('mark-sent-editor').title = chosenChannel ? 'Отметить отправку в ' + channels[chosenChannel] : 'Сначала выбери мессенджер';
}

function positionWeb() {
  const surface = $('web-surface');
  const box = surface.getBoundingClientRect();
  const visible = activeTab !== 'draft' && !$('dialog').open && box.width && box.height;
  call('web:layout', visible ? { x: box.x, y: box.y, width: box.width, height: box.height } : null).catch(() => {});
}

function renderWeb() {
  if (activeTab === 'draft') return;
  const target = attempt?.channel === activeTab && attempt.id === selectedId ? attempt : null;
  const web = webState[activeTab];
  const row = contact();
  $('web-contact').textContent = target && row ? row.name + ' · ' + (target.raw || row[activeTab] || '') : channels[activeTab];
  $('web-contact').title = $('web-contact').textContent;
  let hint = web?.loading ? 'Загрузка…' : 'Веб-версия';
  if (target && !web?.loading) {
    hint = target.direct ? 'Проверь адресата и текст перед отправкой' : 'Найди адресата во вкладке и вставь текст';
    if ((activeTab === 'max' || activeTab === 'vk') && target.direct) hint = 'Проверь адресата и вставь скопированный текст';
    if (activeTab === 'max' && target.phoneSearch) hint = 'Номер скопирован: вставь его в поиск MAX, выбери получателя и нажми «Скопировать текст»';
    if (target.profile) hint = 'Нажми «Написать сообщение» в ВК и вставь скопированный текст';
  }
  $('web-hint').textContent = hint;
  $('copy-draft').hidden = !target;
  $('copy-draft').disabled = !contact()?.draft;
  $('web-error-text').textContent = web?.error || '';
  $('web-error').hidden = !web?.error;
  $('web-footer').hidden = !target || contact()?.status === 'sent';
  positionWeb();
}

async function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll('[data-tab]').forEach(node => node.setAttribute('aria-pressed', node.dataset.tab === tab));
  $('draft-panel').hidden = tab !== 'draft';
  $('web-panel').hidden = tab === 'draft';
  renderWeb();
  positionWeb();
  await call('web:show', tab);
}

async function openChat() {
  const row = contact();
  const channel = chosenChannel;
  if (!row || !channel) return;
  const available = candidates(row, channel);
  let raw = targetValue(row, channel);
  if (available.length > 1) {
    const [fieldNode, input] = selectField('Номер получателя', available.map(number => ['+' + number, number]), available[0]);
    modal('Выбери номер', [el('p', 'У контакта несколько номеров. Выбери, на какой открыть чат.'), fieldNode],
      [cancel(), submitButton('Открыть чат')], async () => {
        const selected = input.value;
        $('dialog').close();
        await openSelectedChat(row, channel, selected);
      });
    return;
  }
  await openSelectedChat(row, channel, raw);
}

async function openSelectedChat(row, channel, raw) {
  const phoneSearch = channel === 'max' && candidates({ max: raw }, 'max').length === 1;
  const target = await call('web:chat', { channel, raw, draft: phoneSearch ? '' : row.draft });
  if (phoneSearch) await call('copy', '+' + raw);
  if (row.id !== selectedId) return;
  attempt = { ...target, id: row.id, channel, raw, phoneSearch };
  await switchTab(channel);
}

async function mark(status) {
  const row = contact();
  if (!row) return;
  const channel = status === 'sent' ? (activeTab === 'draft' ? chosenChannel : attempt?.channel) : undefined;
  const pending = state.contacts.filter(item => item.status === 'pending' && item.id !== row.id);
  const next = status === 'pending' ? row.id : pending.find(item => item.id > row.id)?.id || pending[0]?.id || row.id;
  await call('contact:mark', row.id, status, channel);
  attempt = undefined;
  await call('campaign:select', state.campaign.id, next);
  await refresh(next);
  await switchTab('draft');
  $('queue').querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
  notify(statuses[status]);
}

function field(label, value, options = {}) {
  const { multiline, full, required, placeholder } = options;
  const wrapper = el('label', label, 'field' + (full ? ' full' : ''));
  const input = el(multiline ? 'textarea' : 'input');
  input.value = value || '';
  input.required = Boolean(required);
  input.autocomplete = 'off';
  if (placeholder) input.placeholder = placeholder;
  wrapper.append(input);
  return [wrapper, input];
}

function selectField(label, options, value) {
  const wrapper = el('label', label, 'field');
  const input = el('select');
  input.append(...options.map(([title, key]) => new Option(title, key)));
  input.value = String(value);
  wrapper.append(input);
  return [wrapper, input];
}

function formError(error) {
  const box = $('dialog-content');
  box.querySelector('.form-error')?.remove();
  const node = el('p', message(error), 'form-error');
  node.setAttribute('role', 'alert');
  box.append(node);
}

function modal(title, content, footer, onSubmit, wide = false) {
  const dialog = $('dialog');
  modalEpoch++;
  dialog.classList.toggle('wide', wide);
  $('dialog-title').textContent = title;
  $('dialog-content').replaceChildren(...content);
  $('dialog-footer').replaceChildren(...footer);
  $('modal-form').onsubmit = async event => {
    event.preventDefault();
    if (!onSubmit) return;
    try { await onSubmit(); }
    catch (error) { formError(error); }
  };
  if (!dialog.open) dialog.showModal();
  positionWeb();
}

function submitButton(label) {
  const node = button(label, 'primary');
  node.type = 'submit';
  return node;
}

const cancel = (label = 'Отмена') => button(label, 'quiet', () => $('dialog').close());

function campaignDialog(existing) {
  const grid = el('div', null, 'form-grid');
  const [name, nameInput] = field('Название', existing?.name, { required: true, full: true });
  grid.append(name);
  const [offer, offerInput] = field('Что ты предлагаешь', existing?.offer, { multiline: true, full: true, placeholder: 'Например, сайты с каталогом и быстрым заказом.' });
  grid.append(offer);
  modal(existing ? 'Настройки кампании' : 'Новая кампания', [grid], [cancel(), submitButton('Сохранить')], async () => {
    const id = await call('campaign:save', { ...existing, name: nameInput.value, offer: offerInput.value });
    $('dialog').close();
    await load(id);
  });
  nameInput.focus();
}

function contactDialog(existing) {
  const grid = el('div', null, 'form-grid');
  const inputs = {};
  const examples = { telegram: '@username, номер или ссылка', whatsapp: '+7 900 000-00-00 или wa.me', max: 'Номер или ссылка max.ru', vk: 'Ссылка на профиль или диалог vk.com' };
  for (const [key, label] of Object.entries(fieldLabels)) {
    if (key === 'draft' && existing) continue;
    const [row, input] = field(label, existing?.[key], {
      multiline: key === 'notes' || key === 'draft', full: key === 'notes' || key === 'draft',
      required: key === 'name', placeholder: examples[key]
    });
    grid.append(row);
    inputs[key] = input;
  }
  modal(existing ? 'Карточка контакта' : 'Добавить контакт', [grid], [cancel(), submitButton('Сохранить')], async () => {
    const values = Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value]));
    const id = await call('contact:save', state.campaign.id, { ...existing, ...values });
    await call('campaign:select', state.campaign.id, id);
    $('dialog').close();
    await refresh(id);
    chosenChannel = undefined;
    renderEditor();
    await switchTab('draft');
  });
  inputs.name.focus();
}

async function historyDialog() {
  const row = contact();
  const entries = await call('contact:history', row.id);
  if (!entries.length) return modal('История · ' + row.name, [el('p', 'С этим контактом ещё нет действий.')], [cancel('Закрыть')]);
  const list = el('ul', null, 'history-list');
  for (const entry of entries) {
    const time = new Date(entry.marked_at).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
    const title = entry.status === 'pending' ? 'Возвращён в очередь' : (entry.status === 'sent' ? sentLabel(entry) : statuses[entry.status]);
    const line = el('li');
    line.append(el('span', entry.channel ? title + ' в ' + channels[entry.channel] : title), el('small', time));
    list.append(line);
  }
  modal('История · ' + row.name, [list], [cancel('Закрыть')]);
}

async function importDialog() {
  const selected = await call('import:choose');
  if (!selected) return;
  if (!selected.sheets.length) return notify('В файле нет листов.');
  const heading = el('div', null, 'import-head');
  const [sheetField, sheetSelector] = selectField('Лист', selected.sheets.map((sheet, index) => [sheet.sheet, index]), 0);
  heading.append(el('p', selected.name), sheetField);
  const grid = el('div', null, 'form-grid');
  const headerHint = el('p', '', 'import-legend');
  const legend = el('p', '', 'import-legend');
  const sample = el('div', null, 'import-preview');
  const importButton = submitButton('Импортировать');
  importButton.disabled = true;
  let mapping = {};
  let sequence = 0;
  let headerSequence = 0;
  let committed = false;
  const dialog = $('dialog');
  const dispose = () => { if (!committed) call('import:discard').catch(() => {}); };
  dialog.addEventListener('close', dispose, { once: true });
  modal('Импорт контактов', [heading, headerHint, grid, legend, sample], [cancel(), importButton], async () => {
    importButton.disabled = true;
    try {
      const previous = contact();
      const count = await call('import:commit', Number(sheetSelector.value), mapping, state.campaign.id);
      committed = true;
      dialog.close();
      await refresh();
      const next = previous?.status === 'pending' ? previous : state.contacts.find(item => item.status === 'pending');
      if (next) await selectContact(next.id);
      else await switchTab('draft');
      notify('Добавлено контактов: ' + count);
    } finally {
      importButton.disabled = false;
    }
  }, true);

  async function updatePreview() {
    const serial = ++sequence;
    const result = await call('import:preview', Number(sheetSelector.value), mapping, state.campaign.id);
    if (!dialog.open || serial !== sequence) return;
    const { counts, rows, total } = result;
    legend.textContent = 'Готово: ' + counts.ready + ' · Дубли: ' + counts.duplicate + ' · Без имени: ' + counts.noName +
      ' · Без контакта: ' + counts.noContact + (total > rows.length ? ' · Показано ' + rows.length + ' из ' + total : '');
    importButton.textContent = 'Добавить ' + counts.ready;
    importButton.disabled = !counts.ready;
    const titles = { ready: 'Готово', duplicate: 'Дубль', noName: 'Без имени', noContact: 'Без контакта' };
    const table = el('table');
    const header = el('tr');
    ['Строка', 'Компания', 'Контакты из таблицы', 'Статус'].forEach(title => header.append(el('th', title)));
    table.append(el('thead'));
    table.tHead.append(header);
    const body = table.createTBody();
    for (const { row, values, status } of rows) {
      const line = body.insertRow();
      const names = Object.keys(channels).filter(channel => values[channel]).map(channel => channels[channel] + ': ' + values[channel]);
      if (values.phone) names.push('Телефон: ' + values.phone + ' (проверить мессенджеры)');
      [row, values.name, names.join(', '), titles[status]].forEach(value => line.append(el('td', value)));
    }
    sample.replaceChildren(table);
  }

  async function updateFields() {
    const current = ++headerSequence;
    importButton.disabled = true;
    const data = await call('import:headers', Number(sheetSelector.value));
    if (!dialog.open || current !== headerSequence) return;
    mapping = data.mapping;
    headerHint.textContent = 'Заголовки найдены в строке ' + data.headerRow + '. Контакты взяты из таблицы. Их наличие в мессенджерах не проверялось.';
    const options = [['Не импортировать', -1], ...data.headers.map((value, index) => [value, index])];
    grid.replaceChildren(...Object.entries(fieldLabels).map(([key, label]) => {
      const [wrapper, control] = selectField(label, options, mapping[key]);
      control.addEventListener('change', run(() => {
        mapping[key] = Number(control.value);
        importButton.disabled = true;
        return updatePreview();
      }));
      return wrapper;
    }));
    await updatePreview();
  }
  sheetSelector.addEventListener('change', run(updateFields));
  await updateFields();
}

function commonTextDialog() {
  const [text, input] = field('Сообщение для кампании', state.campaign.base || contact()?.draft, { multiline: true });
  const details = el('p', 'Обновит черновики контактов к отправке и пропущенных. Отправленные сообщения сохранятся.');
  modal('Общий текст', [details, text], [cancel(), submitButton('Применить к очереди')], async () => {
    const data = { ...state.campaign, base: input.value };
    await call('campaign:save', data);
    const count = await call('contact:apply', { campaignId: data.id, text: input.value });
    $('dialog').close();
    await refresh();
    notify('Обновлено черновиков: ' + count);
  });
}

window.desktop.on('web:update', status => {
  webState[status.channel] = status;
  if (status.channel === activeTab) renderWeb();
});
function shortcut(key) {
  if ($('dialog').open) return;
  if (key === 'f') $('search').focus();
  else switchTab(tabs[Number(key) - 1]).catch(() => {});
}
window.desktop.on('shortcut', shortcut);
document.addEventListener('keydown', event => {
  const key = event.key.toLowerCase();
  const modifier = __LEADS_WINDOWS__ ? event.ctrlKey && !event.metaKey : event.metaKey && !event.ctrlKey;
  if (!modifier || event.altKey || event.shiftKey) return;
  if (key !== 'f' && (!/^[1-9]$/.test(key) || Number(key) > tabs.length)) return;
  event.preventDefault();
  shortcut(key);
});

const observe = new ResizeObserver(positionWeb);
observe.observe($('web-surface'));
$('dialog').addEventListener('close', positionWeb);
$('search').addEventListener('input', () => renderQueue());
$('draft').addEventListener('input', run(async () => {
  const row = contact();
  row.draft = $('draft').value;
  updateDraftCount();
  await call('contact:draft', row.id, row.draft);
}));
$('campaign').addEventListener('change', run(() => load(Number($('campaign').value))));
$('filters').addEventListener('click', run(async event => {
  const key = event.target.closest('button')?.dataset.filter;
  if (!key || key === filter) return;
  filter = key;
  if (filter !== contact()?.status) {
    const first = state.contacts.find(item => item.status === filter);
    if (first) return selectContact(first.id);
    selectedId = undefined;
    chosenChannel = undefined;
    attempt = undefined;
    renderEditor();
    await switchTab('draft');
  }
  renderQueue();
}));
$('tabs').addEventListener('click', run(async event => {
  const tab = event.target.closest('button')?.dataset.tab;
  if (tab) await switchTab(tab);
}));

const actions = {
  import: importDialog, 'empty-import': importDialog,
  'add-contact': () => contactDialog(), 'empty-add': () => contactDialog(),
  'edit-contact': () => contactDialog(contact()), history: historyDialog,
  'edit-campaign': () => campaignDialog(state.campaign), 'new-campaign': () => campaignDialog(),
  'open-chat': openChat, 'web-reload': () => call('web:reload', activeTab),
  external: () => call('web:external', activeTab), 'back-draft': () => switchTab('draft'),
  'web-error-retry': () => call('web:reload', activeTab),
  'web-error-external': () => call('web:external', activeTab),
  'copy-draft': async () => {
    await call('copy', contact()?.draft || '');
    $('web-hint').textContent = 'Текст скопирован';
  },
  'mark-sent': () => mark('sent'), 'mark-sent-editor': () => mark('sent'), 'web-skip': () => mark('skipped'),
  skip: () => mark(contact().status === 'pending' ? 'skipped' : 'pending'),
  'common-text': commonTextDialog,
  'dialog-close': () => $('dialog').close()
};
for (const [id, action] of Object.entries(actions)) $(id).addEventListener('click', run(action));

require('./automation.js').setupAutomation({
  $, call, el, button, modal, cancel, selectField, run, notify,
  getState: () => state, refresh, refreshAfterAutomation,
  async openReview(campaignId, id, channel) {
    if (state.campaign.id !== campaignId) await load(campaignId, id);
    else await selectContact(id);
    const row = contact();
    if (!row) return;
    chosenChannel = channel;
    const target = await call('web:chat', { channel, raw: targetValue(row, channel), draft: '' });
    attempt = { ...target, id, channel };
    await switchTab(channel);
  }
});
require('./codex.js').setupCodex({
  $, call, contact, getState: () => state, getModalEpoch: () => modalEpoch,
  field, button, submitButton, el, formError, modal, refresh, notify, cancel, positionWeb, message, run
});
load().catch(error => notify(message(error)));
