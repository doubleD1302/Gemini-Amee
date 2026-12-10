'use strict';
/* The extension NEVER reads Google cookies, localStorage, credentials, or internal Gemini APIs. */
function checkPairing(pairing) {
  if (!pairing || typeof pairing.url !== 'string' || typeof pairing.token !== 'string') return null;
  let url;
  try { url = new URL(pairing.url); } catch { return null; }
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !/^\d+$/.test(url.port)) return null;
  if (!/^[0-9a-f]{64}$/i.test(pairing.token)) return null;
  return { base: url.origin, token: pairing.token };
}

// Lần đầu dùng cổng mặc định; khi mã hết hạn chỉ xin lại tại cổng đã ghép.
const DEFAULT_BRIDGE = 'http://127.0.0.1:47821';
const pendingPairs = new Map();
const retryAfter = new Map();
let pairingWrites = Promise.resolve();
let manualAttempt = 0;
async function savedPairing() {
  const { pairing } = await chrome.storage.local.get('pairing');
  return checkPairing(pairing);
}
function samePair(a, b) { return a?.base === b?.base && a?.token === b?.token; }
function commitPair(pair, check) {
  const write = pairingWrites.then(async () => {
    const current = await savedPairing();
    if (!check(current)) return current;
    await chrome.storage.local.set({ pairing: { url: pair.base, token: pair.token } });
    return pair;
  });
  pairingWrites = write.catch(() => {});
  return write;
}
function autoPair(previous = null) {
  const base = previous?.base || DEFAULT_BRIDGE;
  if (pendingPairs.has(base)) return pendingPairs.get(base);
  const remaining = (retryAfter.get(base) || 0) - Date.now();
  if (remaining > 0) return Promise.reject(new Error('Chưa ghép nối với Amee · thử lại sau ' + Math.ceil(remaining / 1000) + ' giây.'));
  const attempt = (async () => {
    let res;
    try {
      res = await fetch(base + '/v1/pair', {
        method: 'POST',
        headers: { 'X-GPS-Extension-Version': chrome.runtime.getManifest().version },
        cache: 'no-store', redirect: 'error',
        signal: AbortSignal.timeout(120000)   // chờ người dùng bấm trong Amee
      });
    } catch {
      retryAfter.set(base, Date.now() + 8000);
      throw new Error('Chưa ghép nối: không thấy Amee ở ' + base + '. Hãy mở Amee hoặc dán mã mới nếu đã đổi cổng.');
    }
    const json = await res.json().catch(() => ({}));
    const got = res.ok ? checkPairing(json) : null;
    if (!got || got.base !== base) {
      retryAfter.set(base, Date.now() + (res.status === 403 || res.status === 429 ? 60000 : 8000));
      throw new Error('Chưa ghép nối: ' + (json.error || ('Amee trả lỗi HTTP ' + res.status)));
    }
    retryAfter.delete(base);
    return commitPair(got, current => samePair(current, previous));
  })().finally(() => { pendingPairs.delete(base); });
  pendingPairs.set(base, attempt);
  return attempt;
}

// Tự cập nhật (extension nạp dạng "unpacked"): file trên đĩa đổi phiên bản (Amee vừa được cập nhật) → tự tải lại
// extension; tab Gemini cũ thấy mình "mồ côi" và tự F5 khi rảnh. Chỉ đọc manifest.json của CHÍNH extension.
let lastVersionCheck = 0;
async function checkForUpdate(now = Date.now()) {
  if (now - lastVersionCheck < 20000) return false;
  lastVersionCheck = now;
  try {
    const res = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' });
    const disk = await res.json();
    const loaded = chrome.runtime.getManifest().version;
    if (disk && typeof disk.version === 'string' && /^[0-9.]{1,24}$/.test(disk.version) && disk.version !== loaded) {
      setTimeout(() => chrome.runtime.reload(), 300);   // để phản hồi hiện tại kịp về tab trước
      return true;
    }
  } catch { /* không đọc được thì thôi */ }
  return false;
}

async function getPairing() {
  return await savedPairing() || autoPair();
}
// Số giao thức khớp bridge.cjs (PROTOCOL). Amee dùng để cảnh báo extension cũ ở tab Bridge.
const GPS_PROTOCOL = 6;
// Thời gian giữ long-poll tối đa (khớp maxLongPollMs mặc định của bridge).
const LONG_POLL_MS = 20000;
async function authenticated(sendRequest) {
  const original = await getPairing();
  const response = await sendRequest(original);
  if (response.status !== 401) return response;
  const current = await savedPairing();
  const repaired = samePair(current, original) ? await autoPair(original) : current;
  if (repaired?.base !== original.base) throw new Error('Đã đổi kết nối Amee. Hãy thử lại trên kết nối mới.');
  return sendRequest(repaired);
}
async function request(endpoint, method='GET', body, timeoutMs=7000) {
  const response = await authenticated(({ base, token }) => send(base, token, endpoint, method, body, timeoutMs));
  if (!response.ok) {
    const json=await response.json().catch(()=>({}));
    throw Object.assign(new Error(json.error||`Bridge HTTP ${response.status}`), { status: response.status });
  }
  return response.json();
}
async function send(base, token, endpoint, method, body, timeoutMs) {
  try { return await fetch(base+endpoint, {
    method,
    headers: {'Authorization': `Bearer ${token}`, 'Content-Type':'application/json', 'X-GPS-Extension-Version': chrome.runtime.getManifest().version, 'X-GPS-Protocol': String(GPS_PROTOCOL)},
    ...(body===undefined ? {} : { body: JSON.stringify(body) }),
    cache:'no-store', redirect:'error',
    signal:AbortSignal.timeout(timeoutMs)
  }); } catch (error) {
    if (error.name === 'TimeoutError') throw new Error('Amee chưa trả lời tại ' + base + '. Hãy kiểm tra ứng dụng rồi thử lại.');
    throw new Error('Không kết nối được với Amee tại ' + base + '. Hãy mở Amee hoặc dán mã mới nếu đã đổi cổng.');
  }
}
async function validateManualPairing(value) {
  const attempt = ++manualAttempt;
  const pair = checkPairing(value);
  if (!pair) throw new Error('Địa chỉ hoặc mã ghép nối không hợp lệ.');
  const res = await send(pair.base, pair.token, '/v1/health', 'GET', undefined, 7000);
  if (res.status === 401) throw new Error('Mã kết nối đã hết hiệu lực. Hãy chép mã mới từ Amee.');
  const health = res.ok && await res.json();
  if (health?.ok !== true || health.app !== 'Amee' || !Number.isInteger(health.protocol)) throw new Error('Địa chỉ này chưa xác nhận được kết nối với Amee.');
  const committed = await commitPair(pair, () => attempt === manualAttempt);
  if (!samePair(committed, pair)) throw new Error('Đã chọn mã ghép nối khác.');
  retryAfter.delete(pair.base);
  return health;
}
// ---- Tệp Gemini tạo ra (ảnh/video/nhạc/tài liệu) → Amee ----
// Chỉ tải từ máy chủ nội dung của Google (host_permissions); không đọc cookie. Byte thô gửi lên bridge /v1/file (có token),
// Amee kiểm tra loại tệp bằng magic bytes và lưu NGOÀI dự án.
const MAX_FILE_BYTES = 64 * 1024 * 1024;
const MEDIA_HOST_RE = /(^|\.)(googleusercontent\.com|ggpht\.com)$/i;
function mediaUrlCandidates(raw) {
  let u;
  try { u = new URL(raw); } catch { return []; }
  if (u.protocol !== 'https:' || !MEDIA_HOST_RE.test(u.hostname)) return [];
  const out = [];
  // Ảnh lh3 thường có hậu tố kích thước (=s1024-rj, =w800-h600…): thử bản gốc (=s0) trước, rồi đúng URL đang hiển thị. CHƯA kiểm chứng.
  if (/^lh\d\.googleusercontent\.com$/i.test(u.hostname) && /=[a-z0-9-]+$/i.test(u.pathname)) out.push(u.origin + u.pathname.replace(/=[a-z0-9-]+$/i, '=s0') + u.search);
  out.push(u.href);
  return out;
}
async function fetchMedia(raw) {
  for (const url of mediaUrlCandidates(raw)) {
    for (const credentials of ['omit', 'include']) {
      try {
        const res = await fetch(url, { credentials, cache: 'no-store', signal: AbortSignal.timeout(120000) });
        if (!res.ok) continue;
        const len = Number(res.headers.get('content-length') || 0);
        if (len > MAX_FILE_BYTES) throw new Error('Tệp quá lớn (> 64MB).');
        const buf = await res.arrayBuffer();
        if (buf.byteLength > MAX_FILE_BYTES) throw new Error('Tệp quá lớn (> 64MB).');
        if (buf.byteLength) return buf;
      } catch (e) { if (/quá lớn/.test(String(e && e.message))) throw e; }
    }
  }
  throw new Error('Không tải được tệp từ Gemini (URL không hợp lệ hoặc không truy cập được).');
}
/** Mã thuê của lượt giao job (bridge cấp): chỉ chữ số hex, để bridge từ chối kết quả của một lượt giao cũ. */
function cleanLease(v) { return typeof v === 'string' && /^[0-9a-f]{8,40}$/.test(v) ? v : ''; }
/** Mã định danh tạm của một tab Gemini để bridge ghim phiên vào đúng tab đang chạy khi có hai trình duyệt cùng mở. */
function cleanClientId(v) { return typeof v === 'string' && /^[A-Za-z0-9_-]{4,40}$/.test(v) ? v : ''; }
function base64ToBytes(b64) {
  const bin = atob(String(b64 || ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
async function uploadFile(jobId, name, kind, bytes, lease) {
  const qs = new URLSearchParams({ job: jobId, name: String(name || 'tep').slice(0, 120), kind: String(kind || '').slice(0, 10) });
  if (lease) qs.set('lease', lease);
  const res = await authenticated(({ base, token }) => fetch(base + '/v1/file?' + qs.toString(), {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/octet-stream', 'X-GPS-Extension-Version': chrome.runtime.getManifest().version, 'X-GPS-Protocol': String(GPS_PROTOCOL) },
    body: bytes,
    cache: 'no-store', redirect: 'error',
    signal: AbortSignal.timeout(120000)
  }));
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Bridge HTTP ${res.status}`);
  return json;
}

let browserSession;
function stableClientId(tab) {
  browserSession ||= chrome.storage.session.get('ameeInstance').then(async stored => {
    if (stored.ameeInstance) return stored.ameeInstance;
    const instance = crypto.randomUUID().slice(0, 8);
    await chrome.storage.session.set({ ameeInstance: instance });
    return instance;
  }).catch(error => { browserSession = null; throw error; });
  return browserSession.then(instance => 'tab_' + instance + '_' + tab);
}
// Read the public usage page in the same browser profile and account slot as the chat.
// Quota checks run independently of the chat poll so they cannot delay a Stop command.
const usageTabs = new Set();
async function checkUsage(action, sender) {
  const clientId = await stableClientId(sender.tab.id);
  const source = new URL(sender.url);
  const account = source.pathname.match(/^\/u\/\d+(?=\/|$)/)?.[0] || '';
  const url = new URL(account + '/usage', source.origin);
  url.searchParams.set('hl', action.language === 'vi' ? 'vi' : 'en');
  const authuser = source.searchParams.get('authuser');
  if (authuser) url.searchParams.set('authuser', authuser);
  url.hash = 'amee-usage';
  let tab, viewed = false, data = {};
  const activated = info => { if (info.tabId === tab?.id) viewed = true; };
  try {
    chrome.tabs.onActivated.addListener(activated);
    tab = await chrome.tabs.create({ url: 'about:blank', active: false, windowId: sender.tab.windowId, openerTabId: sender.tab.id });
    usageTabs.add(tab.id);
    await chrome.tabs.update(tab.id, { url: url.href });
    const deadline = Date.now() + 14000;
    while (Date.now() < deadline) {
      if (!await chrome.tabs.get(tab.id).catch(() => null)) break;
      const snapshot = await chrome.tabs.sendMessage(tab.id, { type: 'AMEE_READ_USAGE' }).catch(() => null);
      if (snapshot) data = snapshot;
      if ([data.session, data.week].every(row => row && row.used !== null && row.reset)) break;
      await new Promise(resolve => setTimeout(resolve, 300));
    }
  } finally {
    if (tab) {
      if (!viewed) await chrome.tabs.remove(tab.id).catch(() => {});
      usageTabs.delete(tab.id);
    }
    chrome.tabs.onActivated.removeListener(activated);
    await request('/v1/usage', 'POST', { ...data, id: action.id, clientId });
  }
}
function dispatchUsage(data, sender) {
  if (data?.usageAction) void checkUsage(data.usageAction, sender).catch(() => {});
  return { data };
}
chrome.runtime.onMessage.addListener((message,sender,sendResponse) => {
  if (message?.type === 'GPS_SAVE_PAIRING') {
    if (sender.url !== chrome.runtime.getURL('popup.html')) return false;
    validateManualPairing(message.pairing)
      .then(health => sendResponse({ data: { ...health, extensionVersion: chrome.runtime.getManifest().version, extensionProtocol: GPS_PROTOCOL } }))
      .catch(error => sendResponse({ error: error.message }));
    return true;
  }
  if (!message || !['GPS_RECOVER','GPS_WATCH_JOB','GPS_POLL','GPS_REPORT','GPS_PING','GPS_WRITE_FILE','GPS_GET_WORKSPACE','GPS_MODEL_REPORT','GPS_MODEL_PASSIVE','GPS_FILE','GPS_UI_REPORT','GPS_FOCUS_TAB'].includes(message.type)) return false;
  if (message.type!=='GPS_PING' && (!(sender.url || sender.tab?.url || '').startsWith('https://gemini.google.com/'))) {
    sendResponse({ error:'Only Gemini tabs can relay messages' });
    return false;
  }
  (async()=>{
    try {
      if (message.type === 'GPS_WATCH_JOB') {
        const clientId = await stableClientId(sender.tab.id);
        const body = { id: message.id, lease: cleanLease(message.lease), clientId };
        try { return dispatchUsage(await request('/v1/job-watch', 'POST', body, LONG_POLL_MS + 5000), sender); }
        catch (error) { if (error.status === 404) return { data: { state: 'unsupported' } }; throw error; }
      }
      if (message.type === 'GPS_RECOVER') {
        const clientId = await stableClientId(sender.tab.id);
        const data = await request('/v1/recover', 'POST', { clientId }).catch(error => {
          if (error.status === 404) return {};
          throw error;
        });
        return { data: { clientId, recovery: data.recovery } };
      }
      if (message.type==='GPS_POLL') {
        if (usageTabs.has(sender.tab?.id)) return { data: { job: null } };
        if (await checkForUpdate()) return { error: 'Extension đang tự cập nhật lên bản mới…' };
        const qs = new URLSearchParams();
        if (typeof message.currentModel === 'string' && message.currentModel.trim()) qs.set('currentModel', message.currentModel.trim().slice(0, 80));
        if (typeof message.currentThinking === 'string' && message.currentThinking.trim()) qs.set('currentThinking', message.currentThinking.trim().slice(0, 40));
        const client = cleanClientId(message.clientId);
        if (client) qs.set('client', client);
        // Long-poll: bridge giữ kết nối tới khi có việc (Amee cũ bỏ qua tham số này và trả ngay).
        const wait = Number.isInteger(message.wait) ? Math.min(Math.max(message.wait, 0), LONG_POLL_MS) : 0;
        if (wait) qs.set('wait', String(wait));
        const q = qs.toString();
        return dispatchUsage(await request('/v1/next' + (q ? '?' + q : ''), 'GET', undefined, wait ? wait + 5000 : 7000), sender);
      }
      if (message.type==='GPS_PING') return {data: {...(await request('/v1/health')), extensionVersion: chrome.runtime.getManifest().version, extensionProtocol: GPS_PROTOCOL}};
      if (message.type==='GPS_GET_WORKSPACE') return {data: await request('/v1/workspace')};
      if (message.type==='GPS_WRITE_FILE') {
        if (typeof message.path!=='string'||typeof message.content!=='string') throw new Error('Invalid file write payload');
        return {data:await request('/v1/write-file','POST',{path:message.path,content:message.content})};
      }
      if (message.type==='GPS_MODEL_PASSIVE') {
        // Chỉ báo model đang hiển thị (người dùng tự đổi trên Gemini). Amee cũ chưa có endpoint này → bỏ qua lỗi 404.
        const current = typeof message.current === 'string' ? message.current.trim().slice(0, 80) : '';
        // Không có thinking = nút trên Gemini không hiện cấp độ: để Amee giữ cấp độ đã biết.
        const thinking = typeof message.thinking === 'string' ? message.thinking.trim().slice(0, 40) : undefined;
        const clientId = cleanClientId(message.clientId);
        if (!current) return {data:{ok:false}};
        return {data: await request('/v1/model/passive', 'POST', {current, ...(thinking === undefined ? {} : { thinking }), ...(clientId ? { clientId } : {})})};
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
        if (!['claim','sent','streaming','final','error'].includes(message.status)) throw new Error('Invalid status');
        const lease = cleanLease(message.lease);
        const clientId = cleanClientId(message.clientId);
        if (typeof message.id!=='string'||typeof message.text!=='string') throw new Error('Invalid job result');
        const fileErrors = Number.isInteger(message.fileErrors) && message.fileErrors > 0 ? Math.min(message.fileErrors, 8) : 0;
        // Tiến trình suy nghĩ + gợi ý bước tiếp theo: chỉ là chữ hiển thị; bridge làm sạch lại.
        const thoughts = Array.isArray(message.thoughts) ? message.thoughts.filter(t => typeof t === 'string').slice(-40).map(t => t.slice(0, 600)) : undefined;
        const thinkingMs = Number.isFinite(message.thinkingMs) && message.thinkingMs > 0 ? Math.round(message.thinkingMs) : undefined;
        const sg = message.suggestions;
        const suggestions = sg && typeof sg === 'object' && Array.isArray(sg.items)
          ? { title: typeof sg.title === 'string' ? sg.title.slice(0, 300) : '', items: sg.items.filter(t => typeof t === 'string').slice(0, 6).map(t => t.slice(0, 200)) }
          : undefined;
        const delivery = ['inline', 'file', 'inline_fallback'].includes(message.delivery) ? message.delivery : '';
        const limit = 180_000;
        const oversized = message.status === 'final' && message.text.length > limit;
        const data = await request('/v1/result', 'POST', {
          id: message.id, status: oversized ? 'error' : message.status, queries: message.queries,
          ...(message.status === 'final' && !oversized ? { originalLength: message.text.length } : {}),
          text: oversized ? 'Phản hồi vượt giới hạn 180.000 ký tự. Hãy chia thành nhiều lượt ngắn.' : message.text.slice(0, limit),
          code: oversized ? 'response_too_long' : String(message.code || '').slice(0, 40),
          conversationUrl: typeof message.conversationUrl === 'string' ? message.conversationUrl.slice(0, 300) : '',
          ...(lease ? {lease} : {}), ...(clientId ? {clientId} : {}), ...(fileErrors ? {fileErrors} : {}),
          ...(thoughts?.length ? {thoughts} : {}), ...(thinkingMs ? {thinkingMs} : {}),
          ...(suggestions?.items.length ? {suggestions} : {}), ...(delivery ? {delivery} : {})
        });
        return { data: oversized ? { ...data, oversized: true } : data };
      }
      if (message.type==='GPS_FILE') {
        if (typeof message.id!=='string'||!message.id) throw new Error('Invalid file payload');
        const kind = ['image','video','audio','file'].includes(message.kind) ? message.kind : 'file';
        let bytes;
        if (typeof message.data === 'string') {
          bytes = base64ToBytes(message.data);
          if (bytes.byteLength > MAX_FILE_BYTES) throw new Error('Tệp quá lớn (> 64MB).');
        } else if (typeof message.url === 'string') {
          bytes = new Uint8Array(await fetchMedia(message.url));
        } else throw new Error('Invalid file payload');
        return {data: await uploadFile(message.id, typeof message.name === 'string' ? message.name : '', kind, bytes, cleanLease(message.lease))};
      }
      if (message.type==='GPS_UI_REPORT') {
        return {data: await request('/v1/ui','POST',{details:message.details,actionId:typeof message.actionId==='string'?message.actionId.slice(0,40):'',ok:message.ok===true,error:typeof message.error==='string'?message.error.slice(0,200):''})};
      }
      if (message.type==='GPS_FOCUS_TAB') {
        // Đưa tab Gemini lên trước để người dùng chọn tệp trong bộ chọn Drive/Photos (không cần quyền "tabs").
        if (sender.tab && sender.tab.id !== undefined) {
          await chrome.tabs.update(sender.tab.id, { active: true });
          if (sender.tab.windowId !== undefined) await chrome.windows.update(sender.tab.windowId, { focused: true }).catch(() => {});
        }
        return {data:{ok:true}};
      }
    }catch(e){return {error:String(e.message||e)};}
  })().then(sendResponse).catch(e=>sendResponse({error:String(e)}));
  return true;
});
