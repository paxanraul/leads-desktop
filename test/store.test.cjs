const assert = require('node:assert/strict');
const { test } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createStore, guess, headersFor, parseCsv, preview, phone, telegram, whatsapp } = require('../store.cjs');
const { chatTarget } = require('../links.cjs');

test('CSV preserves quoting and flags duplicate, missing name and missing channel', () => {
  const rows = parseCsv(Buffer.from('\uFEFFКомпания;Telegram;Сообщение\nРоза;@example;" Первый; текст\nСтрока "\nДубль;https://t.me/EXAMPLE;Тест\n;@another;\nБез контакта;;'));
  const mapping = guess(headersFor(rows));
  const result = preview(rows, mapping, []);
  assert.deepEqual(result.map(row => row.status), ['ready', 'duplicate', 'noName', 'noContact']);
  assert.equal(result[0].values.draft, ' Первый; текст\nСтрока ');
});

test('applies variants by Russian sector and keeps manual send history across restarts', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'contact-test-'));
  const path = join(scratch, 'queue.sqlite');
  let store = createStore(path);
  try {
    const { campaign } = store.state();
    const sent = store.saveContact(campaign.id, { name: 'Роза', sector: 'Цветы', draft: 'Сохранённое сообщение' });
    const pending = store.saveContact(campaign.id, { name: 'Мак', sector: 'ЦВЕТЫ' });
    const other = store.saveContact(campaign.id, { name: 'Ремонт', sector: 'Авто' });
    store.mark(sent, 'sent', 'telegram');
    store.mark(sent, 'sent', 'telegram');
    assert.equal(store.apply({ campaignId: campaign.id, text: ' Новый текст ', sector: 'цветы' }), 1);
    assert.equal(store.contact(pending).draft, ' Новый текст ');
    assert.equal(store.contact(sent).draft, 'Сохранённое сообщение');
    assert.equal(store.contact(other).draft, '');
    store.select(campaign.id, pending);
    store.close();
    store = createStore(path);
    assert.equal(store.state().campaign.selected_id, pending);
    assert.equal(store.history(sent).length, 1);
    assert.equal(store.history(sent)[0].channel, 'telegram');
    store.mark(sent, 'pending');
    assert.deepEqual(store.history(sent).map(item => item.status), ['pending', 'sent']);
  } finally {
    store.close();
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('builds channel targets with Cyrillic, newlines and URL delimiters intact', () => {
  const text = 'Привет + % & #\nНовая строка';
  const tg = chatTarget('telegram', '@example', text);
  const fragment = new URLSearchParams(new URL(tg.url).hash.slice(2));
  assert.equal(new URL(fragment.get('tgaddr')).searchParams.get('text'), text);
  assert.equal(new URL(tg.external).searchParams.get('text'), text);
  const wa = chatTarget('whatsapp', '8 (900) 000-00-00', text);
  assert.equal(new URL(wa.url).searchParams.get('phone'), '79000000000');
  assert.equal(new URL(wa.url).searchParams.get('text'), text);
  assert.equal(chatTarget('max', 'https://max.ru.example.net/chat', text).direct, false);
  assert.equal(chatTarget('max', '+7 900 000 00 00', text).url, 'https://web.max.ru/');
  assert.equal(phone('8 900 000 00 00'), '79000000000');
  assert.equal(telegram('t.me/+79000000000').phone, '79000000000');
  assert.equal(whatsapp('wa.me/79000000000'), '79000000000');
});

test('maps VK rows, recognizes the same account in a profile and dialog, and limits links to VK', () => {
  const rows = parseCsv(Buffer.from('Компания;ВК;Черновик\nПервый;https://vk.com/id123;Привет\nДубль;https://vk.com/im?sel=123;Другой текст'));
  const mapping = guess(headersFor(rows));
  assert.equal(mapping.vk, 1);
  const result = preview(rows, mapping, []);
  assert.deepEqual(result.map(row => row.status), ['ready', 'duplicate']);
  assert.deepEqual(chatTarget('vk', result[0].values.vk, 'Привет'), {
    url: 'https://vk.com/id123', external: 'https://vk.com/id123', direct: false, profile: true
  });
  assert.equal(chatTarget('vk', 'https://vk.com/im?sel=-123&foo=bar').url, 'https://vk.com/im?sel=-123');
  assert.equal(chatTarget('vk', 'vk.com/im/convo/123').direct, true);
  assert.equal(chatTarget('vk', 'https://m.vk.com/mail?act=show&peer=123').url, 'https://vk.com/im?sel=123');
  assert.equal(chatTarget('vk', 'https://vk.com.evil.example/id123').url, 'https://vk.com/im');
});

test('adds the VK contact field to an existing database and preserves campaign and send history', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'leads-migration-'));
  const path = join(scratch, 'queue.sqlite');
  try {
    let store = createStore(path);
    const { campaign } = store.state();
    const oldContact = store.saveContact(campaign.id, { name: 'Старая карточка', telegram: '@example', draft: 'Старый текст' });
    store.mark(oldContact, 'sent', 'telegram');
    store.close();
    const oldDb = new DatabaseSync(path);
    oldDb.exec('ALTER TABLE contacts DROP COLUMN vk');
    oldDb.close();

    store = createStore(path);
    try {
      assert.equal(store.state().campaign.id, campaign.id);
      assert.equal(store.contact(oldContact).vk, '');
      assert.equal(store.contact(oldContact).draft, 'Старый текст');
      assert.equal(store.history(oldContact)[0].channel, 'telegram');
      const next = store.saveContact(campaign.id, { name: 'Новая карточка', vk: 'https://vk.com/id123' });
      assert.equal(store.contact(next).status, 'pending');
      store.mark(next, 'sent', 'vk');
      assert.equal(store.history(next)[0].channel, 'vk');
    } finally {
      store.close();
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('imports later headers and hyperlink targets without treating generic labels as accounts', () => {
  const rows = [
    ['Список клиентов'],
    ['Пояснение'],
    ['№', 'Компания', 'Телефон', 'Telegram', 'WhatsApp', 'Текст для отправки', 'Telegram 2'],
    [1, 'Цветы', '+7 999 111 22 33', 'Telegram', 'WhatsApp', 'Здравствуйте', 'Telegram'],
    [2, 'Букет', '+7 999 111 22 34', 'Telegram', '', 'Добрый день', ''],
    [3, 'Салон', '+7 999 111 22 35', '', '', 'Сообщение', '']
  ];
  const headers = headersFor(rows);
  const mapping = guess(headers);
  assert.equal(mapping.name, 1);
  assert.equal(mapping.telegram, 3);
  assert.equal(mapping.whatsapp, 4);
  assert.equal(mapping.draft, 5);
  const links = { 3: { 3: 'https://t.me/flowershop', 4: 'https://wa.me/79991112233' },
    4: { 6: 'https://t.me/bouquet' } };
  const result = preview(rows, mapping, [], links);
  assert.deepEqual(result.map(row => row.row), [4, 5, 6]);
  assert.equal(result[0].values.telegram, 'https://t.me/flowershop');
  assert.equal(result[0].values.whatsapp, 'https://wa.me/79991112233');
  assert.equal(result[1].values.telegram, 'https://t.me/bouquet');
  assert.equal(result[1].values.whatsapp, '');
  assert.equal(result[2].status, 'ready');
  assert.equal(result[2].values.telegram, '');
});

test('does not infer messaging accounts from a phone column', () => {
  const rows = [['Компания', 'Телефон'], ['Тест', '+7 999 111 22 33']];
  const mapping = guess(headersFor(rows));
  assert.equal(mapping.whatsapp, -1);
  const item = preview(rows, mapping, [])[0];
  assert.equal(item.status, 'ready');
  assert.equal(item.values.phone, '+7 999 111 22 33');
  assert.equal(item.values.telegram, '');
  assert.equal(item.values.whatsapp, '');
});
