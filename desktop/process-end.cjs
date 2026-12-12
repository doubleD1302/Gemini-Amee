'use strict';
/**
 * Biết khi nào một tiến trình con THẬT SỰ xong, và dừng nó chắc chắn.
 * Sự kiện `close` của Node chỉ đến khi mọi tiến trình thừa hưởng stdout/stderr đã đóng ống. Lệnh để lại tiến trình nền
 * (Gradle daemon, adb server, dev server…) ⇒ tiến trình chính đã thoát mà `close` không bao giờ đến.
 */
const path = require('node:path');
const { spawn } = require('node:child_process');

const exited = child => !child || (child.exitCode ?? null) !== null || (child.signalCode ?? null) !== null;

/** Dừng cả cây tiến trình. Tiến trình đã thoát ⇒ không làm gì (mã tiến trình có thể đã được Windows cấp lại). */
function killTree(child) {
  if (exited(child)) return;
  const direct = () => { try { child.kill('SIGKILL'); } catch { /* đã thoát */ } };
  if (process.platform !== 'win32') { try { child.kill('SIGTERM'); } catch { direct(); } return; }
  try {
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
    const killer = spawn(exe, ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    killer.on('error', direct);
    killer.on('exit', code => { if (code && !exited(child)) direct(); });
  } catch { direct(); }
}

/**
 * Gọi `done(code)` đúng một lần khi `close` đến, hoặc khi tiến trình đã thoát và đầu ra lặng `quietMs` (tối đa `maxMs`).
 * Ống còn bị tiến trình nền giữ thì vẫn được đọc bỏ: đóng ống sẽ làm hỏng dev server đang ghi log vào đó.
 * @returns {() => void} chốt ngay (dùng khi đã yêu cầu dừng mà tiến trình không chịu thoát)
 */
function onProcessEnd(child, done, { quietMs = 300, maxMs = 3000 } = {}) {
  let ended = false, timer = null, code = null, deadline = 0;
  const end = () => {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    for (const s of [child.stdout, child.stderr]) {
      if (!s) continue;
      s.removeListener('data', onData);
      if (typeof s.unref === 'function') s.unref();   // không giữ Amee sống vì ống của tiến trình nền
    }
    done(code);
  };
  const arm = () => { clearTimeout(timer); timer = setTimeout(end, Math.max(0, Math.min(quietMs, deadline - Date.now()))); };
  const onData = () => { if (deadline && !ended) arm(); };
  for (const s of [child.stdout, child.stderr]) if (s) { s.on('data', onData); s.on('error', () => {}); }
  child.on('exit', c => { code = c; deadline = Date.now() + maxMs; if (!ended) arm(); });
  child.on('close', c => { code = c; end(); });
  return end;
}

module.exports = { killTree, onProcessEnd, exited };
