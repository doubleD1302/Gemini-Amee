'use strict';
/* Amee Remote — web app điều khiển từ điện thoại. Mọi dữ liệu hiển thị bằng textContent (không innerHTML với dữ liệu). */
(function () {
  const TOKEN_KEY = 'gps.remote.token';
  const PREFS_KEY = 'gps.remote.prefs';
  const $ = id => document.getElementById(id);
  const store = {
    get(k) { try { return window.localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { window.localStorage.setItem(k, v); } catch { /* bỏ qua */ } },
    del(k) { try { window.localStorage.removeItem(k); } catch { /* bỏ qua */ } }
  };

  // Mã ghép nối nằm sau dấu # (không gửi lên server); lưu lại rồi xoá khỏi thanh địa chỉ.
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (hash.get('k')) { store.set(TOKEN_KEY, hash.get('k')); history.replaceState(null, '', location.pathname); }
  let token = store.get(TOKEN_KEY) || '';

  const S = {
    tab: store.get('gps.remote.tab') === 'agent' ? 'agent' : 'cli',
    overview: null, agentSid: 'main', cliSid: 'cli1', agent: null, cli: null,
    models: {}, quota: {}, prefs: readPrefs(), connected: false
  };
  function readPrefs() {
    try { const v = JSON.parse(store.get(PREFS_KEY) || '{}'); return { profileId: String(v.profileId || ''), model: v.model || {}, effort: v.effort || {}, speed: v.speed || {} }; }
    catch { return { profileId: '', model: {}, effort: {}, speed: {} }; }
  }
  function savePrefs() { store.set(PREFS_KEY, JSON.stringify(S.prefs)); }

  /* ---------- DOM ---------- */
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = String(text);
    return e;
  }
  function richText(text) {
    // Chỉ tách khối ``` thành <pre>; còn lại giữ nguyên văn bản (pre-wrap).
    const wrap = el('div');
    const parts = String(text || '').split(/```[^\n]*\n?/);
    parts.forEach((p, i) => { if (!p.trim()) return; wrap.appendChild(i % 2 ? el('pre', '', p.replace(/\n$/, '')) : el('div', 'txt', p.trim())); });
    return wrap;
  }
  /** Nhãn bước: thêm tên tool phía trước trừ khi nhãn đã bắt đầu bằng nó. */
  function withTool(tool, label, sep) {
    tool = String(tool || ''); label = String(label || '');
    if (!tool) return label;
    if (!label) return tool;
    return label.startsWith(tool) ? label : tool + sep + label;
  }
  function option(value, label, selected) { const o = el('option', '', label); o.value = value; if (selected) o.selected = true; return o; }
  function nearBottom(box) { return box.scrollHeight - box.scrollTop - box.clientHeight < 120; }
  function stick(box, fn) { const was = nearBottom(box); fn(); if (was) box.scrollTop = box.scrollHeight; }
  let toastTimer = null;
  function toast(msg, bad) {
    const t = $('toast'); t.textContent = msg || ''; t.className = 'toast' + (bad ? ' bad' : '');
    clearTimeout(toastTimer); if (msg) toastTimer = setTimeout(() => { t.textContent = ''; }, 6000);
  }

  /* ---------- API ---------- */
  async function api(path, opts = {}) {
    const res = await fetch(path, {
      method: opts.method || 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store'
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (res.status === 401) { showPair('Mã ghép nối không đúng hoặc đã bị đổi trên máy tính.'); throw new Error('unauthorized'); }
    if (!res.ok) throw new Error((data && data.error) || `Lỗi ${res.status}`);
    return data;
  }
  const post = (path, body) => api(path, { method: 'POST', body: body || {} });

  /* ---------- luồng sự kiện (fetch stream, có header xác thực) ---------- */
  let streamAbort = null, retry = 1000;
  async function openStream() {
    if (streamAbort) streamAbort.abort();
    const ctl = new AbortController(); streamAbort = ctl;
    try {
      const res = await fetch('/api/events', { headers: { Authorization: `Bearer ${token}` }, signal: ctl.signal, cache: 'no-store' });
      if (res.status === 401) { showPair('Mã ghép nối không đúng hoặc đã bị đổi trên máy tính.'); return; }
      if (!res.ok || !res.body) throw new Error('stream');
      setConn(true); retry = 1000;
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) !== -1) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
          const line = chunk.split('\n').find(l => l.startsWith('data: '));
          if (line) { try { onEvent(JSON.parse(line.slice(6))); } catch { /* bỏ qua */ } }
        }
      }
    } catch (err) { if (ctl.signal.aborted) return; }
    setConn(false);
    setTimeout(() => { if (token && streamAbort === ctl) { openStream(); refreshAll(); } }, retry);
    retry = Math.min(retry * 2, 15000);
  }
  function setConn(on) { S.connected = on; const c = $('conn'); c.textContent = on ? 'đã kết nối' : 'mất kết nối…'; c.className = 'conn ' + (on ? 'on' : 'off'); }
  function onEvent(ev) {
    if (!ev || !ev.type) return;
    if (ev.type === 'agent' && ev.payload && ev.payload.sessionId === S.agentSid) { S.agent = ev.payload; renderAgent(); }
    else if (ev.type === 'cli' && ev.payload) {
      if (ev.payload.id === S.cliSid) { S.cli = ev.payload; renderCli(); }
      if (S.overview && !S.overview.cli.sessions.some(x => x.id === ev.payload.id)) refreshOverview();
    } else if (ev.type === 'cli-quota' && ev.payload) {
      putQuota(ev.payload.id, ev.payload.entry); renderQuota();
    } else if (ev.type === 'cli-profiles' && Array.isArray(ev.payload) && S.overview) {
      S.overview.cli.profiles = ev.payload; renderControls();
    } else if (ev.type === 'sessions' && S.overview) { S.overview.agents = ev.payload; renderAgentSessions(); }
  }

  /* ---------- tải dữ liệu ---------- */
  async function refreshOverview() {
    S.overview = await api('/api/state');
    $('ws-name').textContent = S.overview.workspace ? S.overview.workspace.name : 'Chưa mở dự án trên máy tính';
    if (!S.overview.agents.some(a => a.id === S.agentSid)) S.agentSid = (S.overview.agents[0] || { id: 'main' }).id;
    S.quota = {};
    for (const [id, entry] of Object.entries(S.overview.cli.quotas || {})) putQuota(id, entry);
    const cliIds = S.overview.cli.sessions.map(x => x.id);
    if (cliIds.length && !cliIds.includes(S.cliSid)) S.cliSid = cliIds[0];
    const profiles = S.overview.cli.profiles;
    if (!profiles.some(p => p.id === S.prefs.profileId)) S.prefs.profileId = (profiles.find(p => p.loggedIn) || profiles[0] || { id: '' }).id;
    renderAgentSessions(); renderCliSessions(); renderControls();
    $('agent-model').textContent = S.overview.model && S.overview.model.connected ? `Gemini Web: ${S.overview.model.current || '?'}${S.overview.model.thinking ? ' · ' + S.overview.model.thinking : ''}` : 'Gemini Web: extension chưa kết nối trên máy tính';
  }
  async function refreshAll() {
    try {
      await refreshOverview();
      const [agent, cli] = await Promise.all([api(`/api/agent/${S.agentSid}`).catch(() => null), api(`/api/cli/${S.cliSid}`)]);
      S.agent = agent; S.cli = cli;
      renderAgent(); renderCli();
      if (S.prefs.profileId) loadModels(S.prefs.profileId);
    } catch (err) { if (err.message !== 'unauthorized') toast(err.message, true); }
  }
  async function loadModels(pid) {
    if (S.models[pid]) return renderControls();
    try { S.models[pid] = await api(`/api/cli-profile/${encodeURIComponent(pid)}/models`); } catch (err) { S.models[pid] = { models: [], efforts: [], note: err.message }; }
    renderControls();
  }
  // Hạn mức do máy tính tự đọc định kỳ và đẩy sang (sự kiện cli-quota), điện thoại không phải hỏi.
  function putQuota(id, entry) {
    if (!entry) delete S.quota[id];
    else S.quota[id] = entry.quota || { windows: [], note: entry.error };
  }

  /* ---------- CLI ---------- */
  const KIND_NAME = { codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode' };
  function profile() { return S.overview ? S.overview.cli.profiles.find(p => p.id === S.prefs.profileId) || null : null; }
  function renderCliSessions() {
    const sel = $('cli-session'); sel.textContent = '';
    const list = S.overview.cli.sessions.length ? S.overview.cli.sessions : [{ id: 'cli1', title: '' }];
    list.forEach((x, i) => sel.appendChild(option(x.id, x.title ? x.title.slice(0, 50) : `Phiên CLI ${i + 1}`, x.id === S.cliSid)));
  }
  function renderControls() {
    if (!S.overview) return;
    const p = profile();
    const ps = $('cli-profile'); ps.textContent = '';
    for (const kind of ['codex', 'agy', 'opencode']) {
      const g = el('optgroup'); g.label = `${KIND_NAME[kind]} CLI`;
      S.overview.cli.profiles.filter(x => x.kind === kind).forEach(x => g.appendChild(option(x.id, x.name + (x.loggedIn ? '' : ' (chưa đăng nhập)'), x.id === S.prefs.profileId)));
      ps.appendChild(g);
    }
    const m = p ? S.models[p.id] : null;
    const models = (m && m.models) || [];
    const modelId = p ? (S.prefs.model[p.id] ?? p.defaults.model ?? '') : '';
    const ms = $('cli-model'); ms.textContent = '';
    ms.appendChild(option('', 'Model mặc định', !modelId));
    models.forEach(x => ms.appendChild(option(x.id, x.label, x.id === modelId)));
    if (modelId && !models.some(x => x.id === modelId)) ms.appendChild(option(modelId, modelId, true));
    const cur = models.find(x => x.id === modelId);
    // Codex/OpenCode: mức suy nghĩ theo từng model; agy: một danh sách chung.
    const efforts = p && p.kind !== 'agy' ? ((cur && cur.efforts) || []) : ((m && m.efforts) || []);
    const effortRaw = p ? (S.prefs.effort[p.id] ?? (p.kind === 'codex' ? p.defaults.effort : '')) : '';
    const es = $('cli-effort'); es.textContent = '';
    es.appendChild(option('', 'Suy nghĩ: mặc định', !efforts.includes(effortRaw)));
    efforts.forEach(x => es.appendChild(option(x, `Suy nghĩ: ${x}`, x === effortRaw)));
    es.hidden = !efforts.length;
    $('cli-speed-wrap').hidden = !(p && p.kind === 'codex');
    $('cli-speed').checked = !!(p && (S.prefs.speed[p.id] ?? p.defaults.speed));
    renderQuota();
  }
  function renderQuota() {
    const box = $('cli-quota'); box.textContent = '';
    const p = profile(); const q = p && S.quota[p.id];
    if (!q) return;
    if (!q.windows || !q.windows.length) { box.appendChild(el('span', '', q.note || 'Chưa có dữ liệu hạn mức')); return; }
    for (const w of q.windows) {
      const stale = w.resetsAt && w.resetsAt <= Date.now();
      const left = stale ? 100 : Math.max(0, 100 - w.usedPercent);
      const s = el('span', 'q');
      s.appendChild(el('span', '', `${w.group ? w.group.split(' ')[0] + ' · ' : ''}${w.label}`));
      const tr = el('span', 'q-track'); const f = el('span', 'q-fill' + (left < 10 ? ' low' : left < 30 ? ' mid' : '')); f.style.width = `${left}%`; tr.appendChild(f); s.appendChild(tr);
      s.appendChild(el('span', '', `còn ${Math.round(left)}%`));
      box.appendChild(s);
    }
  }
  function renderCli() {
    const st = S.cli;
    $('cli-status').textContent = st ? ({ idle: '', running: 'đang chạy', done: 'xong', error: 'lỗi', cancelled: 'đã dừng' })[st.status] || '' : '';
    $('cli-status').className = 'status ' + (st ? st.status : '');
    const box = $('cli-log');
    stick(box, () => {
      box.textContent = '';
      if (!st || !st.items.length) { box.appendChild(el('div', 'empty', 'Giao việc cho Codex/Antigravity/OpenCode: CLI làm việc thẳng trong thư mục dự án trên máy tính.')); }
      else for (const it of st.items) { const n = cliItem(it); if (n) box.appendChild(n); }
      if (st?.status === 'done') renderChoices(box, st.choices);
      if (st && st.status === 'running') box.appendChild(el('div', 'working', 'CLI đang làm việc…'));
    });
    if (S.tab === 'cli') syncComposer();
  }
  const CHANGE = { add: ['+', 'Tạo'], update: ['✎', 'Sửa'], delete: ['×', 'Xoá'], rename: ['→', 'Đổi tên'] };
  function lineCount(added, removed) { const s = el('span', 'lines'); s.appendChild(el('span', 'plus', `+${added}`)); s.appendChild(el('span', 'minus', ` −${removed}`)); return s; }
  function changeRow(c) {
    const k = String(c.kind || '');
    const kind = /delete|remove/i.test(k) ? 'delete' : /move|rename/i.test(k) ? 'rename' : /^add|create/i.test(k) ? 'add' : 'update';
    const r = el('div', kind);
    r.appendChild(el('span', 'k', CHANGE[kind].join(' ')));
    r.appendChild(document.createTextNode((c.from ? `${c.from} → ` : '') + (c.path || '')));
    if (Number.isInteger(c.added) && Number.isInteger(c.removed)) r.appendChild(lineCount(c.added, c.removed));
    return r;
  }
  function cliItem(it) {
    if (it.role === 'user') { const d = el('div', 'it user', it.text); if (it.meta) d.appendChild(el('div', 'meta', it.meta)); return d; }
    if (it.role === 'assistant') { if (!(it.text || '').trim()) return null; const d = el('div', 'it'); d.appendChild(richText(it.text)); return d; }
    if (it.role === 'tool') {
      const d = el('details', 'tool' + (it.status === 'failed' ? ' failed' : ''));
      const s = el('summary', '', it.title || ''); if (it.status === 'running') s.appendChild(el('span', 'st', '…')); d.appendChild(s);
      if (it.detail) d.appendChild(el('pre', '', it.detail));
      return d;
    }
    if (it.role === 'file') {
      const d = el('div', 'it file');
      (it.changes && it.changes.length ? it.changes : [{ path: it.title, kind: '' }]).forEach(c => {
        d.appendChild(changeRow(c));
      });
      return d;
    }
    if (it.role === 'changes') {
      if (!it.changes || !it.changes.length) return null;
      const d = el('details', 'it file changes'); d.open = it.changes.length <= 8;
      const s = el('summary', '', `Thay đổi trong lượt này · ${it.total || it.changes.length} file`);
      const known = it.changes.filter(c => Number.isInteger(c.added) && Number.isInteger(c.removed));
      if (known.length) s.appendChild(lineCount(known.reduce((n, c) => n + c.added, 0), known.reduce((n, c) => n + c.removed, 0)));
      d.appendChild(s);
      it.changes.forEach(c => d.appendChild(changeRow(c)));
      return d;
    }
    if (it.role === 'plan') { const d = el('div', 'it plan'); (it.items || []).forEach(x => d.appendChild(el('div', x.status || (x.done ? 'done' : ''), `${x.done ? '✓' : x.status === 'in_progress' ? '▸' : '○'} ${x.text}`))); return d; }
    if (it.role === 'thinking') return null;
    return el('div', 'it ' + (it.role === 'error' ? 'error' : 'info'), it.text);
  }

  /* ---------- Agent ---------- */
  const AGENT_ST = { idle: '', running: 'đang chạy', waiting_approval: 'chờ duyệt', waiting_user: 'đang hỏi bạn', done: 'xong', error: 'lỗi', cancelled: 'đã dừng' };
  function renderAgentSessions() {
    const sel = $('agent-session'); sel.textContent = '';
    (S.overview.agents.length ? S.overview.agents : [{ id: 'main', goal: '' }]).forEach((a, i) => sel.appendChild(option(a.id, `${a.goal ? a.goal.slice(0, 50) : `Phiên Agent ${i + 1}`}${a.pending ? ` · ${a.pending} chờ duyệt` : ''}`, a.id === S.agentSid)));
  }
  function renderAgent() {
    const a = S.agent;
    $('agent-status').textContent = a ? AGENT_ST[a.status] || '' : '';
    $('agent-status').className = 'status ' + (a ? a.status : '');
    const pend = $('agent-pending'); pend.textContent = '';
    for (const p of (a && a.pending) || []) {
      const c = el('div', 'card');
      c.appendChild(el('div', 'card-title', p.kind === 'exec' ? 'Lệnh cần duyệt' : 'Thay đổi file cần duyệt'));
      c.appendChild(el('div', 'card-label', withTool(p.tool, p.label, ': ')));
      if (p.summary) c.appendChild(el('div', 'card-sum', p.summary));
      if (p.diff) c.appendChild(el('pre', 'diff', p.diff));
      const act = el('div', 'card-actions');
      const yes = el('button', 'btn primary', 'Duyệt'); yes.type = 'button'; yes.onclick = () => decide(p.id, 'approve', yes);
      const no = el('button', 'btn', 'Từ chối'); no.type = 'button'; no.onclick = () => decide(p.id, 'reject', no);
      act.append(yes, no); c.appendChild(act); pend.appendChild(c);
    }
    const box = $('agent-log');
    stick(box, () => {
      box.textContent = '';
      if (!a || !a.id) { box.appendChild(el('div', 'empty', 'Chưa có phiên Agent. Nhập mục tiêu để Agent (qua Gemini Web trên máy tính) tự đọc code, sửa file và chạy kiểm tra.')); }
      else {
        if (a.plan && a.plan.items.length) { const d = el('div', 'it plan'); a.plan.items.forEach(x => d.appendChild(el('div', x.status, `${x.status === 'done' ? '✓' : x.status === 'in_progress' ? '◐' : '○'} ${x.text}`))); box.appendChild(d); }
        for (const s of a.steps) { const n = agentStep(s); if (n) box.appendChild(n); }
        if (a.status === 'running' && a.liveText) { const d = el('div', 'it'); d.appendChild(richText(a.liveText)); box.appendChild(d); }
        if (a.status === 'waiting_user' && a.question) box.appendChild(el('div', 'it info', `Agent hỏi: ${a.choices?.prompt || a.question}`));
        if (a.status === 'waiting_user' || a.status === 'done') renderChoices(box, a.choices);
        if (a.error) box.appendChild(el('div', 'it error', a.error));
        if (a.status === 'running') box.appendChild(el('div', 'working', 'Agent đang làm việc…'));
      }
    });
    if (S.tab === 'agent') syncComposer();
  }
  function agentStep(s) {
    if (s.type === 'user') return el('div', 'it user', s.text);
    if (s.type === 'assistant') { if (!(s.text || '').trim()) return null; const d = el('div', 'it'); d.appendChild(richText(s.text)); return d; }
    if (s.type === 'tool' && s.tool === 'finish' && s.status === 'done') {
      // Hoàn thành: hiện như tin nhắn của agent (giống desktop), không phải thẻ tool.
      const d = el('div', 'it done');
      d.appendChild(el('div', 'done-head', '✓ Đã hoàn thành'));
      const txt = String(s.output || s.text || '').trim();
      d.appendChild(richText(txt && txt !== 'Hoàn thành.' ? txt : 'Agent đã hoàn thành nhiệm vụ.'));
      return d;
    }
    if (s.type === 'tool') {
      const failed = s.status === 'failed' || s.status === 'error' || s.status === 'rejected';
      const d = el('details', 'tool' + (failed ? ' failed' : ''));
      const sum = el('summary', '', withTool(s.tool, s.label, ' '));
      const stTxt = { running: '…', waiting_approval: 'chờ duyệt', rejected: 'bị từ chối', failed: 'lỗi', error: 'lỗi', skipped: 'bỏ qua' }[s.status];
      if (stTxt) sum.appendChild(el('span', 'st', stTxt));
      d.appendChild(sum);
      const body = [s.summary, s.text, s.output].filter(Boolean).join('\n');
      if (body) d.appendChild(el('pre', '', body));
      return d;
    }
    return el('div', 'it info', s.text);
  }
  async function decide(id, decision, btn) {
    btn.disabled = true;
    try { S.agent = await post(`/api/agent/${S.agentSid}/approve`, { id, decision }); renderAgent(); }
    catch (err) { toast(err.message, true); btn.disabled = false; }
  }

  /* ---------- khung nhập ---------- */
  function busy() { return S.tab === 'cli' ? !!(S.cli && S.cli.status === 'running') : !!(S.agent && (S.agent.status === 'running' || S.agent.status === 'waiting_approval')); }
  function syncComposer() {
    const b = busy();
    $('send').hidden = b; $('stop').hidden = !b;
    const a = S.agent;
    $('new-goal-wrap').hidden = !(S.tab === 'agent' && a && a.id);
    const p = profile();
    $('input').placeholder = S.tab === 'cli' ? (p ? `Giao việc cho ${KIND_NAME[p.kind] || 'CLI'} (${p.name})…` : 'Chọn profile CLI…')
      : (a && a.id && !$('new-goal').checked ? (a.status === 'waiting_user' ? 'Trả lời Agent…' : 'Giao thêm việc cho Agent…') : 'Mục tiêu cho Agent…');
  }
  function renderChoices(box, choices) {
    if (!choices) return;
    const list = el('div', 'reply-choices');
    list.appendChild(el('div', 'meta', choices.title || 'Chọn để trả lời ngay'));
    for (const text of choices.items) {
      const button = el('button', 'btn', text);
      button.type = 'button';
      button.onclick = () => send({ text, replyTo: choices.replyTo });
      list.appendChild(button);
    }
    box.appendChild(list);
  }
  async function send(choice) {
    const text = choice ? choice.text : $('input').value.trim();
    if (!text || $('send').disabled) return;
    const replyTo = choice?.replyTo;
    $('send').disabled = true;
    try {
      if (S.tab === 'cli') {
        const p = profile(); if (!p) throw new Error('Chưa chọn profile.');
        const sid = S.cliSid;
        const result = await post(`/api/cli/${sid}/send`, { prompt: text, replyTo, profileId: p.id, model: S.prefs.model[p.id] ?? p.defaults.model ?? '', effort: $('cli-effort').hidden ? '' : $('cli-effort').value, speed: p.kind === 'codex' && $('cli-speed').checked });
        if (sid !== S.cliSid) return;
        S.cli = result;
        renderCli();
      } else {
        const a = S.agent;
        const fresh = !choice && (!a || !a.id || $('new-goal').checked || a.status === 'idle');
        const sid = S.agentSid;
        const result = await post(`/api/agent/${sid}/${fresh ? 'start' : 'reply'}`, { text, replyTo });
        if (sid !== S.agentSid) return;
        S.agent = result;
        if (!choice) $('new-goal').checked = false;
        renderAgent();
      }
      if (!choice) { $('input').value = ''; autosize(); }
    } catch (err) { toast(err.message, true); }
    finally { $('send').disabled = false; }
  }
  async function stop() {
    try {
      if (S.tab === 'cli') { S.cli = await post(`/api/cli/${S.cliSid}/cancel`); renderCli(); }
      else { S.agent = await post(`/api/agent/${S.agentSid}/cancel`); renderAgent(); }
    } catch (err) { toast(err.message, true); }
  }
  function autosize() { const t = $('input'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, window.innerHeight * 0.4) + 'px'; }

  /* ---------- tab + sự kiện giao diện ---------- */
  function setTab(tab) {
    S.tab = tab; store.set('gps.remote.tab', tab);
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    $('view-cli').hidden = tab !== 'cli'; $('view-agent').hidden = tab !== 'agent';
    syncComposer();
  }
  document.querySelectorAll('.tab').forEach(b => { b.onclick = () => setTab(b.dataset.tab); });
  $('send').onclick = () => send();
  $('stop').onclick = stop;
  $('input').addEventListener('input', autosize);
  $('input').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
  $('new-goal').onchange = syncComposer;
  $('cli-session').onchange = async e => { S.cliSid = e.target.value; S.cli = await api(`/api/cli/${S.cliSid}`).catch(() => null); renderCli(); };
  $('agent-session').onchange = async e => { S.agentSid = e.target.value; S.agent = await api(`/api/agent/${S.agentSid}`).catch(() => null); renderAgent(); };
  $('cli-profile').onchange = e => { S.prefs.profileId = e.target.value; savePrefs(); renderControls(); loadModels(S.prefs.profileId); if (!S.quota[S.prefs.profileId]) loadQuota(S.prefs.profileId, false); syncComposer(); };
  $('cli-model').onchange = e => { const p = profile(); if (!p) return; S.prefs.model[p.id] = e.target.value; savePrefs(); renderControls(); };
  $('cli-effort').onchange = e => { const p = profile(); if (!p) return; S.prefs.effort[p.id] = e.target.value; savePrefs(); };
  $('cli-speed').onchange = e => { const p = profile(); if (!p) return; S.prefs.speed[p.id] = e.target.checked; savePrefs(); };
  $('cli-reset').onclick = async () => { if (busy() && S.tab === 'cli') return; try { S.cli = await post(`/api/cli/${S.cliSid}/reset`); renderCli(); } catch (err) { toast(err.message, true); } };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && token && !S.connected) { openStream(); refreshAll(); } });

  /* ---------- ghép nối ---------- */
  function showPair(msg) {
    if (streamAbort) { streamAbort.abort(); streamAbort = null; }
    store.del(TOKEN_KEY); token = '';
    $('app').hidden = true; $('pair').hidden = false; $('pair-err').textContent = msg || '';
  }
  async function connect() {
    $('pair').hidden = true; $('app').hidden = false;
    setTab(S.tab);
    await refreshAll();
    if (token) openStream();
  }
  $('pair-btn').onclick = () => {
    const v = $('pair-input').value.trim().replace(/^.*#k=/, '');
    if (!v) return;
    token = v; store.set(TOKEN_KEY, v); $('pair-input').value = '';
    connect();
  };
  if (token) connect(); else showPair('');
})();
