// Extract separate numbers without ever merging digits from multiple contacts.
function phone(value) {
  const input = String(value ?? '').trim();
  if (!/^\+?[\d\s().-]+$/.test(input)) return '';
  const digits = input.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return '';
  return digits.length === 11 && digits.startsWith('8') ? '7' + digits.slice(1) : digits;
}
function numbers(value) {
  return [...new Set(String(value ?? '').split(/[\n\r,;\/]+/).map(phone).filter(Boolean))];
}
function channelPhone(value, channel) {
  const raw = String(value ?? '').trim();
  if (channel === 'whatsapp') {
    const wa = raw.match(/^(?:https?:\/\/)?wa\.me\/(\d+)/i);
    if (wa) return phone(wa[1]);
    try {
      const url = new URL(raw);
      if (['https://api.whatsapp.com', 'https://web.whatsapp.com'].includes(url.origin)) {
        return phone(url.searchParams.get('phone'));
      }
    } catch {}
  }
  if (channel === 'telegram') {
    const link = raw.match(/^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/\+?(\d+)(?:[/?#]|$)/i);
    if (link) return phone(link[1]);
  }
  return phone(raw);
}
function candidates(row, channel) {
  if (!['whatsapp', 'max'].includes(channel)) return [];
  const own = numbers(row[channel]);
  const ownLink = channelPhone(row[channel], channel);
  if (ownLink) own.unshift(ownLink);
  if (own.length) return [...new Set(own)];
  const general = numbers(row.phone);
  if (general.length) return general;
  const other = channel === 'max' ? 'whatsapp' : 'max';
  const fallback = channelPhone(row[other], other) || channelPhone(row.telegram, 'telegram');
  return fallback ? [fallback] : [];
}
function targetValue(row, channel) {
  if (!['whatsapp', 'max'].includes(channel)) return row[channel] || '';
  const found = candidates(row, channel);
  if (found.length === 1) return found[0];
  if (found.length > 1) return '';
  return row[channel] || '';
}
module.exports = { phone, numbers, candidates, targetValue };
