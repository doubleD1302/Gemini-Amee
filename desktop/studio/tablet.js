'use strict';
const $ = (q) => document.querySelector(q);
const canvas = $('canvas'),
  g = canvas.getContext('2d'),
  stage = $('main');
const token = location.hash.slice(1);
history.replaceState(null, '', '/');
const auth = { Authorization: 'Bearer ' + token };
let en = false,
  rev = 0,
  target = 0,
  ready = false,
  w = 1,
  h = 1,
  base,
  active,
  erasing = false,
  stylus = false,
  sending = false,
  ended = false;
let pauseUntil = 0;
const queue = [];
const tr = (vi, english) => (en ? english : vi);
function status(text, ok = false) {
  $('#status').textContent = text;
  $('#status').classList.toggle('ok', ok);
}
function message() {
  if (Date.now() < pauseUntil) return;
  if (!ready) status(tr('Đang tạm dừng · kiểm tra máy tính', 'Paused · check computer'));
  else status(queue.length ? tr('Đang đồng bộ…', 'Syncing…') : tr('Đã kết nối USB', 'USB connected'), true);
}
function fit() {
  const scale = Math.min((stage.clientWidth - 12) / w, (stage.clientHeight - 12) / h);
  canvas.style.width = Math.floor(w * scale) + 'px';
  canvas.style.height = Math.floor(h * scale) + 'px';
}
new ResizeObserver(fit).observe(stage);
function tool(erase) {
  erasing = erase;
  $('#pen').classList.toggle('on', !erase);
  $('#erase').classList.toggle('on', erase);
}
$('#pen').onclick = () => tool(false);
$('#erase').onclick = () => tool(true);
$('#full').onclick = () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.();
};
$('#stylus').onclick = (e) => {
  stylus = !stylus;
  e.target.setAttribute('aria-pressed', String(stylus));
  e.target.classList.toggle('on', stylus);
};
$('#size').oninput = () => {
  $('output').value = $('#size').value + ' px';
};
const inks = ['#242539', '#654cb7', '#2786d1', '#28a78d', '#edb23e', '#e57545', '#d34f76', '#ffffff'];
function color() {
  for (const b of $('#swatches').children) b.classList.toggle('active', b.value === $('#color').value);
  tool(false);
}
for (const c of inks) {
  const b = document.createElement('button');
  b.value = c;
  b.style.background = c;
  b.setAttribute('aria-label', c);
  b.onclick = () => {
    $('#color').value = c;
    color();
  };
  $('#swatches').append(b);
}
$('#color').oninput = color;
color();
function paint(s, i) {
  const a = s.points[Math.max(0, i - 1)],
    b = s.points[i];
  g.strokeStyle = s.erase ? '#fff' : s.color;
  g.lineCap = g.lineJoin = 'round';
  g.lineWidth = Math.max(0.5, (s.size * (0.25 + 0.75 * b[2]) * canvas.width) / w);
  g.beginPath();
  g.moveTo(a[0] * canvas.width, a[1] * canvas.height);
  g.lineTo(b[0] * canvas.width + 0.001, b[1] * canvas.height);
  g.stroke();
}
function redraw() {
  g.clearRect(0, 0, canvas.width, canvas.height);
  if (base) g.drawImage(base, 0, 0);
  for (const s of [...queue, active]) if (s?.points && s.target === target) s.points.forEach((_, i) => paint(s, i));
}
function point(e) {
  const r = canvas.getBoundingClientRect(),
    unit = (v) => Math.min(1, Math.max(0, v));
  return [
    unit((e.clientX - r.left) / r.width),
    unit((e.clientY - r.top) / r.height),
    e.pointerType === 'pen' ? unit(e.pressure || 0.35) : 1,
  ];
}
canvas.onpointerdown = (e) => {
  if (!ready || active || queue.length >= 30 || (stylus && e.pointerType !== 'pen') || !e.isPrimary) return;
  e.preventDefault();
  canvas.setPointerCapture(e.pointerId);
  active = {
    kind: 'stroke',
    pointer: e.pointerId,
    points: [point(e)],
    size: Number($('#size').value),
    color: $('#color').value,
    erase: erasing || e.button === 5,
    target,
  };
  paint(active, 0);
};
canvas.onpointermove = (e) => {
  if (active?.pointer !== e.pointerId) return;
  const list = e.getCoalescedEvents?.();
  for (const v of list?.length ? list : [e]) {
    if (active.points.length >= 4095) break;
    active.points.push(point(v));
    paint(active, active.points.length - 1);
  }
};
canvas.onpointerup = (e) => {
  if (active?.pointer !== e.pointerId) return;
  active.points.push(point(e));
  paint(active, active.points.length - 1);
  queue.push(active);
  active = null;
  void send();
};
canvas.onpointercancel = canvas.onlostpointercapture = (e) => {
  if (active?.pointer === e.pointerId) {
    active = null;
    redraw();
  }
};
for (const kind of ['undo', 'redo']) {
  const button = $('#' + kind);
  button.onclick = () => {
    if (ready && !active && queue.length < 30) {
      queue.push({ kind, target });
      void send();
    }
  };
  // A touch immediately after a long pen stroke can end without a synthetic
  // click. Handle the release once and leave mouse and keyboard clicks intact.
  button.addEventListener('touchend', e => {
    if (!e.cancelable || e.changedTouches.length !== 1) return;
    e.preventDefault();
    const touch = e.changedTouches[0];
    if (!e.touches.length && button.contains(document.elementFromPoint(touch.clientX, touch.clientY))) button.click();
  }, { passive: false });
}
async function send() {
  if (sending) return;
  sending = true;
  while (queue.length) {
    const item = queue[0];
    try {
      const r = await fetch('/input', {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify(item),
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw Error();
    } catch {
      status(tr('Chưa ghi được nét · xem lại tranh', 'Could not apply · check drawing'));
      pauseUntil = Date.now() + 3000;
    }
    queue.shift();
    rev = 0;
  }
  sending = false;
}
function translate() {
  document.documentElement.lang = 'en';
  for (const [id, title] of Object.entries({
    pen: 'Pen',
    erase: 'Erase',
    undo: '↶ Undo',
    redo: '↷ Redo',
    stylus: 'Pen only',
  }))
    $('#' + id).textContent = title;
  for (const [id, title] of Object.entries({ full: 'Full screen', size: 'Brush size', color: 'Color' }))
    $('#' + id).setAttribute('aria-label', title);
}
async function poll() {
  try {
    const r = await fetch('/frame', {
      headers: { ...auth, 'X-Revision': String(rev) },
      signal: AbortSignal.timeout(4000),
    });
    if (!en && r.headers.get('X-Lang') === 'en') {
      en = true;
      translate();
    }
    if (r.status === 403) {
      ended = true;
      throw Error();
    }
    if (!r.ok) throw Error();
    if (r.status === 200) {
      const image = await createImageBitmap(await r.blob());
      const next = Number(r.headers.get('X-Target'));
      ready = r.headers.get('X-Ready') === '1';
      if (target !== next || !ready) active = null;
      target = next;
      [w, h] = r.headers.get('X-Size').split('x').map(Number);
      rev = Number(r.headers.get('X-Revision'));
      base?.close();
      base = image;
      canvas.width = base.width;
      canvas.height = base.height;
      fit();
      redraw();
    }
    message();
  } catch {
    ready = false;
    active = null;
    rev = 0;
    status(tr('Mất kết nối · mở lại từ Amee', 'Disconnected · reopen in Amee'));
    base?.close();
    base = null;
    g.clearRect(0, 0, canvas.width, canvas.height);
  }
  if (!ended) setTimeout(poll, document.hidden ? 1700 : ready ? 130 : 450);
}
void poll();
