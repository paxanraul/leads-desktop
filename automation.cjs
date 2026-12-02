const { targetValue, candidates } = require('./phone-target.cjs');
const { randomUUID } = require('node:crypto');

const defaults = { theme: 'dark', density: 'normal', textSize: 'normal', rotation: 3 };
const runKey = 'automation.run';

function preferences(store, input) {
  if (input === undefined) {
    try { input = JSON.parse(store.setting('preferences') || '{}'); }
    catch { input = {}; }
  }
  const choice = (key, values) => values.includes(input?.[key]) ? input[key] : defaults[key];
  const rotation = Number(input?.rotation);
  return {
    theme: choice('theme', ['dark', 'light', 'system']),
    density: choice('density', ['normal', 'compact']),
    textSize: choice('textSize', ['small', 'normal', 'large']),
    rotation: Number.isInteger(rotation) && rotation >= 1 && rotation <= 100 ? rotation : defaults.rotation
  };
}

function nextItem(run) {
  const itemAt = index => run.items.find(item => item.status === 'pending' && item.targets[run.channels[index]]);
  const { index, channels, count, rotation } = run;
  if (channels.length === 1 || count < rotation) {
    const item = itemAt(index);
    if (item) return { index, item };
  }
  for (let offset = 1; offset < channels.length; offset++) {
    const next = (index + offset) % channels.length;
    const item = itemAt(next);
    if (item) return { index: next, item };
  }
  if (itemAt(index)) return { reason: 'rotation' };
  return { reason: 'complete' };
}

function createAutomation({ store, targetFor, send, emit, channels }) {
  let run;
  let pendingPreview;
  let controller;
  let task;
  let shuttingDown = false;
  try { run = JSON.parse(store.setting(runKey) || 'null'); } catch {}
  const reviewKey = 'automation.pendingReviews';
  let reviews;
  try { reviews = JSON.parse(store.setting(reviewKey) || '[]'); } catch { reviews = []; }
  if (!Array.isArray(reviews)) reviews = [];
  if (run?.items) {
    for (const item of run.items.filter(item => item.status === 'review')) {
      if (!reviews.some(review => review.id === item.id)) {
        reviews.push({ ...item, campaignId: run.campaignId });
      }
    }
    if (run.status === 'running' || run.reason === 'review') {
      run.status = 'paused';
      run.reason = 'reopened';
      run.activeId = null;
    }
    store.saveAutomation(runKey, run, undefined, { key: reviewKey, value: reviews });
  }

  const verified = channel => store.setting('automation.verified.' + channel) === 'yes';

  function state() {
    return {
      busy: Boolean(task),
      reviews: reviews.map(({ targets, ...item }) => ({
        ...item, recipient: targets?.[item.channel]?.label
      })),
      channels: Object.fromEntries(channels.map(channel => [channel, verified(channel)])),
      run: run ? { ...run, items: run.items.map(({ draft, targets, ...item }) => (
        item.status === 'review' ? { ...item, draft, recipient: targets[item.channel]?.label } : item
      )) } : null
    };
  }

  function save(sent) {
    if (shuttingDown) return;
    store.saveAutomation(runKey, run, sent);
    emit(state());
  }

  function preview({ campaignId, ids, selectedChannels, test = false }) {
    pendingPreview = undefined;
    if (task || (run && run.status !== 'complete')) throw new Error('Сначала заверши или продолжи текущую очередь.');
    if (!store.campaign(campaignId) || !Array.isArray(ids) || !Array.isArray(selectedChannels)) {
      throw new Error('Выбери кампанию, контакты и мессенджеры.');
    }
    const selected = [...new Set(selectedChannels)].filter(channel => channels.includes(channel));
    if (!selected.length || (test && (selected.length !== 1 || ids.length !== 1))) {
      throw new Error(test ? 'Выбери один тестовый контакт и один мессенджер.' : 'Выбери мессенджеры.');
    }
    const idsSet = new Set(ids);
    const items = store.contacts(campaignId).filter(row => idsSet.has(row.id) && row.status === 'pending' && !reviews.some(review => review.id === row.id)).map(row => {
      const targets = {};
      for (const channel of selected) {
        const numbers = candidates(row, channel);
        const values = numbers.length ? numbers : [targetValue(row, channel)];
        const choices = values.map(value => targetFor(channel, value)).filter(Boolean);
        if (choices.length) targets[channel] = { ...choices[0], alternatives: choices.slice(1) };
      }
      const status = row.draft.trim() && Object.keys(targets).length ? 'pending' : 'manual';
      return {
        id: row.id, name: row.name, draft: row.draft, targets, status,
        reason: status === 'manual' ? (!row.draft.trim() ? 'Пустой черновик' : 'Нет подходящего адреса или однозначного номера для выбранных мессенджеров') : null
      };
    });
    const token = randomUUID();
    const rotation = preferences(store).rotation;
    pendingPreview = { token, campaignId, channels: selected, rotation, items, test: Boolean(test) };
    return { token, rotation, items: items.map(item => ({
      ...item, targets: Object.fromEntries(Object.entries(item.targets).map(([key, target]) => [key, (target.label + (target.alternatives?.length ? ' (ещё номеров: ' + target.alternatives.length + ')' : ''))]))
    })) };
  }

  function finishItem(item, channel) {
    const settled = structuredClone(run);
    const settledItem = settled.items.find(candidate => candidate.id === item.id);
    Object.assign(settledItem, { status: 'sent', reason: null, channel });
    settled.count++;
    settled.activeId = null;
    store.saveAutomation(runKey, settled, { id: item.id, channel, verify: run.test });
    run = settled;
    emit(state());
  }

  async function process(signal) {
    while (run.status === 'running' && !signal.aborted) {
      const next = nextItem(run);
      if (!next.item) {
        run.status = next.reason === 'complete' ? 'complete' : 'paused';
        run.reason = next.reason;
        save();
        return;
      }
      if (run.index !== next.index) run.count = 0;
      run.index = next.index;
      const channel = run.channels[run.index];
      const { item } = next;
      const target = item.targets[channel];
      const row = store.contact(item.id);
      if (!row || row.status !== 'pending' || row.draft !== item.draft ||
          !([target, ...(target.alternatives || [])].some(choice => {
            const available = candidates(row, channel);
            return (available.length ? available : [targetValue(row, channel)]).some(value => targetFor(channel, value)?.key === choice.key);
          }))) {
        if (row?.status === 'sent') item.status = 'doneManually';
        else {
          item.status = 'manual';
          item.reason = 'Карточка или черновик изменились после предпросмотра';
        }
        save();
        continue;
      }

      item.channel = channel;
      run.activeId = item.id;
      save();
      let result;
      try {
        result = await send({
          channel, target, text: item.draft, signal,
          arm() {
            if (signal.aborted || run.status !== 'running') return false;
            item.status = 'review';
            save();
            return true;
          }
        });
      } catch {
        result = { status: item.status === 'review' ? 'review' : 'pause', reason: 'Не удалось прочитать состояние вкладки' };
      }

      if (shuttingDown) return;
      run.activeId = null;
      if (result.status === 'sent') {
        finishItem(item, channel);
        continue;
      }
      if (result.status === 'review') {
        item.status = 'review';
        item.reason = result.reason;
        if (!reviews.some(review => review.id === item.id)) reviews.push({ ...item, campaignId: run.campaignId });
        run.count++;
        store.saveAutomation(runKey, run, undefined, { key: reviewKey, value: reviews });
        emit(state());
        continue;
      }
      if (result.status === 'manual' && result.notFound && target.alternatives?.length) {
        const [nextTarget, ...remaining] = target.alternatives;
        item.targets[channel] = { ...nextTarget, alternatives: remaining };
        item.status = 'pending';
        item.reason = null;
        save();
        continue;
      }
      if (result.status === 'manual') {
        delete item.targets[channel];
        item.reason = result.reason;
        item.status = Object.keys(item.targets).length ? 'pending' : 'manual';
      } else {
        item.status = 'pending';
        if (result.status === 'pause' && run.status === 'running') {
          run.status = 'paused';
          run.reason = result.reason;
        }
      }
      save();
    }
  }

  function resumeLoop() {
    controller = new AbortController();
    task = process(controller.signal).catch(() => {
      run.status = 'paused';
      run.reason = run.items.some(item => item.status === 'review') ? 'review' : 'Не удалось сохранить очередь';
      run.activeId = null;
      save();
    }).finally(() => {
      task = undefined;
      controller = undefined;
      emit(state());
    });
    emit(state());
    return state();
  }

  function pause(reason = 'paused') {
    if (run?.status === 'running') {
      run.status = 'paused';
      run.reason = reason;
      controller?.abort();
      save();
    }
    return state();
  }

  return {
    state, preview, pause,
    shutdown() {
      pause();
      shuttingDown = true;
    },
    get busy() { return Boolean(task); },
    needsReview(id) { return reviews.some(item => item.id === id) || run?.items.some(item => item.id === id && item.status === 'review'); },
    start(token) {
      const plan = pendingPreview;
      pendingPreview = undefined;
      if (task || (run && run.status !== 'complete') || !plan || plan.token !== token || !plan.items.some(item => item.status === 'pending')) {
        throw new Error('Обнови предпросмотр очереди.');
      }
      const { token: _token, ...data } = plan;
      run = { ...data, status: 'running', index: 0, count: 0, activeId: null, reason: null };
      save();
      return resumeLoop();
    },
    resume(keepChannel = false) {
      if (task || run?.status !== 'paused') {
        throw new Error('Дождись завершения текущей операции или сверь отправку.');
      }
      if (run.reason === 'rotation') {
        if (!keepChannel) throw new Error('Выбери, продолжать ли в текущем мессенджере.');
        run.count = 0;
      }
      run.status = 'running';
      run.reason = null;
      save();
      return resumeLoop();
    },
    resolve(delivered, id) {
      const item = reviews.find(candidate => candidate.id === id) || (id == null ? reviews[0] : undefined);
      if (task || !item || typeof delivered !== 'boolean') throw new Error('Сейчас нет отправки для сверки.');
      const remaining = reviews.filter(candidate => candidate.id !== item.id);
      const resolved = structuredClone(run);
      const resolvedItem = resolved?.items.find(candidate => candidate.id === item.id && candidate.status === 'review');
      if (resolvedItem) {
        resolvedItem.status = delivered ? 'sent' : 'manual';
        resolvedItem.reason = delivered ? null : 'Сообщение не найдено при проверке';
      }
      store.saveAutomation(runKey, resolved, delivered ? { id: item.id, channel: item.channel, reconciled: true } : undefined,
        { key: reviewKey, value: remaining });
      reviews = remaining;
      run = resolved;
      emit(state());
      return state();
    },
    resolveMany(ids) {
      if (task || !run || !Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) {
        throw new Error('Выбери контакты и дождись завершения отправки.');
      }
      const available = [...reviews, ...run.items.filter(item => ['manual', 'pending'].includes(item.status))];
      const items = ids.map(id => available.find(item => item.id === id));
      if (items.some(item => !item || !channels.includes(item.channel) || !['pending', 'sent'].includes(store.contact(item.id)?.status))) {
        throw new Error('Список изменился. Открой итоги заново.');
      }
      const remaining = reviews.filter(item => !ids.includes(item.id));
      const resolved = structuredClone(run);
      for (const item of resolved.items) {
        if (ids.includes(item.id)) {
          item.status = 'sent';
          item.reason = null;
        }
      }
      store.saveAutomation(runKey, resolved,
        items.map(item => ({ id: item.id, channel: item.channel, reconciled: true })),
        { key: reviewKey, value: remaining });
      reviews = remaining;
      run = resolved;
      emit(state());
      return state();
    },
    finish() {
      if (task || !run) {
        throw new Error('Сначала дождись завершения текущей операции и сверь результат.');
      }
      run.status = 'complete';
      run.reason = 'finished';
      save();
      return state();
    }
  };
}

module.exports = { preferences, nextItem, createAutomation };
