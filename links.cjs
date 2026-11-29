const { telegram, whatsapp, maxLink, vkLink, vkPages } = require('./store.cjs');

const services = {
  telegram: { title: 'Telegram', home: 'https://web.telegram.org/a/', origins: ['https://web.telegram.org'] },
  whatsapp: { title: 'WhatsApp', home: 'https://web.whatsapp.com/', origins: ['https://web.whatsapp.com'] },
  max: { title: 'MAX', home: 'https://web.max.ru/', origins: ['https://web.max.ru', 'https://max.ru'] },
  vk: {
    title: 'ВК', home: 'https://vk.com/im',
    origins: [...vkPages, 'https://id.vk.com', 'https://id.vk.ru', 'https://login.vk.com', 'https://login.vk.ru']
  }
};

function chatTarget(channel, value, draft) {
  const { home } = services[channel];
  if (channel === 'telegram') {
    const { username, phone } = telegram(value);
    if (username || phone) {
      const params = new URLSearchParams(username ? { domain: username } : { phone });
      if (draft) params.set('text', draft);
      const deepLink = 'tg://resolve?' + params;
      const link = 'https://t.me/' + (username || '+' + phone);
      return {
        url: home + '#?' + new URLSearchParams({ tgaddr: deepLink }),
        external: link + (draft ? '?' + new URLSearchParams({ text: draft }) : ''),
        direct: true
      };
    }
  }
  if (channel === 'whatsapp') {
    const phone = whatsapp(value);
    if (phone) {
      const params = new URLSearchParams({ phone });
      if (draft) params.set('text', draft);
      return {
        url: home + 'send/?' + params,
        external: 'https://wa.me/' + phone + (draft ? '?' + new URLSearchParams({ text: draft }) : ''),
        direct: true
      };
    }
  }
  if (channel === 'max') {
    const url = maxLink(value);
    if (url) return { url, external: url, direct: true };
  }
  if (channel === 'vk') {
    const link = vkLink(value);
    if (link) return { url: link.url, external: link.url, direct: !link.profile, profile: link.profile };
  }
  return { url: home, external: home, direct: false };
}

module.exports = { services, chatTarget };
