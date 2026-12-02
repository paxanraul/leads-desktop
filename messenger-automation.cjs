const { setTimeout: delay } = require('node:timers/promises');
const { telegram, whatsapp } = require('./store.cjs');
const { phone } = require('./phone-target.cjs');
const { chatTarget, services } = require('./links.cjs');

function targetFor(channel, raw) {
  if (channel === 'telegram') {
    const recipient = telegram(raw);
    const identity = recipient.username?.toLowerCase() || recipient.phone;
    if (!identity) return null;
    return { ...recipient, key: (recipient.username ? '@' : '+') + identity, label: raw, url: chatTarget(channel, raw).url };
  }
  if (channel === 'whatsapp') {
    const phone = whatsapp(raw);
    if (!phone) return null;
    return { phone, key: phone, label: raw, url: chatTarget(channel, raw).url };
  }
  if (channel === 'max') {
    const number = phone(raw);
    if (!number) return null;
    return { phone: number, key: number, label: '+' + number, url: chatTarget(channel, '').url };
  }
  return null;
}

// Executed in the messenger's isolated world. Track chat changes during each send.
function inspect({ channel, target, text, previousIds, expectedIdentity, action }) {
  const visible = element => element && element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility !== 'hidden';
  const pick = (root, selector) => [...(root?.querySelectorAll(selector) || [])].filter(visible);
  const one = (root, selector) => {
    const matches = pick(root, selector);
    return matches.length === 1 ? matches[0] : null;
  };
  const norm = value => (value || '').normalize('NFC').replace(/\r\n/g, '\n').replace(/\u00a0/g, ' ').trim();
  // Telegram's rich editor inserts its own paragraph breaks and invisible caret markers.
  const comparable = value => channel === 'telegram'
    ? norm(value).replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim()
    : norm(value);
  const digits = value => value.replace(/\D/g, '');
  if (channel === 'max') {
    const controls = 'button, [role="button"], [role="menuitem"]';
    const caption = node => [node.innerText, node.getAttribute('aria-label'), node.title].map(norm);
    const enabled = node => !node.disabled && node.getAttribute('aria-disabled') !== 'true';
    const exactControl = (scope, pattern) => {
      const results = pick(scope, controls).filter(node => caption(node).some(value => pattern.test(value)));
      return results.length === 1 ? results[0] : null;
    };
    const form = one(document, 'form#findContact');
    const numberField = form && one(form, 'input[autocomplete="tel"], input[type="tel"], input[inputmode="decimal"]');
    const searchField = one(document, 'aside.aside input:is([type="search"], [placeholder*="поиск" i], [placeholder*="найти" i], [placeholder*="search" i], [aria-label*="поиск" i], [aria-label*="найти" i], [aria-label*="search" i])');
    const findByNumber = exactControl(document, /^(найти по номеру(?: телефона)?|find by (?:phone )?number)$/i);

    if (action === 'max-status') {
      const dialog = one(document, 'dialog[open], [role="dialog"]');
      const text = norm(dialog?.innerText);
      return { notFound: /не (?:найден|зарегистрирован)|не удалось найти|пользователь не найден|not found|not registered/i.test(text) };
    }
    if (action === 'max-open') {
      if (numberField) return { mode: 'form' };
      if (searchField) return { mode: 'search' };
      if (findByNumber && enabled(findByNumber)) {
        findByNumber.click();
        return { opening: true };
      }
      const menu = exactControl(document.querySelector('aside.aside'), /^(меню|открыть меню|начать общение|создать|новый чат|menu|open menu|new chat)$/i);
      if (menu && enabled(menu)) {
        menu.click();
        return { opening: true };
      }
      return {};
    }
    if (action === 'max-field') {
      const input = numberField || searchField;
      return input ? { mode: numberField ? 'form' : 'search' } : {};
    }
    if (action === 'max-fill') {
      const input = numberField || searchField;
      if (!input || input.readOnly || input.disabled) return {};
      input.focus();
      input.select();
      return { focused: document.activeElement === input };
    }
    if (action === 'max-submit') {
      const input = numberField || searchField;
      if (!input) return {};
      const entered = digits(input.value);
      let submit = findByNumber;
      if (numberField) {
        const container = form.closest('dialog, [role="dialog"]') || form;
        submit = one(container, 'button[form="findContact"][type="submit"], form#findContact button[type="submit"]');
        const prefix = pick(form, 'button').flatMap(caption).map(value => value.match(/\+(\d{1,3})(?!\d)/)?.[1]).filter(Boolean);
        if (entered !== target.phone && !prefix.some(code => code + entered === target.phone)) return {};
      } else if (entered !== target.phone) {
        return {};
      }
      if (!submit || !enabled(submit)) return {};
      submit.click();
      return { submitted: true };
    }

    const identity = location.pathname.match(/^\/(-?\d+)\/?$/)?.[1];
    if (!identity || form || (expectedIdentity && identity !== expectedIdentity)) return {};
    const main = one(document, 'main');
    const composer = one(main, '[data-testid="composer"]');
    const editor = one(composer, '[contenteditable]:not([contenteditable="false"])[role="textbox"]');
    if (!editor) return {};
    const sendButton = exactControl(composer, /^(отправить(?: сообщение)?|send(?: message)?)$/i);
    const draft = norm(editor.innerText);
    const matchesDraft = draft === norm(text);
    const canSend = Boolean(sendButton && enabled(sendButton));
    const matchingOutgoing = () => pick(main, '.message--isOut [data-message-markup]')
      .filter(node => norm(node.innerText) === norm(text)).length;
    if (action === 'focus' && !draft) {
      editor.focus();
      return { identity, focused: document.activeElement === editor };
    }
    if (action === 'click') {
      if (!matchesDraft || !canSend) return { clicked: false };
      const count = matchingOutgoing();
      sendButton.click();
      return { clicked: true, ids: [count] };
    }
    if (action === 'confirm') return { confirmed: !draft && matchingOutgoing() > previousIds[0] };
    return { identity, draft: Boolean(draft), matchesDraft, canSend };
  }

  const root = document.querySelector(channel === 'telegram' ? '#MiddleColumn' : '#main');
  if (!root) return {};
  let editor, button, identity, messages, messageId, messageText, accepted;

  if (channel === 'telegram') {
    const header = one(root, '.MiddleHeader .chat-info-wrapper');
    const peer = one(header, '[data-peer-id]')?.dataset.peerId;
    const chatId = peer || location.hash.match(/^#(-?[1-9]\d*)(?:[?_]|$)/)?.[1];
    if (/^-\d+$/.test(chatId || '')) return { unsupported: true };
    if (!/^[1-9]\d*$/.test(chatId || '')) return {};
    identity = chatId;
    const field = one(root, '#editable-message-text, #message-input-text[contenteditable]');
    if (action === 'activate-editor' && field?.getAttribute('aria-readonly') === 'true') {
      field.closest('.input-scroller.rich-only-preview')?.click();
      return {};
    }
    editor = field?.isContentEditable && field.getAttribute('aria-disabled') !== 'true' &&
      field.getAttribute('aria-readonly') !== 'true' ? field : null;
    button = one(root, 'button.main-button.send:not(.paid):not(.has-paid-stars):not(.not-ready):not(:disabled)');
    messages = pick(root, '.Message.own[data-message-id]');
    messageId = node => node.dataset.messageId;
    messageText = node => node.querySelector('.text-content');
    accepted = node => node.querySelector('.MessageOutgoingStatus :is(.icon-check, .icon-message-read).Transition_slide-active');
  } else {
    const footer = one(root, 'footer');
    editor = one(footer, '[contenteditable="true"][role="textbox"], [contenteditable="true"][data-lexical-editor="true"]');
    if (!editor) return {};
    const header = one(root, 'header');
    if (!header) return {};
    const title = header.querySelector('[title]')?.title || header.innerText;
    identity = title || editor.getAttribute('aria-label');
    if (!identity) return {};
    const sendIcon = one(footer, '[data-icon="send"], [data-icon="wds-ic-send-filled"]');
    button = sendIcon?.closest('button:not(:disabled), [role="button"]:not([aria-disabled="true"])') ||
      one(footer, 'button:is([aria-label="Send"], [aria-label="Отправить"]):not(:disabled)');
    messages = pick(root, '[data-id^="true_"]');
    messageId = node => node.dataset.id;
    messageText = node => node.querySelector('[data-pre-plain-text] .selectable-text, .selectable-text.copyable-text');
    accepted = node => node.querySelector('[data-icon="msg-check"], [data-icon="msg-dblcheck"], [data-icon="msg-dblcheck-ack"], [aria-label="Sent"], [aria-label="Delivered"], [aria-label="Read"]');
  }
  if (expectedIdentity && identity !== expectedIdentity) return {};
  const sameText = element => {
    if (!element) return false;
    const shown = comparable(element.innerText);
    if (shown === comparable(text)) return true;
    const meta = element.querySelector('.MessageMeta');
    const suffix = comparable(meta?.innerText);
    return Boolean(suffix) && shown.endsWith(suffix) && comparable(shown.slice(0, -suffix.length)) === comparable(text);
  };
  const ids = messages.map(messageId);
  if (action === 'confirm') {
    return { confirmed: messages.some(node => !previousIds.includes(messageId(node)) && accepted(node) && sameText(messageText(node))) };
  }
  if (!editor) return {};
  const draft = comparable(editor.innerText);
  const matchesDraft = draft === comparable(text);
  if (action === 'focus' && !draft) {
    editor.focus();
    return { identity, focused: document.activeElement === editor };
  }
  if (action === 'click') {
    if (!matchesDraft || !button || button.getAttribute('aria-disabled') === 'true') return { clicked: false };
    button.click();
    return { clicked: true, ids };
  }
  return { identity, draft: Boolean(draft), matchesDraft, canSend: Boolean(button) };
}

async function sendThroughMessenger(openView, { channel, target, text, signal, arm }) {
  const manual = reason => ({ status: 'manual', reason });
  const pause = reason => ({ status: 'pause', reason });
  const uncertain = { status: 'review', reason: 'Сверь чат: мессенджер не подтвердил новое исходящее сообщение.' };
  const wc = openView(channel);

  const onAllowedOrigin = () => {
    try { return !wc.isDestroyed() && services[channel].origins.includes(new URL(wc.getURL()).origin); }
    catch { return false; }
  };

  const read = (action, previousIds = [], expectedIdentity) => {
    if (!onAllowedOrigin()) return Promise.resolve({});
    const data = { channel, target, text, previousIds, expectedIdentity, action };
    return wc.executeJavaScriptInIsolatedWorld(999, [{ code: `(${inspect})(${JSON.stringify(data)})` }]);
  };
  async function waitFor(check, timeout, stopOnPause = true) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (wc.isDestroyed() || (stopOnPause && signal.aborted)) break;
      const found = await check();
      if (found) return found;
      await delay(250);
    }
    return null;
  }

  try {
    let timer;
    try {
      const loadTarget = async () => {
        // Start each attempt with a fresh page so that a previous chat cannot be reused.
        await wc.loadURL('about:blank');
        if (!signal.aborted) await wc.loadURL(target.url);
      };
      await Promise.race([
        loadTarget(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('load timeout')), 18000); })
      ]);
    } finally { clearTimeout(timer); }
  } catch {
    return pause('Вкладка не загрузилась. Проверь соединение и вход.');
  }
  const stopped = () => signal.aborted ? pause('Отправка приостановлена') : null;
  let maxOriginPath;
  if (channel === 'max') {
    const open = await waitFor(async () => {
      const result = await read('max-open');
      return result.mode || result.opening;
    }, 12000);
    if (!open) return stopped() || manual('MAX: не удалось открыть поиск по номеру. Открой вкладку MAX и проверь доступность поиска.');
    const field = await waitFor(async () => {
      const result = await read('max-field');
      if (result.mode) return result;
      await read('max-open');
      return null;
    }, 5000);
    if (!field) return stopped() || manual('MAX: не появилось поле для номера.');
    const focus = await read('max-fill');
    if (!focus.focused || signal.aborted) return stopped() || manual('MAX: не удалось выбрать поле номера.');
    await wc.insertText('+' + target.phone);
    maxOriginPath = new URL(wc.getURL()).pathname;
    const submitted = await waitFor(async () => (await read('max-submit')).submitted, 6000);
    if (!submitted) return stopped() || manual('MAX: не удалось отправить номер на поиск.');
  }

  const chat = await waitFor(async () => {
    if (channel === 'max') {
      if ((await read('max-status')).notFound) return { notFound: true };
      if (new URL(wc.getURL()).pathname === maxOriginPath) return null;
    }
    const result = await read('state');
    if (result.identity || result.unsupported) return result;
    if (channel === 'telegram') await read('activate-editor');
    return null;
  }, 12000);
  if (signal.aborted) return pause('Отправка приостановлена');
  if (chat?.notFound) return { status: 'manual', notFound: true, reason: 'MAX: пользователь по номеру не найден' };
  if (chat?.unsupported) return manual('Telegram: ссылка ведёт в канал или группу. Для автоотправки нужен личный чат.');
  if (!chat) return manual(channel === 'max'
    ? 'MAX: поиск по номеру не открыл личный чат с полем ввода.'
    : services[channel].title + ': не открылся личный чат с полем ввода.');
  if (chat.draft && !chat.matchesDraft) return manual('В мессенджере уже есть другой черновик');

  if (!chat.matchesDraft) {
    const editor = await read('focus', [], chat.identity);
    if (!editor.focused || signal.aborted) return pause('Поле ввода изменилось');
    await wc.insertText(text);
  }
  let lastState;
  const ready = await waitFor(async () => {
    const result = lastState = await read('state');
    return result.identity === chat.identity && result.matchesDraft && result.canSend;
  }, 4000);
  if (!ready) {
    if (signal.aborted) return pause('Отправка приостановлена');
    if (lastState?.identity !== chat.identity) return manual('Изменился открытый чат или закрылось поле ввода');
    if (!lastState.matchesDraft) return manual('Текст в поле ввода отличается от черновика');
    return manual('Кнопка отправки недоступна');
  }
  if (!arm()) return pause('Отправка приостановлена');

  const clicked = await read('click', [], chat.identity);
  if (!clicked.clicked) return manual('Перед отправкой изменился чат или черновик');
  const confirmed = await waitFor(async () => (await read('confirm', clicked.ids, chat.identity)).confirmed, 20000, false);
  return confirmed ? { status: 'sent' } : uncertain;
}

module.exports = { targetFor, sendThroughMessenger, inspect };
