'use strict';
// Read only Gemini's usage rows. A chat transcript can contain identical text.
(() => {
  if (!/^\/(?:u\/\d+\/)?usage\/?$/.test(location.pathname)) return;
  function readRow(row) {
    const lines = row.innerText.split(/\n+/).map(line => line.trim()).filter(Boolean);
    const summary = lines.join(' ');
    const match = summary.match(/(?:(?:đã sử dụng|used)\s+([\d.,]+)\s*%|([\d.,]+)\s*%\s*(?:used|đã sử dụng))/i);
    const number = match ? Number((match[1] || match[2]).replace(',', '.')) : NaN;
    let reset = lines.find(line => /^(?:resets?\b|đặt lại\b)/iu.test(line)) || '';
    const timestamp = row.querySelector('time[datetime]')?.dateTime || '';
    if (/^\d{4}-\d\d-\d\dT\d\d:\d\d.*(?:Z|[+-]\d\d:\d\d)$/i.test(timestamp) && Number.isFinite(Date.parse(timestamp))) {
      reset = new Date(timestamp).toLocaleString(document.documentElement.lang || undefined);
    }
    return { used: Number.isFinite(number) && number >= 0 && number <= 100 ? number : null, reset: reset.slice(0, 120) };
  }
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg?.type !== 'AMEE_READ_USAGE' || !/^\/(?:u\/\d+\/)?usage\/?$/.test(location.pathname)) return;
    const data = { zone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    for (const row of document.querySelectorAll('li, [role="listitem"]')) {
      if (!row.getClientRects().length) continue;
      const label = row.innerText.trim();
      if (/^(?:current usage|mức sử dụng hiện tại)/i.test(label)) data.session = readRow(row);
      if (/^(?:weekly limit|hạn mức h[ằà]ng tuần)/i.test(label)) data.week = readRow(row);
    }
    reply(data);
  });
})();
