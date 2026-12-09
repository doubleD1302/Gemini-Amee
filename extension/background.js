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

// Ghép nối tự động: chưa có mã → xin Amee ở cổng mặc định; Amee hỏi người dùng (hộp thoại "Cho phép").
// Chỉ gọi đúng 127.0.0.1; không đọc cookie/dữ liệu Google. Đổi cổng trong Amee thì vẫn dán mã thủ công như cũ.
const DEFAULT_BRIDGE = 'http://127.0.0.1:47821';
let pairInFlight = null;
let pairRetryAt = 0;
function autoPair() {
  if (pairInFlight) return pairInFlight;
  if (Date.now() < pairRetryAt) return Promise.reject(new Error('Chưa ghép nối với Amee · sẽ tự thử lại sau ít giây'));
  pairInFlight = (async () => {
    let res;
    try {
      res = await fetch(DEFAULT_BRIDGE + '/v1/pair', {
        method: 'POST',
        headers: { 'X-GPS-Extension-Version': chrome.runtime.getManifest().version },
        cache: 'no-store',
        signal: AbortSignal.timeout(120000)   // chờ người dùng bấm trong Amee
      });
    } catch {
      pairRetryAt = Date.now() + 8000;
      throw new Error('Chưa ghép nối: không thấy Amee ở ' + DEFAULT_BRIDGE + ' (hãy mở Amee)');
    }
    const json = await res.json().catch(() => ({}));
    const got = res.ok ? checkPairing(json) : null;
    if (!got) {
      pairRetryAt = Date.now() + (res.status === 403 || res.status === 429 ? 60000 : 8000);
      throw new Error('Chưa ghép nối: ' + (json.error || ('Amee trả lỗi HTTP ' + res.status)));
    }
    await chrome.storage.local.set({ pairing: { url: got.base, token: got.token } });
    pairRetryAt = 0;
    return got;
  })().finally(() => { pairInFlight = null; });
  return pairInFlight;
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
  const { pairing } = await chrome.storage.local.get('pairing');
  return checkPairing(pairing) || autoPair();
}
// Số giao thức khớp bridge.cjs (PROTOCOL). Amee dùng để cảnh báo extension cũ ở tab Bridge.
const GPS_PROTOCOL = 3;
// Thời gian giữ long-poll tối đa (khớp maxLongPollMs mặc định của bridge).
const LONG_POLL_MS = 20000;
async function request(endpoint, method='GET', body, timeoutMs=7000, repaired=false) {
  const { base, token } = await getPairing();
  const response = await send(base, token, endpoint, method, body, timeoutMs);
  // Token cũ (Amee cài lại / đổi máy) → bỏ mã đã lưu và xin ghép nối lại một lần.
  if (response.status === 401 && !repaired && base === DEFAULT_BRIDGE) {
    await chrome.storage.local.remove('pairing');
    return request(endpoint, method, body, timeoutMs, true);
  }
  if (!response.ok) {
    const json=await response.json().catch(()=>({}));
    throw new Error(json.error||`Bridge HTTP ${response.status}`);
  }
  return response.json();
}
function send(base, token, endpoint, method, body, timeoutMs) {
  return fetch(base+endpoint, {
    method,
    headers: {'Authorization': `Bearer ${token}`, 'Content-Type':'application/json', 'X-GPS-Extension-Version': chrome.runtime.getManifest().version, 'X-GPS-Protocol': String(GPS_PROTOCOL)},
    ...(body===undefined ? {} : { body: JSON.stringify(body) }),
    cache:'no-store',
    signal:AbortSignal.timeout(timeoutMs)
  });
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
function base64ToBytes(b64) {
  const bin = atob(String(b64 || ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
async function uploadFile(jobId, name, kind, bytes, lease) {
  const { base, token } = await getPairing();
  const qs = new URLSearchParams({ job: jobId, name: String(name || 'tep').slice(0, 120), kind: String(kind || '').slice(0, 10) });
  if (lease) qs.set('lease', lease);
  const res = await fetch(base + '/v1/file?' + qs.toString(), {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/octet-stream', 'X-GPS-Extension-Version': chrome.runtime.getManifest().version, 'X-GPS-Protocol': String(GPS_PROTOCOL) },
    body: bytes,
    cache: 'no-store',
    signal: AbortSignal.timeout(120000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Bridge HTTP ${res.status}`);
  return json;
}

chrome.runtime.onMessage.addListener((message,sender,sendResponse) => {
  if (!message || !['GPS_POLL','GPS_REPORT','GPS_PING','GPS_WRITE_FILE','GPS_GET_WORKSPACE','GPS_MODEL_REPORT','GPS_MODEL_PASSIVE','GPS_FILE','GPS_UI_REPORT','GPS_FOCUS_TAB'].includes(message.type)) return false;
  if (message.type!=='GPS_PING' && (!(sender.url || sender.tab?.url || '').startsWith('https://gemini.google.com/'))) {
    sendResponse({ error:'Only Gemini tabs can relay messages' });
    return false;
  }
  (async()=>{
    try {
      if (message.type==='GPS_POLL') {
        if (await checkForUpdate()) return { error: 'Extension đang tự cập nhật lên bản mới…' };
        const qs = new URLSearchParams();
        if (typeof message.currentModel === 'string' && message.currentModel.trim()) qs.set('currentModel', message.currentModel.trim().slice(0, 80));
        if (typeof message.currentThinking === 'string' && message.currentThinking.trim()) qs.set('currentThinking', message.currentThinking.trim().slice(0, 40));
        // Long-poll: bridge giữ kết nối tới khi có việc (Amee cũ bỏ qua tham số này và trả ngay).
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
        // Chỉ báo model đang hiển thị (người dùng tự đổi trên Gemini). Amee cũ chưa có endpoint này → bỏ qua lỗi 404.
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
        if (!['claim','sent','streaming','final','error'].includes(message.status)) throw new Error('Invalid status');
        const lease = cleanLease(message.lease);
        if (typeof message.id!=='string'||typeof message.text!=='string') throw new Error('Invalid job result');
        const fileErrors = Number.isInteger(message.fileErrors) && message.fileErrors > 0 ? Math.min(message.fileErrors, 8) : 0;
        // Tiến trình suy nghĩ + gợi ý bước tiếp theo: chỉ là chữ hiển thị; bridge làm sạch lại.
        const thoughts = Array.isArray(message.thoughts) ? message.thoughts.filter(t => typeof t === 'string').slice(-40).map(t => t.slice(0, 600)) : undefined;
        const thinkingMs = Number.isFinite(message.thinkingMs) && message.thinkingMs > 0 ? Math.round(message.thinkingMs) : undefined;
        const sg = message.suggestions;
        const suggestions = sg && typeof sg === 'object' && Array.isArray(sg.items)
          ? { title: typeof sg.title === 'string' ? sg.title.slice(0, 300) : '', items: sg.items.filter(t => typeof t === 'string').slice(0, 6).map(t => t.slice(0, 200)) }
          : undefined;
        return {data:await request('/v1/result','POST',{id:message.id,status:message.status,text:message.text.slice(0,180000),conversationUrl:typeof message.conversationUrl==='string'?message.conversationUrl.slice(0,300):'',code:typeof message.code==='string'?message.code.slice(0,40):'',...(lease?{lease}:{}),...(fileErrors?{fileErrors}:{}),...(thoughts&&thoughts.length?{thoughts}:{}),...(thinkingMs?{thinkingMs}:{}),...(suggestions&&suggestions.items.length?{suggestions}:{})})};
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
        return {data: await request('/v1/ui','POST',{actionId:typeof message.actionId==='string'?message.actionId.slice(0,40):'',ok:message.ok===true,error:typeof message.error==='string'?message.error.slice(0,200):''})};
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
