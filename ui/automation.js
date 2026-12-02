export function setupAutomation({
  $, call, el, button, modal, cancel, selectField, run, notify, getState, refresh, refreshAfterAutomation, openReview
}) {
  let settings = { theme: 'dark', density: 'normal', textSize: 'normal', rotation: 3 };
  let status = { channels: {}, run: null };
  const labels = { telegram: 'Telegram', whatsapp: 'WhatsApp', max: 'MAX' };
  const darkMode = matchMedia('(prefers-color-scheme: dark)');
  const reasons = {
    paused: 'На паузе',
    reopened: 'Очередь сохранена. Нажми «Продолжить».',
    rotation: 'У оставшихся контактов есть реквизиты только для текущего мессенджера.',
    review: 'Проверь исходящее сообщение перед продолжением.',
    complete: 'Очередь обработана',
    finished: 'Очередь завершена'
  };

  function applyAppearance() {
    const root = document.documentElement;
    root.dataset.theme = settings.theme === 'system' ? (darkMode.matches ? 'dark' : 'light') : settings.theme;
    root.dataset.density = settings.density;
    root.dataset.textSize = settings.textSize;
  }

  async function settingsDialog() {
    settings = await call('preferences:get');
    const grid = el('div', null, 'form-grid');
    const fields = [
      ['theme', 'Тема', [['Тёмная', 'dark'], ['Светлая', 'light'], ['Системная', 'system']]],
      ['density', 'Плотность очереди', [['Обычная', 'normal'], ['Компактная', 'compact']]],
      ['textSize', 'Размер текста', [['Мелкий', 'small'], ['Обычный', 'normal'], ['Крупный', 'large']]]
    ];
    function save(patch) {
      settings = { ...settings, ...patch };
      applyAppearance();
      return call('preferences:save', settings);
    }
    for (const [key, title, options] of fields) {
      const [wrapper, input] = selectField(title, options, settings[key]);
      input.setAttribute('aria-label', title);
      input.addEventListener('change', run(() => save({ [key]: input.value })));
      grid.append(wrapper);
    }
    const rotation = el('input');
    rotation.type = 'number';
    rotation.min = 1;
    rotation.max = 100;
    rotation.step = 1;
    rotation.value = settings.rotation;
    const wrapper = el('label', 'Менять мессенджер после N отправок', 'field');
    wrapper.append(rotation);
    rotation.addEventListener('change', run(async () => {
      if (!rotation.checkValidity() || !rotation.value) {
        rotation.value = settings.rotation;
        return notify('Укажи число от 1 до 100.');
      }
      await save({ rotation: Number(rotation.value) });
    }));
    grid.append(wrapper);
    const cli = el('section', null, 'settings-section');
    cli.append(el('h3', 'Codex CLI'), button('Настроить путь к Codex', 'secondary', () => $('terminal-settings').click()));
    modal('Настройки', [grid, cli], [cancel('Готово')]);
  }

  function reviewRows(preview) {
    const list = el('div', null, 'auto-list');
    for (const item of preview.items) {
      const row = el('article', null, 'auto-review-row');
      row.append(el('strong', item.name));
      const recipients = Object.entries(item.targets).map(([channel, label]) => labels[channel] + ' · ' + label);
      row.append(el('small', recipients.join(' / ') || item.reason));
      if (item.draft.trim()) row.append(el('div', item.draft, 'auto-preview-text'));
      list.append(row);
    }
    return list;
  }

  function selectionDialog(test = false) {
    const currentCampaign = getState().campaign;
    const candidates = getState().contacts.filter(contact => contact.status === 'pending' && contact.draft.trim());
    const picker = el('div', null, 'auto-list');
    const checkboxRows = [];
    const tools = el('div', null, 'auto-choices');
    const actualChannels = Object.keys(labels);
    const channelPickers = new Map();
    const order = [...actualChannels];
    function drawOrder() {
      const rows = order.map((channel, index) => {
        let input = channelPickers.get(channel);
        if (!input) {
          input = el('input');
          input.type = test ? 'radio' : 'checkbox';
          input.name = 'automation-channel';
          input.checked = !test || index === 0;
          channelPickers.set(channel, input);
        }
        const label = el('label', null, 'auto-choice');
        label.append(input, el('span', labels[channel]));
        if (!test && order.length > 1) {
          const up = button('Выше ↑', 'quiet', () => {
            [order[index - 1], order[index]] = [order[index], order[index - 1]];
            drawOrder();
          });
          up.disabled = index === 0;
          const row = el('div', null, 'auto-channel-row');
          row.append(label, up);
          return row;
        }
        return label;
      });
      tools.replaceChildren(...rows);
    }
    drawOrder();

    for (const row of candidates) {
      const input = el('input');
      input.type = test ? 'radio' : 'checkbox';
      input.name = 'automation-recipient';
      input.checked = !test;
      const label = el('label', null, 'auto-choice');
      label.append(input, el('span', row.name));
      checkboxRows.push({ id: row.id, input });
      picker.append(label);
    }
    if (!candidates.length) picker.append(el('p', 'В кампании нет контактов с готовым черновиком.'));

    const previewButton = button('Предпросмотр', 'primary', async () => {
      previewButton.disabled = true;
      try {
        const ids = checkboxRows.filter(row => row.input.checked).map(row => row.id);
        const selectedChannels = order.filter(channel => channelPickers.get(channel).checked);
        const preview = await call('auto:preview', { campaignId: currentCampaign.id, ids, selectedChannels, test });
        const total = preview.items.filter(item => item.status === 'pending').length;
        const start = button(test ? 'Отправить тестовое сообщение' : 'Запустить отправку', 'primary', async () => {
          start.disabled = true;
          try {
            await call('auto:start', preview.token);
            $('dialog').close();
          } finally { start.disabled = false; }
        });
        start.disabled = !total;
        const details = [el('p', 'Готово к автоотправке: ' + total + ' · Вручную: ' + (preview.items.length - total))];
        if (selectedChannels.length > 1) {
          details.push(el('p', order.filter(channel => selectedChannels.includes(channel)).map(channel => labels[channel]).join(' → ') +
            ' · Смена после ' + preview.rotation + ' отправок'));
        }
        details.push(reviewRows(preview));
        modal('Предпросмотр отправки', details, [button('Назад', 'secondary', () => selectionDialog(test)), start], undefined, true);
      } finally { previewButton.disabled = false; }
    });
    previewButton.disabled = !candidates.length || !order.length;
    const qualification = Object.keys(labels).map(channel => labels[channel] + ' · ' +
      (status.channels[channel] ? 'тест пройден' : 'тест ещё не пройден')).join(' · ');
    const description = test
      ? 'Будет отправлено одно реальное сообщение. Выбери свой тестовый аккаунт или получателя, который согласился на проверку.'
      : 'Выбери получателей и порядок мессенджеров. MAX ищет контакт по номеру через кнопку «Найти по номеру». ';
    const content = [el('p', description), el('p', qualification), tools];
    if (!test) content.push(button('Проверить мессенджер', 'secondary', () => selectionDialog(true)));
    content.push(el('h3', 'Получатели'), picker);
    modal(test ? 'Проверка мессенджера' : 'Автоотправка', content, [cancel(), previewButton], undefined, true);
  }

  function report() {
    const rows = status.run.items.filter(item => ['manual', 'pending'].includes(item.status));
    const reviews = status.reviews || [];
    const list = el('div', null, 'auto-list');
    const choices = [];
    const seen = new Set();
    if (!rows.length && !reviews.length) list.append(el('p', 'Все выбранные контакты обработаны.'));

    function addRow(item, result, canReview) {
      if (seen.has(item.id)) return;
      seen.add(item.id);
      const row = el('article', null, 'auto-review-row');
      const heading = el('label', null, 'auto-choice');
      const input = el('input');
      input.type = 'checkbox';
      input.disabled = !item.channel || status.busy;
      input.setAttribute('aria-label', 'Выбрать ' + item.name);
      heading.append(input, el('strong', item.name));
      row.append(heading, el('small', [labels[item.channel], result].filter(Boolean).join(' · ')));
      if (canReview) row.append(button('Проверить', 'secondary', () => reconcile(item)));
      choices.push({ item, input });
      list.append(row);
    }
    for (const item of reviews) addRow(item, 'Отправка не подтверждена', true);
    for (const item of rows) addRow(item, item.reason || 'Остался в очереди', false);

    const selectAll = button('Выбрать все', 'secondary', () => {
      const enabled = choices.filter(choice => !choice.input.disabled);
      const check = enabled.some(choice => !choice.input.checked);
      enabled.forEach(choice => { choice.input.checked = check; });
      updateSelection();
    });
    const confirm = button('Отметить отправленными', 'primary', async () => {
      const ids = choices.filter(choice => choice.input.checked).map(choice => choice.item.id);
      confirm.disabled = true;
      try {
        status = await call('auto:resolve-many', ids);
        renderStatus();
        await refreshAfterAutomation(status.run.campaignId);
        report();
      } catch (error) {
        const panel = $('dialog-content');
        panel.querySelector('.form-error')?.remove();
        panel.append(el('p', String(error.message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'form-error'));
      } finally { confirm.disabled = false; }
    });
    function updateSelection() {
      const count = choices.filter(choice => choice.input.checked).length;
      confirm.disabled = !count || status.busy;
      confirm.textContent = count ? 'Отметить отправленными · ' + count : 'Отметить отправленными';
      selectAll.textContent = choices.some(choice => !choice.input.disabled && !choice.input.checked) ? 'Выбрать все' : 'Снять выбор';
    }
    choices.forEach(choice => choice.input.addEventListener('change', updateSelection));
    selectAll.disabled = !choices.some(choice => !choice.input.disabled);
    updateSelection();
    modal('Итоги автоотправки', [
      el('p', 'Выбери контакты, которым ты уже отправил сообщение. Записи с ошибкой открытия чата тоже можно выбрать.'),
      list
    ], [selectAll, cancel('Закрыть'), confirm], undefined, true);
  }

  function reconcile(item) {
    const resolve = async delivered => {
      status = await call('auto:resolve', delivered, item.id);
      renderStatus();
      await refreshAfterAutomation(item.campaignId || status.run.campaignId);
      report();
    };
    modal('Сверка отправки', [
      el('p', [item.name, labels[item.channel], item.recipient].filter(Boolean).join(' · ')),
      el('p', item.draft, 'auto-preview-text'),
      el('p', 'Открой чат и найди новое исходящее сообщение. Только после проверки укажи результат.')
    ], [
      button('Открыть чат', 'secondary', async () => {
        $('dialog').close();
        await openReview(item.campaignId || status.run.campaignId, item.id, item.channel);
      }),
      button('Сообщения нет', 'secondary', () => resolve(false)),
      button('Сообщение отправлено', 'primary', () => resolve(true))
    ]);
  }

  function renderStatus() {
    const active = status.run;
    $('auto-status').hidden = !active;
    $('auto-open').disabled = Boolean(active && active.status !== 'complete');
    if (!active) return;
    const sent = active.items.filter(item => item.status === 'sent').length;
    const manual = active.items.filter(item => item.status === 'manual').length;
    const reviewCount = (status.reviews || []).length;
    const item = active.items.find(item => item.id === active.activeId);
    $('auto-summary').textContent = 'Автоотправка · ' + sent + ' / ' + active.items.length + (manual ? ' · Вручную ' + manual : '') + (reviewCount ? ' · Проверить позже ' + reviewCount : '');
    $('auto-detail').textContent = active.status === 'running'
      ? [labels[active.channels[active.index]], item?.name].filter(Boolean).join(' · ')
      : reasons[active.reason] || active.reason || '';
    const actions = [];
    if (active.status === 'running') {
      actions.push(button('Пауза', 'secondary', () => call('auto:pause')));
    } else if (!status.busy && active.status === 'paused') {
      {
        actions.push(button('Завершить', 'quiet', () => call('auto:finish')));
        const keepChannel = active.reason === 'rotation';
        actions.push(button(keepChannel ? 'Продолжить в текущем канале' : 'Продолжить', 'secondary',
          () => call('auto:resume', keepChannel)));
      }
    } else if (active.status === 'complete') actions.push(button('Итоги', 'quiet', report));
    $('auto-actions').replaceChildren(...actions);
  }

  window.desktop.on('auto:update', next => {
    const previous = status;
    status = next;
    renderStatus();
    const previousSent = previous.run?.items.filter(item => item.status === 'sent').length || 0;
    const nextSent = next.run?.items.filter(item => item.status === 'sent').length || 0;
    if (next.run && (nextSent > previousSent || (previous.busy && !next.busy))) {
      refreshAfterAutomation(next.run.campaignId).catch(() => {});
    }
  });
  $('settings').addEventListener('click', run(settingsDialog));
  $('auto-open').addEventListener('click', run(() => selectionDialog()));
  darkMode.addEventListener('change', applyAppearance);
  Promise.all([call('preferences:get'), call('auto:state')]).then(([saved, initial]) => {
    settings = saved;
    status = initial;
    applyAppearance();
    renderStatus();
  }).catch(error => notify(String(error.message || error)));
}
