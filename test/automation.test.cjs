const assert = require('node:assert/strict');
const { test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { createStore } = require('../store.cjs');
const { createAutomation, nextItem, preferences } = require('../automation.cjs');

test('rotation finds the earliest matching contact without removing earlier rows', () => {
  const items = [
    { id: 1, status: 'pending', targets: { telegram: {} } },
    { id: 2, status: 'pending', targets: { whatsapp: {} } },
    { id: 3, status: 'pending', targets: { whatsapp: {} } }
  ];
  const run = { index: 0, channels: ['telegram', 'whatsapp'], count: 2, rotation: 3, items };
  assert.equal(nextItem(run).item.id, 1);
  run.count = 3;
  assert.equal(nextItem(run).item.id, 2);
  assert.equal(items[0].status, 'pending');
  items[1].status = items[2].status = 'sent';
  assert.deepEqual(nextItem(run), { reason: 'rotation' });
  run.channels = ['telegram'];
  assert.equal(nextItem(run).item.id, 1);
});

test('uncertain sends are deferred, queue continues and no duplicate is scheduled', async () => {
  const store = createStore(':memory:');
  const campaignId = store.state().campaign.id;
  const firstId = store.saveContact(campaignId, { name: 'Первый', telegram: '@sample', draft: 'Текст' });
  const secondId = store.saveContact(campaignId, { name: 'Второй', telegram: '@sampletwo', draft: 'Текст' });
  let sends = 0;
  const dependencies = {
    store, channels: ['telegram'], emit() {},
    targetFor: (_channel, raw) => raw ? { key: raw, label: raw } : null,
    send: async ({ arm }) => {
      sends++;
      assert.equal(arm(), true);
      return sends === 1 ? { status: 'review', reason: 'Нет подтверждения' } : { status: 'sent' };
    }
  };
  const first = createAutomation(dependencies);
  const plan = first.preview({ campaignId, ids: [firstId, secondId], selectedChannels: ['telegram'] });
  first.start(plan.token);
  for (let i = 0; first.busy && i < 100; i++) await delay(2);
  assert.equal(first.state().run.status, 'complete');
  assert.equal(sends, 2);
  assert.equal(store.contact(firstId).status, 'pending');
  assert.equal(store.contact(secondId).status, 'sent');

  const restarted = createAutomation(dependencies);
  assert.equal(restarted.state().reviews.length, 1);
  assert.equal(restarted.needsReview(firstId), true);
  assert.equal(restarted.preview({ campaignId, ids: [firstId], selectedChannels: ['telegram'] }).items.length, 0);
  restarted.resolve(true, firstId);
  assert.equal(store.contact(firstId).status, 'sent');
  assert.equal(store.history(firstId)[0].delivery, 'reconciled');
  assert.equal(createAutomation(dependencies).state().reviews.length, 0);
  store.close();
});
