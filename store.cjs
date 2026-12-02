const { DatabaseSync } = require('node:sqlite');
const { parse } = require('csv-parse/sync');

const channels = ['telegram', 'whatsapp', 'max', 'vk'];
const fields = ['name', 'sector', ...channels, 'notes', 'draft', 'phone'];
const clean = value => String(value ?? '').trim();
const normal = value => clean(value).toLocaleLowerCase('ru').replace(/\s+/g, ' ');

const { phone } = require('./phone-target.cjs');

function telegram(value) {
  const raw = clean(value);
  let candidate = raw;
  if (/^(?:https?:\/\/)?(?:t\.me|telegram\.me)\//i.test(raw)) {
    candidate = raw.replace(/^(?:https?:\/\/)?(?:t\.me|telegram\.me)\//i, '').split(/[/?#]/)[0];
  }
  const digits = phone(candidate);
  if (digits) return { phone: digits };
  const username = candidate.replace(/^@/, '');
  return /^[a-z][a-z0-9_]{3,31}$/i.test(username) ? { username } : {};
}

function whatsapp(value) {
  const raw = clean(value);
  const match = raw.match(/^(?:https?:\/\/)?wa\.me\/(\d+)(?:[/?#]|$)/i);
  if (match) return phone(match[1]);
  try {
    const url = new URL(raw);
    if (['https://api.whatsapp.com', 'https://web.whatsapp.com'].includes(url.origin)) {
      return phone(url.searchParams.get('phone'));
    }
  } catch {}
  return phone(raw);
}

function maxLink(value) {
  const raw = clean(value);
  try {
    const url = new URL(/^(?:web\.)?max\.ru\//i.test(raw) ? 'https://' + raw : raw);
    if (!['https://max.ru', 'https://web.max.ru'].includes(url.origin)) return '';
    if (url.username || url.password) return '';
    return url.href;
  } catch {
    return '';
  }
}

const vkPages = ['https://vk.com', 'https://m.vk.com', 'https://vk.ru', 'https://m.vk.ru'];

function vkLink(value) {
  const raw = clean(value);
  let url;
  try {
    url = new URL(/^(?:m\.)?vk\.(?:com|ru)\//i.test(raw) ? 'https://' + raw : raw);
  } catch {
    return null;
  }
  if (!vkPages.includes(url.origin) || url.username || url.password) return null;

  const path = url.pathname.replace(/\/$/, '');
  const selection = url.searchParams.get('sel');
  const peer = url.searchParams.get('peer');
  const conversation = path.match(/^\/im\/convo\/(-?\d+)$/i);
  const isPeer = value => /^-?\d+$/.test(value || '');
  if (path === '/im' && /^c?-?\d+$/.test(selection || '')) {
    return { url: 'https://vk.com/im?sel=' + selection, profile: false, key: selection };
  }
  if (conversation) return { url: 'https://vk.com' + path, profile: false, key: conversation[1] };
  if (path === '/mail' && url.searchParams.get('act') === 'show' && isPeer(peer)) {
    return { url: 'https://vk.com/im?sel=' + peer, profile: false, key: peer };
  }
  const profile = path.match(/^\/([a-z0-9_][a-z0-9_.-]*)$/i);
  if (!profile || /^(?:im|mail|login|join|feed|settings)$/i.test(profile[1])) return null;
  const name = profile[1].toLowerCase();
  const id = name.match(/^id(\d+)$/);
  return { url: 'https://vk.com/' + name, profile: true, key: id ? id[1] : name };
}

function identityKeys(row) {
  const tg = telegram(row.telegram);
  const wa = whatsapp(row.whatsapp);
  const max = maxLink(row.max);
  const maxKey = max ? new URL(max).origin + new URL(max).pathname : phone(row.max);
  const vk = vkLink(row.vk);
  const keys = [
    tg.phone || tg.username ? 'tg:' + (tg.phone || tg.username.toLowerCase()) : normal(row.telegram) ? 'tg:' + normal(row.telegram) : '',
    wa ? 'wa:' + wa : normal(row.whatsapp) ? 'wa:' + normal(row.whatsapp) : '',
    maxKey ? 'max:' + maxKey : normal(row.max) ? 'max:' + normal(row.max) : '',
    vk ? 'vk:' + vk.key : normal(row.vk) ? 'vk:' + normal(row.vk) : ''
  ].filter(Boolean);
  return keys.length ? keys : ['name:' + normal(row.name)];
}

function contactValues(data) {
  return Object.fromEntries(fields.map(key => [
    key, key === 'draft' ? String(data[key] ?? '') : clean(data[key])
  ]));
}

function headerIndex(rows) {
  let bestIndex = 0;
  let bestScore = 0;
  for (let index = 0; index < Math.min(rows.length, 30); index++) {
    const row = rows[index] || [];
    const mapping = guess(row.map(clean));
    const recognized = fields.filter(field => mapping[field] >= 0).length;
    const score = recognized + (mapping.name >= 0 ? 2 : 0);
    if (recognized >= 2 && score > bestScore) {
      bestIndex = index;
      bestScore = score;
    }
  }
  return bestIndex;
}

function headersFor(rows) {
  return (rows[headerIndex(rows)] || []).map((value, index) => clean(value) || 'Колонка ' + (index + 1));
}

function guess(headers) {
  const patterns = {
    name: [/^(компания|название|организация|клиент|контакт|name|company)$/, /название|компания/],
    sector: [/^(сфера|ниша|отрасль|категория|sector)$/, /сфера|ниша/],
    phone: [/^(телефон|номер телефона|phone|phone number)$/, /телефон/],
    telegram: [/^telegram$|^телеграм$|^tg$/, /телеграм|telegram/],
    whatsapp: [/^whatsapp$|^ватсап$|^wa$/, /whats.?app|ватсап/],
    max: [/^max$|^макс$/, /\bmax\b|макс/],
    vk: [/^(вк|вконтакте|vk)$/, /вконтакте|\bvk\b|(?:^|\s)вк(?:\s|$)/],
    notes: [/^(заметка|заметки|комментарий|notes)$/, /заметк|комментарий/],
    draft: [/^(черновик|сообщение|текст|message|draft)$/, /сообщени|текст.*отправ|готовый текст/]
  };
  return Object.fromEntries(fields.map(key => {
    for (const test of patterns[key]) {
      const match = headers.findIndex(header => test.test(normal(header)));
      if (match >= 0) return [key, match];
    }
    return [key, -1];
  }));
}

function preview(rows, mapping, existing, hyperlinks = {}) {
  const seen = new Set(existing.flatMap(identityKeys));
  const headers = headersFor(rows);
  const valid = {
    telegram: value => Boolean(telegram(value).phone || telegram(value).username),
    whatsapp: value => Boolean(whatsapp(value)),
    max: value => Boolean(maxLink(value) || phone(value)),
    vk: value => Boolean(vkLink(value))
  };
  const results = [];
  const start = headerIndex(rows) + 1;
  for (const [index, raw] of rows.slice(start).entries()) {
    if (!raw.some(value => clean(value))) continue;
    const values = contactValues(Object.fromEntries(fields.map(key => [
      key, Number.isInteger(mapping[key]) && mapping[key] >= 0 ? raw[mapping[key]] : ''
    ])));
    for (const channel of channels) {
      const column = mapping[channel];
      if (!Number.isInteger(column) || column < 0) continue;
      const additional = headers.map((header, number) => {
        const key = normal(header);
        const pattern = { telegram: /^(telegram|телеграм|tg)\s*[2-9]$/, whatsapp: /^(whatsapp|ватсап|wa)\s*[2-9]$/, max: /^(max|макс)\s*[2-9]$/, vk: /^(vk|вк|вконтакте)\s*[2-9]$/ }[channel];
        return pattern.test(key) ? number : -1;
      }).filter(number => number >= 0);
      const candidates = [column, ...additional].map(number =>
        hyperlinks[index + start]?.[number] || raw[number]
      );
      const placeholders = /^(telegram|телеграм|tg|whatsapp|ватсап|wa|max|макс|vk|вк|вконтакте|нет|не найден|открыть)$/i;
      values[channel] = candidates.map(clean).find(value => !placeholders.test(value) && valid[channel](value)) || '';
    }
    if (!values.max) {
      for (const target of Object.values(hyperlinks[index + start] || {})) {
        if (maxLink(target)) { values.max = target; break; }
      }
    }
    const keys = identityKeys(values);
    let status = 'ready';
    if (!values.name) status = 'noName';
    else if (!channels.some(key => values[key]) && !values.phone) status = 'noContact';
    else if (keys.some(key => seen.has(key))) status = 'duplicate';
    if (status === 'ready') keys.forEach(key => seen.add(key));
    results.push({ row: index + start + 1, values, status });
  }
  return results;
}

function parseCsv(buffer) {
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  let input;
  try { input = utf8.decode(buffer); }
  catch { input = new TextDecoder('windows-1251').decode(buffer); }
  const [lines] = input.trimStart().split(/\r?\n/, 1);
  const firstLine = lines.replace(/"(?:[^"]|"")*"/g, '');
  const delimiters = [';', ',', '\t'];
  const delimiter = delimiters.sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  return parse(input, { bom: true, delimiter, relax_column_count: true, skip_empty_lines: true });
}

function createStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS campaigns (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      offer TEXT NOT NULL DEFAULT '',
      base TEXT NOT NULL DEFAULT '',
      selected_id INTEGER
    );
    CREATE TABLE IF NOT EXISTS contacts (
      id INTEGER PRIMARY KEY,
      campaign_id INTEGER NOT NULL REFERENCES campaigns(id),
      name TEXT NOT NULL,
      sector TEXT NOT NULL DEFAULT '',
      telegram TEXT NOT NULL DEFAULT '',
      whatsapp TEXT NOT NULL DEFAULT '',
      max TEXT NOT NULL DEFAULT '',
      vk TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      draft TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      channel TEXT,
      sent_at TEXT
    );
    CREATE INDEX IF NOT EXISTS contacts_campaign ON contacts(campaign_id, id);
    CREATE TABLE IF NOT EXISTS history (
      id INTEGER PRIMARY KEY,
      contact_id INTEGER NOT NULL REFERENCES contacts(id),
      status TEXT NOT NULL,
      channel TEXT,
      marked_at TEXT NOT NULL,
      delivery TEXT
    );
    CREATE INDEX IF NOT EXISTS history_contact ON history(contact_id, id);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  if (!db.prepare("PRAGMA table_info('contacts')").all().some(column => column.name === 'vk')) {
    db.exec("ALTER TABLE contacts ADD COLUMN vk TEXT NOT NULL DEFAULT ''");
  }
  if (!db.prepare("PRAGMA table_info('contacts')").all().some(column => column.name === 'phone')) {
    db.exec("ALTER TABLE contacts ADD COLUMN phone TEXT NOT NULL DEFAULT ''");
  }
  if (!db.prepare("PRAGMA table_info('history')").all().some(column => column.name === 'delivery')) {
    db.exec('ALTER TABLE history ADD COLUMN delivery TEXT');
  }
  if (!db.prepare('SELECT 1 FROM campaigns LIMIT 1').get()) {
    db.prepare('INSERT INTO campaigns (name) VALUES (?)').run('Новая кампания');
  }
  const campaign = id => db.prepare('SELECT * FROM campaigns WHERE id=?').get(id);
  const contacts = id => db.prepare(`
    SELECT contacts.*, (SELECT delivery FROM history WHERE contact_id=contacts.id ORDER BY id DESC LIMIT 1) AS delivery
    FROM contacts WHERE campaign_id=? ORDER BY id
  `).all(id);
  const contact = id => db.prepare('SELECT * FROM contacts WHERE id=?').get(id);
  const insert = db.prepare(`INSERT INTO contacts (campaign_id, ${fields.join(', ')}) VALUES (?, ${fields.map(() => '?').join(', ')})`);
  const setting = key => db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value;
  const setSetting = (key, value) => db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function writeMark(id, status, channel) {
    if (status === 'sent' && !channels.includes(channel)) throw new Error('Выбери мессенджер.');
    if (!['sent', 'pending', 'skipped'].includes(status)) throw new Error('Неизвестный статус.');
    if (!contact(id) || contact(id).status === status) return false;
    const time = new Date().toISOString();
    const sentChannel = status === 'sent' ? channel : null;
    db.prepare('UPDATE contacts SET status=?, channel=?, sent_at=? WHERE id=?')
      .run(status, sentChannel, sentChannel ? time : null, id);
    db.prepare('INSERT INTO history (contact_id,status,channel,marked_at) VALUES (?,?,?,?)')
      .run(id, status, sentChannel, time);
    return true;
  }
  return {
    close: () => db.close(),
    setting,
    setSetting,
    campaign,
    contacts,
    contact,
    history: id => db.prepare('SELECT status,channel,marked_at,delivery FROM history WHERE contact_id=? ORDER BY id DESC').all(id),
    state(id) {
      const campaigns = db.prepare('SELECT id,name FROM campaigns ORDER BY id DESC').all();
      const active = campaign(id || Number(setting('campaign')) || campaigns[0].id) || campaign(campaigns[0].id);
      setSetting('campaign', active.id);
      return { campaigns, campaign: active, contacts: contacts(active.id), codexPath: setting('codexPath') || '' };
    },
    saveCampaign(data) {
      const name = clean(data.name);
      if (!name) throw new Error('Введи название кампании.');
      if (!data.id) return Number(db.prepare('INSERT INTO campaigns (name, offer, base) VALUES (?,?,?)')
        .run(name, String(data.offer ?? ''), String(data.base ?? '')).lastInsertRowid);
      db.prepare('UPDATE campaigns SET name=?, offer=?, base=? WHERE id=?')
        .run(name, String(data.offer ?? ''), String(data.base ?? ''), data.id);
      return data.id;
    },
    select(id, selectedId) {
      db.prepare('UPDATE campaigns SET selected_id=? WHERE id=?').run(selectedId || null, id);
    },
    saveContact(campaignId, data) {
      const values = contactValues(data);
      if (!values.name) throw new Error('Введи название компании или имя.');
      const columns = fields.map(key => values[key]);
      if (!data.id) return Number(insert.run(campaignId, ...columns).lastInsertRowid);
      db.prepare(`UPDATE contacts SET ${fields.map(key => key + '=?').join(', ')} WHERE id=? AND campaign_id=?`).run(...columns, data.id, campaignId);
      return data.id;
    },
    draft(id, draft) {
      db.prepare("UPDATE contacts SET draft=? WHERE id=? AND status <> 'sent'").run(draft, id);
    },
    import(campaignId, rows, mapping, hyperlinks) {
      return transaction(() => {
        const ready = preview(rows, mapping, contacts(campaignId), hyperlinks).filter(row => row.status === 'ready');
        for (const { values } of ready) insert.run(campaignId, ...fields.map(key => values[key]));
        return ready.length;
      });
    },
    apply({ campaignId, text, sector }) {
      if (sector == null) {
        return db.prepare("UPDATE contacts SET draft=? WHERE campaign_id=? AND status <> 'sent'").run(text, campaignId).changes;
      }
      const target = normal(sector);
      return transaction(() => {
        const update = db.prepare('UPDATE contacts SET draft=? WHERE id=?');
        const affected = contacts(campaignId).filter(row => row.status !== 'sent' && normal(row.sector) === target);
        for (const row of affected) update.run(text, row.id);
        return affected.length;
      });
    },
    mark(id, status, channel) {
      transaction(() => writeMark(id, status, channel));
    },
    saveAutomation(key, run, sent, reviews) {
      transaction(() => {
        for (const entry of (Array.isArray(sent) ? sent : sent ? [sent] : [])) {
          if (writeMark(entry.id, 'sent', entry.channel)) db.prepare('UPDATE history SET delivery=? WHERE id = (SELECT max(id) FROM history WHERE contact_id=?)')
            .run(entry.reconciled ? 'reconciled' : 'auto', entry.id);
          if (entry.verify) setSetting('automation.verified.' + entry.channel, 'yes');
        }
        setSetting(key, JSON.stringify(run));
        if (reviews) setSetting(reviews.key, JSON.stringify(reviews.value));
      });
    }
  };
}

module.exports = { createStore, fields, phone, telegram, whatsapp, maxLink, vkLink, vkPages, guess, headerIndex, headersFor, preview, parseCsv };
