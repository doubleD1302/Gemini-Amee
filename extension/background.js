'use strict';
/* The extension NEVER reads Google cookies, localStorage, credentials, or internal Gemini APIs. */
async function getPairing() {
  const { pairing } = await chrome.storage.local.get('pairing');
  if (!pairing || typeof pairing.url !== 'string' || typeof pairing.token !== 'string') throw new Error('Chưa cấu hình pairing');
  const url = new URL(pairing.url);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !/^\d+$/.test(url.port)) throw new Error('Bridge URL không hợp lệ');
  if (!/^[0-9a-f]{64}$/i.test(pairing.token)) throw new Error('Bridge token không hợp lệ');
  return { base: url.origin, token: pairing.token };
}
// Số giao thức khớp bridge.cjs (PROTOCOL). Studio dùng để cảnh báo extension cũ ở tab Bridge.
const GPS_PROTOCOL = 2;
// Thời gian giữ long-poll tối đa (khớp maxLongPollMs mặc định của bridge).
const LONG_POLL_MS = 20000;
async function request(endpoint, method='GET', body, timeoutMs=7000) {
  const { base, token } = await getPairing();
  const response = await fetch(base+endpoint, {
    method,
    headers: {'Authorization': `Bearer ${token}`, 'Content-Type':'application/json', 'X-GPS-Extension-Version': chrome.runtime.getManifest().version, 'X-GPS-Protocol': String(GPS_PROTOCOL)},
    ...(body===undefined ? {} : { body: JSON.stringify(body) }),
    cache:'no-store',
    signal:AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) {
    const json=await response.json().catch(()=>({}));
    throw new Error(json.error||`Bridge HTTP ${response.status}`);
  }
  return response.json();
}
chrome.runtime.onMessage.addListener((message,sender,sendResponse) => {
  if (!message || !['GPS_POLL','GPS_REPORT','GPS_PING','GPS_WRITE_FILE','GPS_GET_WORKSPACE','GPS_MODEL_REPORT','GPS_MODEL_PASSIVE'].includes(message.type)) return false;
  if (message.type!=='GPS_PING' && (!(sender.url || sender.tab?.url || '').startsWith('https://gemini.google.com/'))) {
    sendResponse({ error:'Only Gemini tabs can relay messages' });
    return false;
  }
  (async()=>{
    try {
      if (message.type==='GPS_POLL') {
        const qs = new URLSearchParams();
        if (typeof message.currentModel === 'string' && message.currentModel.trim()) qs.set('currentModel', message.currentModel.trim().slice(0, 80));
        if (typeof message.currentThinking === 'string' && message.currentThinking.trim()) qs.set('currentThinking', message.currentThinking.trim().slice(0, 40));
        // Long-poll: bridge giữ kết nối tới khi có việc (Studio cũ bỏ qua tham số này và trả ngay).
        const wait = Number.isInteger(message.wait) ? Math.min(Math.max(message.wait, 0), LONG_POLL_MS) : 0;
        if (wait) qs.set('wait', String(wait));
        const q = qs.toString();
        return {data: await request('/v1/next' + (q ? '?' + q : ''), 'GET', undefined, wait ? wait + 5000 : 7000)};
      }
      if (message.type==='GPS_PING') return {data: {...(await request('/v1/health')), extensionVersion: chrome.runtime.getManifest().version, extensionProtocol: GPS_PROTOCOL}};
      if (message.type==='GPS_GET_WORKSPACE') return {data: await request('/v1/workspace')};
      if (message.type==='GPS_WRITE_FILE') {
        if (typeof message.path!=='string'||typeof message.content!=='string') throw new Error('Invalid file write payload');
        return {data:await request('/v1/write-file','POST',{path:message.path,content:message.content})};
      }
      if (message.type==='GPS_MODEL_PASSIVE') {
        // Chỉ báo model đang hiển thị (người dùng tự đổi trên Gemini). Studio cũ chưa có endpoint này → bỏ qua lỗi 404.
        const current = typeof message.current === 'string' ? message.current.trim().slice(0, 80) : '';
        const thinking = typeof message.thinking === 'string' ? message.thinking.trim().slice(0, 40) : '';
        if (!current) return {data:{ok:false}};
        return {data: await request('/v1/model/passive', 'POST', {current, thinking})};
      }
      if (message.type==='GPS_MODEL_REPORT') {
        const available = Array.isArray(message.available)
          ? message.available.slice(0, 12).map(item => ({
              id: typeof item?.id === 'string' ? item.id.slice(0, 80) : '',
              label: typeof item?.label === 'string' ? item.label.slice(0, 80) : '',
              description: typeof item?.description === 'string' ? item.description.slice(0, 160) : '',
              selected: Boolean(item?.selected)
            }))
          : undefined;
        return {
          data: await request('/v1/model', 'POST', {
            actionId: typeof message.actionId === 'string' ? message.actionId.slice(0, 40) : '',
            ok: message.ok !== false,
            current: typeof message.current === 'string' ? message.current.slice(0, 80) : '',
            thinking: typeof message.thinking === 'string' ? message.thinking.slice(0, 40) : '',
            available,
            thinkingLevels: Array.isArray(message.thinkingLevels)
              ? message.thinkingLevels.slice(0, 8).map(item => ({
                  label: typeof item?.label === 'string' ? item.label.slice(0, 40) : '',
                  description: typeof item?.description === 'string' ? item.description.slice(0, 120) : '',
                  selected: Boolean(item?.selected)
                }))
              : undefined,
            error: typeof message.error === 'string' ? message.error.slice(0, 200) : ''
          })
        };
      }
      if (message.type==='GPS_REPORT') {
        if (!['sent','streaming','final','error'].includes(message.status)) throw new Error('Invalid status');
        if (typeof message.id!=='string'||typeof message.text!=='string') throw new Error('Invalid job result');
        return {data:await request('/v1/result','POST',{id:message.id,status:message.status,text:message.text.slice(0,180000),conversationUrl:typeof message.conversationUrl==='string'?message.conversationUrl.slice(0,300):'',code:typeof message.code==='string'?message.code.slice(0,40):''})};
      }
    }catch(e){return {error:String(e.message||e)};}
  })().then(sendResponse).catch(e=>sendResponse({error:String(e)}));
  return true;
});
