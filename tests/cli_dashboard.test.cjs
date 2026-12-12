'use strict';
// Dashboard Profile CLI: lịch sử hạn mức (desktop/cli-history.cjs) và các phép tính hiển thị (src/utils/cliDashboard.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { UsageHistory, pushPoint, dayKey } = require('../desktop/cli-history.cjs');
const { parseCodexRateLimits } = require('../desktop/cli-runner.cjs');
const ts = require('typescript');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
function loadTs(rel, req = () => ({})) {
  const out = ts.transpileModule(read(rel), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const m = { exports: {} }; new Function('module', 'exports', 'require', out)(m, m.exports, req);
  return m.exports;
}
const D = loadTs('src/utils/cliDashboard.ts', () => loadTs('src/utils/cliQuota.ts'));

const H = 3600e3, DAY = 24 * H;
const NOW = new Date(2026, 11, 12, 15, 0, 0).getTime();
const tmp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gps-hist-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const entry = (used, at, extra = {}) => ({ quota: { windows: [{ label: '5 giờ', usedPercent: used, resetsAt: at + 2 * H, ...extra }], at }, error: '', checkedAt: at });
const history = (dir, clock) => new UsageHistory({ file: path.join(dir, 'cli-usage.json'), parseWindows: parseCodexRateLimits, now: () => clock.t });
const agy = { id: 'agy:a', kind: 'agy', home: 'x' };

test('lịch sử: ghi từng lần đọc, gộp đoạn phẳng, lưu ra đĩa và đọc lại được', async t => {
  const dir = tmp(t), clock = { t: NOW };
  const h = history(dir, clock);
  for (const used of [10, 10, 10, 20]) { clock.t += 60e3; h.record('agy:a', entry(used, clock.t)); }
  h.record('agy:a', { ...entry(90, clock.t), error: 'mất mạng' });
  h.record('agy:a', entry(90, clock.t - H));              // số liệu cũ lấy từ nhật ký
  h.record('../x', entry(50, clock.t));
  h.addTokens('agy:a', { input_tokens: 1000, cached_input_tokens: 900, output_tokens: 50 });
  h.addTokens('codex:a', { input_tokens: 1000, output_tokens: 50 });
  h.flush();
  const s = await history(dir, clock).snapshot(agy);
  assert.deepEqual(s.series[0].points.map(p => p[1]), [90, 90, 80]);
  assert.equal(s.days.length, 7);
  assert.deepEqual(s.days[6], { day: dayKey(clock.t), tokens: 150 });
  const raw = JSON.parse(fs.readFileSync(path.join(dir, 'cli-usage.json'), 'utf8'));
  assert.deepEqual(Object.keys(raw.profiles), ['agy:a'], 'id lạ và token Codex (đã có trong nhật ký phiên) không được ghi');
});

test('lịch sử: OpenCode báo input đã trừ bộ nhớ đệm nên không trừ lần nữa', async t => {
  const h = history(tmp(t), { t: NOW });
  h.addTokens('opencode:a', { input_tokens: 100, cached_input_tokens: 900, output_tokens: 20 });
  assert.equal((await h.snapshot({ id: 'opencode:a', kind: 'opencode', home: 'x' })).days[6].tokens, 120);
});

test('lịch sử: file hỏng hoặc bị sửa tay không làm app lỗi, đăng nhập lại thì ngắt đường', async t => {
  const dir = tmp(t), file = path.join(dir, 'cli-usage.json'), clock = { t: NOW };
  fs.writeFileSync(file, '{hỏng');
  assert.deepEqual(history(dir, clock).data, {});
  fs.writeFileSync(file, JSON.stringify({ profiles: { 'codex:a b': {}, 'agy:a': { series: { k: { label: '5 giờ', points: [[NOW - H, 50, null], [NOW - 30 * DAY, 10, null], ['x', 1], [NOW - H, 900, null]] } }, tokens: { hack: 5 } } } }));
  const h = history(dir, clock);
  assert.deepEqual(Object.keys(h.data), ['agy:a']);
  assert.deepEqual(h.data['agy:a'].series.k.points, [[NOW - H, 50, null]]);
  assert.deepEqual(h.data['agy:a'].tokens, {});
  h.breakLine('agy:a');
  assert.equal(h.data['agy:a'].series.k.points.at(-1)[1], null);
  h.remove('agy:a');
  assert.deepEqual((await h.snapshot(agy)).series, []);
  h.flush();
});

test('lịch sử Codex: lấy phần trăm và token từ nhật ký phiên, không cộng lặp, không giữ nội dung', async t => {
  const dir = tmp(t), clock = { t: NOW }, home = path.join(dir, '.codex-a');
  const [y, m, d] = dayKey(NOW).split('-'), logs = path.join(home, 'sessions', y, m, d);
  fs.mkdirSync(logs, { recursive: true });
  const line = (min, used, total, last) => JSON.stringify({ timestamp: new Date(NOW - min * 60e3).toISOString(), type: 'event_msg', payload: { type: 'token_count',
    info: { total_token_usage: { input_tokens: total + 5000, cached_input_tokens: 5000, output_tokens: 0 }, last_token_usage: { input_tokens: last, cached_input_tokens: 0, output_tokens: 0 } },
    rate_limits: { primary: { used_percent: used, window_minutes: 300, resets_at: (NOW + H) / 1000 }, secondary: null } } });
  const secret = JSON.stringify({ timestamp: new Date(NOW).toISOString(), type: 'response_item', payload: { type: 'message', text: 'BÍ MẬT "token_count"' } });
  const file = path.join(logs, 'rollout-1.jsonl');
  fs.writeFileSync(file, [line(50, 10, 100, 100), secret, line(40, 12, 100, 100), line(30, 15, 250, 150), '{"token_count" hỏng'].join('\n'));
  fs.utimesSync(file, NOW / 1000, NOW / 1000);
  const h = history(dir, clock), p = { id: 'codex:a', kind: 'codex', home };
  const s = await h.snapshot(p);
  assert.deepEqual(s.series.map(x => [x.label, x.points.map(q => q[1])]), [['5 giờ', [90, 88, 85]]]);
  assert.equal(s.days[6].tokens, 250);
  assert.ok(!JSON.stringify([s, ...h._logs.values()]).includes('BÍ MẬT'));
  assert.ok(!JSON.stringify(s).includes(home), 'không đưa đường dẫn ra giao diện');
});

test('pushPoint bỏ điểm lùi thời gian và giữ hai đầu đoạn phẳng', () => {
  const a = [];
  for (const [t, v] of [[1, 50], [2, 50], [3, 50], [2, 10], [4, 40]]) pushPoint(a, t, v, null);
  assert.deepEqual(a.map(p => p.slice(0, 2)), [[1, 50], [3, 50], [4, 40]]);
});

test('đường biểu đồ: nhảy về 100% đúng giờ hồi, ngắt ở điểm null', () => {
  const segs = D.chartSegments([[0, 50, 10], [20, 95, 100], [30, null, null], [40, 80, null]], 60);
  assert.deepEqual(segs, [[[0, 50], [10, 50], [10, 100], [20, 95]], [[40, 80], [60, 80]]]);
  assert.equal(D.valueAt(segs, 5), 50);
  assert.equal(D.valueAt(segs, 15), 97.5);
  assert.equal(D.valueAt(segs, 35), null);
  assert.deepEqual(D.chartSegments([[0, 40, 10]], 20), [[[0, 40], [10, 40], [10, 100], [20, 100]]], 'đã qua giờ hồi mà chưa đọc lại');
  // Amee đóng nhiều giờ: chỉ vẽ phần biết chắc, không kéo đường chéo qua khoảng trống.
  assert.deepEqual(D.chartSegments([[0, 97, H], [9 * H, 84, 10 * H]], 9 * H), [[[0, 97], [H, 97], [H, 100]], [[9 * H, 84]]]);
  assert.deepEqual(D.chartSegments([[0, 80, null], [9 * H, 80, null]], 9 * H), [[[0, 80], [9 * H, 80]]], 'số không đổi thì nối được');
});

test('dự báo: cạn trước giờ hồi, đủ tới giờ hồi, không tiêu, chưa đủ số liệu', () => {
  const s = points => ({ label: '5 giờ', group: '', points });
  const falling = s([[NOW - H, 80, NOW + 3 * H], [NOW, 40, NOW + 3 * H]]);
  const out = D.forecast(falling, 40, NOW + 3 * H, NOW);
  assert.equal(out.state, 'runout');
  assert.equal(Math.round((out.at - NOW) / 60e3), 60);
  const safe = D.forecast(falling, 40, NOW + H / 2, NOW);
  assert.deepEqual([safe.state, safe.atReset], ['safe', 20]);
  assert.equal(D.forecast(s([[NOW - H, 40, null], [NOW, 40, null]]), 40, null, NOW).state, 'idle');
  assert.equal(D.forecast(falling, 0, null, NOW).state, 'empty');
  assert.equal(D.forecast(s([[NOW - 60e3, 50, null]]), 45, null, NOW), null);
  assert.equal(D.forecast(undefined, 45, null, NOW), null);
  // Vừa hồi: không lấy mức tiêu của chu kỳ trước, kể cả khi số sau thấp hơn số trước.
  assert.equal(D.forecast(s([[NOW - 20 * H, 97, NOW - 16 * H], [NOW - 60e3, 84, NOW + H]]), 84, NOW + H, NOW), null);
  assert.equal(D.forecast(s([[NOW - H, 5, null], [NOW - 120e3, 100, null], [NOW, 99, null]]), 99, null, NOW), null);
});

const prof = (id, loggedIn = true) => ({ id, name: id.split(':')[1], loggedIn });
const quota = (five, week, weekReset = 5 * DAY) => ({ quota: { at: NOW, windows: [{ label: '5 giờ', usedPercent: 100 - five, resetsAt: NOW + 2 * H }, { label: 'Tuần', usedPercent: 100 - week, resetsAt: NOW + weekReset }] }, error: '', checkedAt: NOW });

test('gợi ý profile: còn nhiều nhất, ưu tiên hạn mức tuần sắp hồi, bỏ profile cạn/đang chạy/chưa đăng nhập', () => {
  const list = [prof('codex:a'), prof('codex:b'), prof('codex:c', false), prof('codex:d')];
  const q = { 'codex:a': quota(60, 70), 'codex:b': quota(50, 50, 6 * H), 'codex:c': quota(100, 100), 'codex:d': quota(5, 90) };
  const r = D.recommend(list, q, NOW);
  assert.deepEqual([r.id, r.reason, r.left], ['codex:b', 'expiring', 50]);
  assert.deepEqual([D.recommend(list, q, NOW, ['codex:b']).id, D.recommend(list, q, NOW, ['codex:b']).reason], ['codex:a', 'most']);
  assert.equal(D.recommend([prof('codex:d')], q, NOW), null);
});

test('cửa sổ đại diện và tổng: nhóm model còn nhiều nhất, qua giờ hồi là đầy', () => {
  const q = { windows: [{ group: 'G', label: 'Tuần', usedPercent: 97, resetsAt: NOW + DAY }, { group: 'G', label: '5 giờ', usedPercent: 1, resetsAt: NOW + H }, { group: 'C', label: 'Tuần', usedPercent: 100, resetsAt: NOW + DAY }], at: NOW };
  assert.deepEqual(D.pickWindow(q, 'now', NOW), { left: 3, resetsAt: NOW + DAY, label: 'Tuần', group: 'G' });
  assert.equal(D.pickWindow(q, '5 giờ', NOW).left, 99);
  assert.deepEqual(D.pickWindow({ windows: [{ label: '5 giờ', usedPercent: 90, resetsAt: NOW - 1 }], at: NOW }, 'now', NOW), { left: 100, resetsAt: null, label: '5 giờ', group: '' });
  assert.equal(D.pickWindow({ windows: [], at: null }, 'now', NOW), null);
  assert.deepEqual(D.pool([prof('codex:a'), prof('codex:b')], { 'codex:a': quota(60, 70), 'codex:b': quota(20, 50) }, 'now', NOW), { avg: 40, full: 0.8, count: 2 });
  assert.equal(D.pool([prof('codex:a')], {}, 'now', NOW), null);
});

test('lịch hồi: xếp theo giờ, nhãn đè nhau thì xuống hàng, bỏ tài khoản còn đầy', () => {
  const list = ['a', 'b', 'c'].map(n => prof(`codex:${n}`));
  const r = D.resetTimeline(list, { 'codex:a': quota(50, 90), 'codex:b': quota(40, 90), 'codex:c': quota(100, 100) }, '5 giờ', NOW);
  assert.deepEqual(r.items.map(i => [i.name, i.lane, i.gain]), [['a', 0, 50], ['b', 1, 60]]);
  assert.equal(r.span, 5 * H);
  assert.equal(r.lanes, 2);
});
