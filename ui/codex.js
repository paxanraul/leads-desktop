import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';

export function setupCodex({
  $, call, contact, getState, getModalEpoch, field, button, submitButton, el, formError,
  modal, refresh, notify, cancel, positionWeb, message, run
}) {
  function generationDialog() {
    const row = contact();
    const [sector, sectorInput] = field('Сфера', row.sector, { required: true, placeholder: 'Например, цветочные магазины' });
    const [offer, offerInput] = field('Твоё предложение', getState().campaign.offer, { multiline: true, placeholder: 'Что получит клиент' });
    const [source, sourceInput] = field('Исходный текст', getState().campaign.base || row.draft, { multiline: true });
    const [result, resultInput] = field('Результат', '', { multiline: true });
    result.hidden = true;
    const stop = button('Отменить генерацию', 'quiet', () => call('codex:cancel'));
    stop.hidden = true;
    const start = submitButton('Сгенерировать');
    const applyContact = button('В эту карточку', 'secondary', () => apply(false));
    const applySector = button('Ко всей сфере', 'primary', () => apply(true));
    applyContact.hidden = applySector.hidden = true;
    const hint = el('p', 'После генерации текст можно отредактировать и применить к карточке или ко всей сфере.');
    async function apply(all) {
      const value = resultInput.value;
      if (!value.trim()) return;
      const count = all
        ? await call('contact:apply', { campaignId: getState().campaign.id, sector: sectorInput.value, text: value })
        : (await call('contact:draft', row.id, value), 1);
      if (!count) {
        formError('В кампании нет черновиков с такой сферой. Можно применить текст к этой карточке.');
        return;
      }
      $('dialog').close();
      await refresh();
      notify('Обновлено черновиков: ' + count);
    }

    modal('Сгенерировать под сферу', [hint, sector, offer, source, result], [cancel(), stop, start, applyContact, applySector], async () => {
      $('dialog-content').querySelector('.form-error')?.remove();
      const epoch = getModalEpoch();
      start.disabled = true;
      start.textContent = 'Генерация…';
      stop.hidden = false;
      sectorInput.disabled = offerInput.disabled = sourceInput.disabled = true;
      try {
        const text = await call('codex:generate', { sector: sectorInput.value, offer: offerInput.value, source: sourceInput.value });
        if (epoch !== getModalEpoch() || !$('dialog').open) return;
        resultInput.value = text;
        result.hidden = false;
        start.hidden = true;
        applyContact.hidden = applySector.hidden = false;
        resultInput.focus();
      } catch (error) {
        if (epoch === getModalEpoch() && $('dialog').open) formError(error);
        sectorInput.disabled = offerInput.disabled = sourceInput.disabled = false;
      } finally {
        start.disabled = false;
        start.textContent = 'Сгенерировать';
        stop.hidden = true;
      }
    });
    $('dialog').addEventListener('close', () => {
      if (start.disabled) call('codex:cancel').catch(() => {});
    }, { once: true });
  }

  function settingsDialog() {
    const inline = el('div', null, 'form-inline');
    const [label, input] = field('Исполняемый файл Codex CLI', getState().codexPath, { placeholder: 'Найти Codex автоматически' });
    inline.append(label, button('Выбрать файл', 'secondary', async () => {
      const path = await call('codex:choose');
      if (path) input.value = path;
    }));
    modal('Настройки Codex', [
      el('p', 'Используется установленный Codex CLI и его текущий вход. Оставь поле пустым для автоматического поиска.'),
      inline
    ], [cancel(), submitButton('Сохранить')], async () => {
      await call('codex:path', input.value.trim());
      getState().codexPath = input.value.trim();
      $('dialog').close();
    });
  }

  let terminal, fit, running = false, started = false;
  function terminalTheme() {
    const tokens = getComputedStyle(document.documentElement);
    const background = tokens.getPropertyValue('--terminal-bg').trim();
    const foreground = tokens.getPropertyValue('--text').trim();
    return { background, foreground, cursor: foreground };
  }
  new MutationObserver(() => {
    if (terminal) terminal.options.theme = terminalTheme();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  function initTerminal() {
    if (terminal) return;
    terminal = new Terminal({
      fontFamily: 'Menlo, Monaco, monospace', fontSize: 12, cursorBlink: true, scrollback: 3000,
      theme: terminalTheme()
    });
    fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open($('terminal'));
    terminal.onData(input => { if (running) call('terminal:input', input).catch(() => {}); });
    terminal.onResize(({ cols, rows }) => { if (running) call('terminal:resize', cols, rows).catch(() => {}); });
  }

  function updateTerminal() {
    const expanded = !$('terminal-body').hidden;
    $('terminal-start-actions').hidden = !expanded || running;
    $('terminal-resume').hidden = !expanded || running;
    $('paste-context').hidden = !expanded || !running;
    $('terminal-grip').hidden = !expanded;
    $('terminal-toggle').setAttribute('aria-expanded', expanded);
    if (expanded) fit?.fit();
    positionWeb();
  }

  async function startTerminal(resume = false) {
    if (running) return;
    initTerminal();
    fit.fit();
    terminal.reset();
    running = true;
    $('terminal-state').hidden = false;
    $('terminal-state').textContent = 'Запуск…';
    updateTerminal();
    try {
      await call('terminal:start', resume, terminal.cols, terminal.rows);
      started = true;
      $('terminal-state').textContent = 'Сессия открыта';
      terminal.focus();
    } catch (error) {
      running = false;
      $('terminal-state').textContent = 'Не удалось запустить';
      updateTerminal();
      notify(message(error));
    }
  }

  async function toggleTerminal() {
    $('terminal-body').hidden = !$('terminal-body').hidden;
    if (!$('terminal-body').hidden) {
      initTerminal();
      if (!started && !running) await startTerminal();
      if (running) terminal.focus();
    }
    updateTerminal();
  }

  function pasteContext() {
    const row = contact();
    const parts = [
      'Помоги подготовить русскоязычное первое сообщение. Предложи текст по следующим данным.',
      ['Кампания', getState().campaign.name], ['Что предлагаю', getState().campaign.offer], ['Компания', row?.name],
      ['Сфера', row?.sector], ['Сведения', row?.notes], ['Текущий черновик', row?.draft]
    ].map(part => Array.isArray(part) ? (part[1] ? part[0] + ' — ' + part[1] : '') : part).filter(Boolean);
    const text = parts.join(' | ').replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').slice(0, 10000);
    terminal.paste(text);
    terminal.focus();
    $('terminal-state').textContent = 'Контекст вставлен';
  }

  $('terminal-grip').addEventListener('pointerdown', event => {
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const y = event.clientY;
    const height = $('terminal-body').getBoundingClientRect().height;
    handle.onpointermove = move => {
      const next = Math.max(130, Math.min(window.innerHeight * .38, height + y - move.clientY));
      $('terminal-body').style.setProperty('--terminal-height', next + 'px');
    };
    handle.onlostpointercapture = () => { handle.onpointermove = null; };
  });

  window.desktop.on('terminal:data', data => terminal?.write(data));
  window.desktop.on('terminal:exit', code => {
    running = false;
    $('terminal-state').textContent = code === 0 ? 'Сессия завершена' : 'Codex завершился с кодом ' + code;
    updateTerminal();
  });

  const codexActions = {
    'terminal-settings': settingsDialog, generate: generationDialog,
    'terminal-toggle': toggleTerminal, 'terminal-start': () => startTerminal(),
    'terminal-resume': () => startTerminal(true), 'paste-context': pasteContext
  };
  for (const [id, action] of Object.entries(codexActions)) $(id).addEventListener('click', run(action));
  const observe = new ResizeObserver(() => {
    if (!$('terminal-body').hidden) fit?.fit();
  });
  observe.observe($('terminal'));
}
