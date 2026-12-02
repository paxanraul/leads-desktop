const { test } = require('node:test');
const assert = require('node:assert/strict');
const { numbers, candidates, targetValue } = require('../phone-target.cjs');
const { targetFor } = require('../messenger-automation.cjs');

test('phone fallback opens WhatsApp and MAX without claiming registration', () => {
  const row = { phone: '8 (900) 111-22-33', whatsapp: '', max: '' };
  assert.equal(targetValue(row, 'whatsapp'), '79001112233');
  assert.equal(targetValue(row, 'max'), '79001112233');
  assert.equal(targetFor('whatsapp', targetValue(row, 'whatsapp')).phone, '79001112233');
  assert.equal(targetFor('max', targetValue(row, 'max')).phone, '79001112233');
});
test('multiple phone numbers require an explicit selection', () => {
  const row = { phone: '+7 (900) 111-22-33\n+7 (999) 222-33-44', whatsapp: '', max: '' };
  assert.deepEqual(candidates(row, 'whatsapp'), ['79001112233', '79992223344']);
  assert.equal(targetValue(row, 'whatsapp'), '');
  assert.deepEqual(numbers('+7 900 111-22-33; 8 900 111-22-33'), ['79001112233']);
});
