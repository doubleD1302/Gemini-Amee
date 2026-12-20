'use strict';
/**
 * Vòng lặp agent: gửi prompt qua bridge → chờ Gemini trả lời → parse khối gps-tool →
 * chạy tool đọc ngay, tool sửa/chạy lệnh chờ người dùng duyệt → gửi KẾT QUẢ ngược lại → lặp.
 *
 * An toàn:
 *  - run_command LUÔN cần duyệt (kể cả khi bật tự duyệt sửa file).
 *  - Khối tool bị cắt giữa chừng không bao giờ được thực thi.
 *  - Nội dung trả về từ tool được gắn nhãn là dữ liệu không đáng tin trong prompt.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { EventEmitter } = require('node:events');
const protocol = require('./agent-protocol.cjs');
const { agentChoices, checkChoice } = require('./reply-choices.cjs');
const { planDelivery, DEFAULT_THRESHOLD: DEFAULT_DELIVERY_THRESHOLD } = require('./delivery.cjs');
const { checkAttempt, repeatNote } = require('./build-history.cjs');
const projectHints = require('./project-hints.cjs');
const { ContextMeter, Ledger } = require('./context.cjs');
const { unifiedDiff, diffExtras } = require('./diff.cjs');
const { countDone } = require('./plan.cjs');
const attachmentsLib = require('./attachments.cjs');
const { normalizeReplyLanguage } = require('./language.cjs');

const MAX_STEPS_KEPT = 200;
const LANGUAGE_CHANGED_REASON = 'đã đổi ngôn ngữ trả lời';
const FOLDERS_CHANGED_REASON = 'danh sách thư mục đang mở đã thay đổi';
/** Tiền tố thư mục mở kèm của một đường dẫn ('' = thư mục chính). */
const folderOf = rel => /^([\w.-]{2,64}):\//.exec(String(rel || '').replace(/\\/g, '/'))?.[1] || '';
/** Khoá + nhãn của một lệnh kiểm tra; lệnh ở thư mục chính giữ nguyên như trước. */
const checkKey = c => c.folder ? `${c.command} [${c.folder}]` : c.command;
const CHECK_OUTPUT_DIRS = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', 'out', 'target', '.next', 'coverage', '.cache']);
const CONVERSATION_RE = /^https:\/\/gemini\.google\.com\/(?:u\/\d+\/)?app\/[A-Za-z0-9_-]+/;

function clip(s, n) { return protocol.clip(s, n); }
let seq = 0;
const uid = p => `${p}_${Date.now().toString(36)}_${(++seq).toString(36)}`;

/** Đoạn dữ liệu được phép chuyển sang tệp .txt (file ghim, tệp người dùng đính kèm). */
function dataSections(pins, attText, chatText) {
  return [
    pins && { label: 'File đã ghim', text: pins },
    attText && { label: 'Tệp người dùng đính kèm', text: attText },
    chatText && { label: 'Lịch sử cuộc trò chuyện Chat', text: chatText }
  ].filter(Boolean);
}

class AgentRunner extends EventEmitter {
  /**
   * @param deps { bridge, workspace, tools, checkpoints, getRoot, maxTurns }
   */
  constructor(deps) {
    super();
    this.bridge = deps.bridge;
    this.ws = deps.workspace;
    this.tools = deps.tools;
    this.checkpoints = deps.checkpoints;
    this.getRoot = deps.getRoot;
    this.maxTurns = deps.maxTurns || 25;
    this.setReplyLanguage(deps.replyLanguage);
    this.detectChecks = deps.detectChecks || null; // tuỳ chọn, để test ghi đè
    this.slot = deps.slot || '';                   // '' = phiên chính; 's2','s3'... = phiên song song (lưu bền riêng)
    this.bridgeSession = deps.bridgeSession || this.slot || 'main';
    this.isMulti = deps.isMulti || (() => false);
    // Cách gửi prompt dài (Cài đặt): { mode: 'auto'|'inline'|'file', threshold }. Xem desktop/delivery.cjs.
    this.deliveryPolicy = typeof deps.deliveryPolicy === 'function' ? deps.deliveryPolicy : () => ({ mode: 'auto', threshold: DEFAULT_DELIVERY_THRESHOLD });  // true khi có >1 phiên: extension được phép tự chuyển sang đúng cuộc trò chuyện
    this.preview = deps.preview || null;           // WebPreview (tuỳ chọn): xem trước localhost + chụp màn hình; luôn cần duyệt
    this.terminal = deps.terminal || null;         // TerminalManager (tuỳ chọn): tiến trình nền; start/send luôn cần duyệt
    this.rules = deps.rules || null;               // RulesStore (tuỳ chọn): quy tắc/kỹ năng .gps đã được người dùng duyệt
    this.sessions = deps.sessions || null;         // SessionStore (tuỳ chọn): lưu bền phiên theo project, NGOÀI project
    this._runRoot = null;
    this._persistTimer = null;
    this._disposed = false;
    this._rotateReason = '';
    // Mặc định theo cài đặt "Agent tự ghi/tạo file" (chỉ thao tác sửa/tạo file; tool exec luôn cần duyệt).
    this.defaultAutoEdits = deps.defaultAutoEdits === true;
    // Chế độ toàn quyền (cài đặt autoRunCommands): run_command/process_start/process_send chạy KHÔNG cần duyệt,
    // trừ lệnh nguy hiểm (tools.dangerousCommand). preview_*, git_commit vẫn luôn cần duyệt.
    this.defaultAutoExec = deps.defaultAutoExec === true;
    this.policy = { autoEdits: this.defaultAutoEdits, autoExec: this.defaultAutoExec };
    this.meter = new ContextMeter(deps.contextBudgetChars || undefined);
    this.ledger = new Ledger();
    this.steps = [];
    this.pending = [];
    this.attachments = [];   // tệp đính kèm chờ gửi ở tin nhắn kế tiếp (chỉ trong bộ nhớ, không lưu bền)
    this.queue = [];
    this.worktreeInfo = deps.worktreeInfo || null;   // thông tin git worktree cô lập cho phiên song song (nếu có)
    this._digest = [];
    this._resetRun();
    this._lastEmit = 0;
    this._emitTimer = null;
    this._onJob = job => this.handleJob(job);
    this.bridge.on('job', this._onJob);
  }
  dispose() {
    this.bridge.removeListener('job', this._onJob);
    clearTimeout(this._emitTimer);
    this.flushSession();
    this._disposed = true;
    this._abort?.abort();
    if (this._waiter) this._waiter.resolve({ status: 'cancelled' });
    for (const entry of [...this.pending]) if (entry.source === 'agent') this._settle(entry, 'reject');
  }

  _resetRun() {
    this.run = { id: null, goal: '', status: 'idle', turn: 0, conversationUrl: null, jobId: null, liveText: '', error: '', question: '', plan: null };
    this._running = false;
    this._waiter = null;
    this._abort = null;
    this._lastPrompt = null;
    this._systemPrompt = '';
    this._milestone = null;
    this._stageGoal = '';
    this._needsChecks = false;
    this._dirtyFolders = new Set();   // thư mục có thay đổi cần kiểm tra trước khi hoàn thành ('' = thư mục chính)
    this._checked = new Map();
    this.run.requirements = '';
    this._sentRequirements = '';
    this._chatHistoryText = '';
    this._steer = [];          // tin nhắn "Gửi ngay" chờ chèn vào lần gửi kế tiếp (chỉ trong bộ nhớ)
    this._interrupted = false; // câu trả lời Gemini vừa bị ngắt để gửi ngay
  }

  _newMilestone(label) {
    this._stageGoal = String(label || '');
    const clean = clip(String(label || '').replace(/\s+/g, ' ').trim(), 120);
    this._milestone = { id: uid('ms'), label: clean || 'Yêu cầu' };
    return this._milestone;
  }

  /* ---------- trạng thái ---------- */
  snapshot() {
    return {
      ...this.run,
      attachments: this.attachments.map(attachmentsLib.publicInfo),
      queue: this.queue.map(q => ({ id: q.id, text: q.text, createdAt: q.createdAt })),
      worktree: this.worktreeInfo ? { ...this.worktreeInfo } : null,
      plan: this.run.plan ? { items: this.run.plan.items.map(i => ({ ...i })), updatedAt: this.run.plan.updatedAt } : null,
      maxTurns: this.maxTurns,
      policy: { ...this.policy },
      context: this.meter.snapshot(),
      steps: this.steps.slice(-MAX_STEPS_KEPT),
      pending: this.pending.map(p => ({ id: p.id, tool: p.tool, label: p.label, summary: p.summary, diff: p.diff, view: p.view, line: p.line, group: p.group || null, kind: p.kind, source: p.source, createdAt: p.createdAt }))
    };
  }
  emitState(throttle = false) {
    this._schedulePersist();
    if (throttle) {
      const now = Date.now();
      if (now - this._lastEmit < 250) {
        if (!this._emitTimer) this._emitTimer = setTimeout(() => { this._emitTimer = null; this.emitState(); }, 260);
        return;
      }
    }
    this._lastEmit = Date.now();
    this.emit('state', this.snapshot());
  }
  setStatus(status, extra = {}, suggestions = null) {
    Object.assign(this.run, { status }, extra);
    this.run.choices = agentChoices(this.run, this.steps, suggestions);
    this.emitState();
  }
  pushStep(step) {
    const s = { id: uid('s'), at: Date.now(), ...step };
    this.steps.push(s);
    if (this.steps.length > MAX_STEPS_KEPT * 2) this.steps.splice(0, this.steps.length - MAX_STEPS_KEPT);
    this.emitState();
    return s;
  }
  /** Đổi mặc định (từ Cài đặt) và áp dụng ngay cho phiên này. */
  setDefaultAutoEdits(on) {
    this.defaultAutoEdits = on === true;
    this.setPolicy({ autoEdits: this.defaultAutoEdits });
  }
  setDefaultAutoExec(on) {
    this.defaultAutoExec = on === true;
    this.setPolicy({ autoExec: this.defaultAutoExec });
  }
  setPolicy(p) {
    if (p && typeof p.autoEdits === 'boolean') this.policy.autoEdits = p.autoEdits;
    if (p && typeof p.autoExec === 'boolean') this.policy.autoExec = p.autoExec;
    this.emitState();
    return { ...this.policy };
  }

  /* ---------- bridge ---------- */
  handleJob(job) {
    if (!job || job.id !== this.run.jobId) return;
    if (job.conversationUrl && CONVERSATION_RE.test(job.conversationUrl)) this.run.conversationUrl = job.conversationUrl.match(CONVERSATION_RE)[0];
    if (job.status === 'streaming' || job.status === 'sent') {
      if (job.status === 'streaming') this.run.liveText = job.answer || '';
      this.emitState(true);
    }
    if (['final', 'error', 'cancelled'].includes(job.status) && this._waiter && this._waiter.id === job.id) {
      const w = this._waiter;
      this._waiter = null;
      w.resolve(job);
    }
  }
  _waitFor(jobId) {
    const existing = this.bridge.getJob(jobId);
    if (existing && ['final', 'error', 'cancelled'].includes(existing.status)) return Promise.resolve(this.bridge.publicJob(existing));
    return new Promise(resolve => { this._waiter = { id: jobId, resolve }; });
  }
  async _sendAndWait(prompt, { newChat, attachments, parts, data, forceFile }, signal) {
    const requirements = this.run.requirements;
    const includeRequirements = newChat ? Boolean(requirements) : requirements !== this._sentRequirements;
    this._lastPrompt = { prompt, newChat, attachments, parts, data };
    if (includeRequirements) {
      const section = requirements
        ? '\n\n## Yêu cầu xuyên suốt do người dùng ghim (danh sách hiện hành)\n' + requirements
        : '\n\nNgười dùng đã bỏ toàn bộ yêu cầu ghim trước đó.';
      prompt += section;
      parts = { ...parts, user: (parts?.user || 0) + section.length };
    }
    this.run.liveText = '';
    // Prompt dài (hoặc gửi lại sau khi treo): chuyển file ghim / tệp đính kèm văn bản sang tệp .txt; system prompt + yêu cầu ở lại ô chat.
    const plan = planDelivery(prompt, { ...this.deliveryPolicy(), data, force: !!forceFile });
    const fileDelivery = plan.mode === 'file' ? { prompt: plan.prompt, file: plan.file } : null;
    if (fileDelivery) this.pushStep({ type: 'info', text: `Prompt dài → gửi phần dữ liệu thành tệp đính kèm ${plan.file.name} (${plan.movedChars.toLocaleString('vi-VN')} ký tự).` });
    const job = this.bridge.enqueue(this.run.goal.slice(0, 120), prompt, [], {
      kind: 'agent', newChat, expectConversation: newChat ? null : this.run.conversationUrl, attachments, fileDelivery,
      session: this.bridgeSession, navigate: !!this.isMulti()
    });
    this._sentRequirements = requirements;
    this.run.jobId = job.id;
    if (newChat) this.meter.startChat(prompt.length, parts); else this.meter.addSent(prompt.length, parts);
    this.setStatus('running');
    this.flushSession();
    const result = await this._waitFor(job.id);
    signal.throwIfAborted();
    if (['error', 'interrupted'].includes(result?.status) && includeRequirements) this._sentRequirements = null;
    if (result && result.answer) this.meter.addReceived(String(result.answer).length);
    this.emitState();
    return result;
  }

  /** Phân bổ cho prompt bắt đầu bằng system prompt: các phần của system prompt + `restKey` cho phần còn lại. */
  _withSystem(prompt, restKey, extra = {}) {
    const hasSys = !!this._systemPrompt && prompt.startsWith(this._systemPrompt);
    const sp = hasSys ? (this._sysParts || { system: this._systemPrompt.length }) : {};
    const used = Object.values(sp).reduce((a, b) => a + b, 0) + Object.values(extra).reduce((a, b) => a + b, 0);
    return { ...sp, ...extra, [restKey]: Math.max(0, prompt.length - used) };
  }
  /** Bản tóm tắt để mở chat Gemini mới: mục tiêu + sổ tiến độ (kèm bản đồ mã) do ứng dụng ghi + việc cần xử lý ngay. */
  _buildRecap(followUp, reason) {
    const ledgerText = this.ledger.render(this.run.plan, { root: this._runRoot || this.getRoot() });
    const follow = String(followUp || '');
    // Phần dữ liệu của bản tóm tắt (sổ tiến độ + bản đồ mã, việc cần xử lý ngay) — dùng khi phải gửi bản tóm tắt bằng tệp .txt.
    // Lịch sử Chat mang sang (nếu có) đi theo mọi lần mở chat mới của lượt chạy này, để Gemini không mất bối cảnh ban đầu.
    const chatText = this._chatHistoryText || '';
    this._recapData = [
      ledgerText && { label: 'Sổ tiến độ và bản đồ mã', text: ledgerText },
      follow && { label: 'Việc cần xử lý ngay', text: follow.length <= 24000 ? follow : protocol.clip(follow, 24000) },
      chatText && { label: 'Lịch sử cuộc trò chuyện Chat', text: chatText }
    ].filter(Boolean);
    return protocol.buildRecap({
      systemPrompt: this._systemPrompt, goal: this._stageGoal && this._stageGoal !== this.run.goal
        ? `${this.run.goal}\n\nChặng hiện tại: ${this._stageGoal}` : this.run.goal, steps: this._digest,
      ledgerText, followUp, maxFollowUp: 24000, reason
    }) + chatText;
  }
  _makeSystemPrompt(root) {
    const index = this.ws.scanProject(root);
    let checks = [];
    try { checks = this._detectChecks(root); } catch { checks = []; }
    let rulesInfo = { text: '', status: 'none', skills: 0, hasRules: false };
    try { if (this.rules) rulesInfo = this.rules.promptSection(root); } catch { /* quy tắc hỏng không được làm hỏng phiên */ }
    const specs = this.tools.specs();
    const tree = this.ws.buildCondensedTree(index.files, 3500);
    const systemPrompt = protocol.buildSystemPrompt({
      projectRules: rulesInfo.text, checks, specs, projectName: index.name, fileCount: index.files.length, truncated: index.truncated, tree,
      replyLanguage: this.replyLanguage, folders: protocol.describeFolders(index.extras)
    });
    this._promptReplyLanguage = this.replyLanguage;
    this._promptFolders = this._folderList(root);
    // Phân bổ ký tự của system prompt cho bảng "Ngữ cảnh" (phần còn lại là chỉ dẫn chung).
    const toolDefs = protocol.describeTools(specs).length, rules = String(rulesInfo.text || '').length, treeLen = String(tree || '').length;
    this._sysParts = { toolDefs, rules, tree: treeLen, system: Math.max(0, systemPrompt.length - toolDefs - rules - treeLen) };
    return { systemPrompt, checks, rulesInfo };
  }
  _folders(root) { return this.ws.extraFolders ? this.ws.extraFolders(root) : []; }
  _folderList(root) { return this._folders(root).map(f => `${f.alias}=${f.root}${f.readOnly ? '!' : ''}`).join('|'); }
  /** Tên chuẩn của thư mục mở kèm chứa một đường dẫn ('' = thư mục chính); không phụ thuộc chữ hoa/thường model gõ. */
  _pathFolder(root, rel) { return folderOf(rel) ? folderOf(this.ws.locate(root, rel).prefix) : ''; }
  /** Thư mục thật của một thư mục mở kèm ('' = thư mục chính). */
  _folderRoot(root, folder) { return folder ? this.ws.folderRoot(root, folder).root : root; }
  /** Lệnh kiểm tra của thư mục chính và của từng thư mục mở kèm ghi được. */
  _detectChecks(root) {
    const detect = this.detectChecks || projectHints.detectCheckCommands;
    const checks = [...(detect(root) || [])];
    for (const f of this._folders(root)) {
      if (!f.readOnly) checks.push(...(detect(f.root) || []).map(c => ({ ...c, folder: f.alias })));
    }
    return checks;
  }
  /** Báo trên timeline việc quy tắc project có được nạp hay không (để người dùng không bất ngờ). */
  _noteRules(rulesInfo) {
    if (rulesInfo.status === 'trusted') this.pushStep({ type: 'info', text: `Đã nạp quy tắc project đã duyệt (${rulesInfo.hasRules ? '.gps/rules.md' : 'không có rules.md'}${rulesInfo.skills ? ` + ${rulesInfo.skills} kỹ năng` : ''}).` });
    else if (rulesInfo.status === 'review') this.pushStep({ type: 'info', text: 'Project có thư mục .gps (quy tắc/kỹ năng) nhưng nội dung CHƯA được bạn duyệt hoặc đã đổi sau khi duyệt → KHÔNG được nạp cho agent. Xem và duyệt ở mục "Quy tắc & kỹ năng của project".' });
  }

  /* ---------- lưu bền phiên ---------- */
  _schedulePersist() {
    if (!this.sessions || this._disposed || this._persistTimer) return;
    this._persistTimer = setTimeout(() => { this._persistTimer = null; this.flushSession(); }, 400);
    if (this._persistTimer.unref) this._persistTimer.unref();
  }
  _exportSession() {
    return {
      savedAt: Date.now(),
      queue: this.queue,
      milestone: this._milestone,
      stageGoal: this._stageGoal,
      needsChecks: this._needsChecks,
      requirements: this.run.requirements,
      run: { id: this.run.id, goal: this.run.goal, status: this.run.status, turn: this.run.turn, conversationUrl: this.run.conversationUrl, error: this.run.error, question: this.run.question, choices: this.run.choices },
      plan: this.run.plan,
      steps: this.steps.slice(-MAX_STEPS_KEPT).map(({ view, ...rest }) => rest),
      digest: this._digest.slice(-60),
      meter: { chars: this.meter.chars, turns: this.meter.turns, chatIndex: this.meter.chatIndex, rotations: this.meter.rotations, parts: { ...this.meter.parts } },
      ledger: this.ledger.toJSON(),
      // Chỉ để báo "hết hạn" sau khi mở lại; KHÔNG lưu diff/đối số nên không thể thực thi lại.
      expiredApprovals: this.pending.map(p => ({ tool: p.tool, label: p.label, summary: p.summary, source: p.source }))
    };
  }
  /** Ghi phiên ngay (đồng bộ). Trả về true nếu đã ghi. */
  flushSession(required = false) {
    clearTimeout(this._persistTimer);
    this._persistTimer = null;
    if (!this.sessions || !this._runRoot || (!this.run.id && !this.queue.length && !this.run.requirements)) return false;
    try { this.sessions.save(this._runRoot, this._exportSession(), this.slot); return true; }
    catch (error) {
      if (required) throw new Error(`Không lưu được trạng thái phiên: ${error.message}`);
      return false;
    }
  }
  /** Tóm tắt phiên đã lưu của project hiện tại (null nếu không có hoặc phiên đó đang hoạt động trong bộ nhớ). */
  previousSession() {
    const root = this.getRoot();
    if (!root || !this.sessions) return null;
    if (this._runRoot === root && (this.run.id || this.run.requirements || this.queue.length)) return null;
    const s = this.sessions.load(root, this.slot);
    if (!s) return null;
    return {
      id: s.run.id, goal: s.milestone?.label || s.run.goal || s.queue[0]?.text || 'Yêu cầu xuyên suốt', queued: s.queue.length, recoveredFromBackup: !!s.recoveredFromBackup, savedAt: s.savedAt, status: s.run.status, turn: s.run.turn, stepCount: s.steps.length,
      filesChanged: s.ledger.changed.map(([p]) => p),
      interrupted: ['running', 'waiting_approval'].includes(s.run.status),
      expiredApprovals: s.steps.filter(x => x.status === 'waiting_approval').length + s.expiredApprovals.filter(e => e.source === 'vibe').length,
      chatIndex: s.meter.chatIndex
    };
  }
  discardPrevious() {
    const root = this.getRoot();
    if (root && this.sessions && !(this.run.id && this._runRoot === root)) this.sessions.clear(root, this.slot);
    return true;
  }
  /**
   * Khôi phục phiên đã lưu. Yêu cầu duyệt đang chờ lúc app đóng bị đánh dấu HẾT HẠN và không bao giờ tự chạy.
   * Chính sách tự duyệt KHÔNG được khôi phục (luôn tắt). Hội thoại Gemini cũ coi như mất: lần gửi kế tiếp mở chat mới kèm recap.
   * continueRun=true: gửi tiếp luôn; false: chỉ khôi phục để xem lại, chờ người dùng nhắn.
   */
  resume({ continueRun = true } = {}) {
    if (this._running) throw new Error('Agent đang chạy. Hãy dừng phiên hiện tại trước.');
    if (!this.sessions) throw new Error('Chưa bật lưu phiên.');
    const root = this.getRoot();
    if (!root) throw new Error('Hãy mở thư mục dự án trước.');
    const saved = this.sessions.load(root, this.slot);
    if (!saved) throw new Error('Không có phiên trước để khôi phục cho project này.');
    const when = saved.savedAt ? new Date(saved.savedAt).toLocaleString('vi-VN') : 'không rõ';
    const recoveryNote = saved.recoveredFromBackup
      ? `Đã khôi phục bản dự phòng lưu lúc ${when}. Hãy kiểm tra các thay đổi sau thời điểm này trước khi tiếp tục.`
      : '';
    if (recoveryNote) continueRun = false;
    this.queue = saved.queue.slice();
    if (saved.run.status === 'idle') {
      this._runRoot = root;
      this.run.requirements = saved.requirements;
      if (recoveryNote) this.pushStep({ type: 'info', text: recoveryNote });
      this.emitState();
      return continueRun && this.queue.length ? this.runNextQueued() : this.snapshot();
    }
    const { systemPrompt, rulesInfo } = this._makeSystemPrompt(root);

    const expired = [];
    const steps = saved.steps.map(st => {
      if (st.status === 'waiting_approval') { expired.push(`${st.tool || '?'} ${st.label || ''}`.trim()); return { ...st, status: 'expired' }; }
      if (st.status === 'running') return { ...st, status: 'interrupted' };
      return st;
    });
    for (const e of saved.expiredApprovals) if (e.source === 'vibe') expired.push(`${e.tool} ${e.label} (đề xuất từ trang Gemini)`.trim());

    const keepPending = this.pending.filter(p => p.source !== 'agent');
    this._resetRun();
    this.run.requirements = saved.requirements;
    this._systemPrompt = systemPrompt;
    this._runRoot = root;
    this._milestone = saved.milestone;
    this._stageGoal = saved.stageGoal || saved.run.goal;
    this._needsChecks = saved.needsChecks || (!saved.milestone && saved.ledger.changed.length > 0);
    if (this._needsChecks) this._dirtyFolders = new Set(saved.ledger.changed.map(([p]) => folderOf(p)));
    this.pending = keepPending;
    this.steps = steps;
    this._digest = saved.digest.slice();
    this.ledger.load(saved.ledger);
    this.meter.restore(saved.meter);
    Object.assign(this.run, { id: saved.run.id, goal: saved.run.goal, turn: 0, conversationUrl: null, error: '', question: '', plan: saved.plan || null });
    this._rotateReason = 'ứng dụng được mở lại';
    this.meter.rotateRequested = true;

    this._noteRules(rulesInfo);
    this.pushStep({ type: 'info', text: `${recoveryNote || `Đã khôi phục phiên trước (lưu lúc ${when}).`}${expired.length ? ` ${expired.length} yêu cầu duyệt đang chờ khi ứng dụng đóng đã HẾT HẠN và KHÔNG được tự thực thi: ${expired.join('; ')}.` : ''}` });

    const uncertain = saved.steps.findLast(s => s.status === 'running' && ['edit', 'exec'].includes(this.tools.TOOLS[s.tool]?.kind));
    if (uncertain) {
      this.setStatus('waiting_user', { question: `Chưa xác định kết quả thao tác trước khi đóng ứng dụng: ${uncertain.label || uncertain.tool}. Hãy kiểm tra trạng thái trước khi tiếp tục.` });
      return this.snapshot();
    }
    if (saved.run.status === 'done' && continueRun && this.queue.length) {
      this.setStatus('done');
      return this.runNextQueued();
    }
    if (saved.run.status === 'waiting_user') {
      this.setStatus('waiting_user', { question: saved.run.question }, saved.run.choices);
      return this.snapshot();
    }
    if (!continueRun || saved.run.status === 'done') {
      const done = saved.run.status === 'done';
      this.setStatus(done ? 'done' : 'waiting_user', { question: '' }, saved.run.choices);
      return this.snapshot();
    }
    this._running = true;
    this.pushStep({ type: 'info', text: 'Tiếp tục phiên trước…' });
    this._loop('Ứng dụng vừa được mở lại và phiên làm việc được khôi phục. Các yêu cầu duyệt đang chờ ở phiên trước đã HẾT HẠN và CHƯA được thực thi' + (expired.length ? ' (' + expired.join('; ') + ')' : '') + '. Hãy kiểm tra trạng thái hiện tại bằng tool nếu cần (các file đã sửa nằm trong bản tóm tắt), rồi tiếp tục NHIỆM VỤ; nếu vẫn cần thao tác đã hết hạn, hãy đề xuất lại.', { newChat: false });
    return this.snapshot();
  }

  /** Áp dụng ngay giới hạn từ Cài đặt (không ảnh hưởng lượt đang chạy). */
  setLimits({ maxTurns, contextBudgetChars } = {}) {
    if (Number.isInteger(maxTurns) && maxTurns >= 5 && maxTurns <= 100) this.maxTurns = maxTurns;
    if (Number.isInteger(contextBudgetChars) && contextBudgetChars >= 20000) this.meter.budget = contextBudgetChars;
    this.emitState();
  }

  setReplyLanguage(language) {
    this.replyLanguage = normalizeReplyLanguage(language);
  }

  /* ---------- tệp đính kèm ---------- */
  /** Thêm tệp đính kèm cho tin nhắn kế tiếp. Ném lỗi (tiếng Việt) nếu không hợp lệ. */
  attach(name, base64) {
    const att = attachmentsLib.normalize({ name, base64 }, this.attachments);
    this.attachments.push(att);
    this.emitState();
    return attachmentsLib.publicInfo(att);
  }
  detach(id) {
    const n = this.attachments.length;
    this.attachments = this.attachments.filter(a => a.id !== id);
    if (this.attachments.length !== n) this.emitState();
    return this.attachments.length !== n;
  }
  /** Lấy (và xoá) tệp đính kèm chờ gửi: phần chữ nhúng vào prompt, ảnh đi qua extension. */
  /** Định dạng lịch sử Chat mang sang, ghi một dòng vào transcript và giữ lại cho các lần mở chat mới (recap) của lượt chạy. */
  _takeChatHistory(history) {
    const h = protocol.normalizeChatHistory(history);
    if (!h) return '';
    const text = protocol.formatChatHistory(h);
    this._chatHistoryText = text;
    const n = h.messages.length;
    this.pushStep({ type: 'info', text: `Đã mang theo lịch sử Chat${h.title ? ` "${h.title}"` : ''} (${n} tin nhắn${h.total > n ? ` gần nhất trong ${h.total}` : ''}) làm ngữ cảnh cho Agent.` });
    return text;
  }
  _takeAttachments() {
    const list = this.attachments;
    this.attachments = [];
    if (list.length) this.pushStep({ type: 'info', text: `Đính kèm: ${list.map(a => `${a.name} (${a.kind === 'image' ? 'ảnh' : 'văn bản'})`).join(', ')}` });
    return { text: attachmentsLib.renderTextSection(list), images: attachmentsLib.imagePayload(list) };
  }

  /** Người dùng yêu cầu: lần gửi kế tiếp sẽ mở chat Gemini mới kèm bản tóm tắt. */
  rotateNext() {
    if (!this.run.id) throw new Error('Chưa có phiên agent.');
    if (!this.meter.rotateRequested) {
      this.meter.rotateRequested = true;
      this.emitState();
    }
    return this.snapshot();
  }
  /* ---------- API công khai ---------- */
  setRequirements(text, expectedRunId) {
    if (expectedRunId !== this.run.id) throw new Error('Phiên đã thay đổi. Hãy mở lại mục yêu cầu của phiên hiện tại.');
    if (typeof text !== 'string' || text.length > 12000) throw new Error('Yêu cầu xuyên suốt tối đa 12.000 ký tự.');
    const root = this.getRoot();
    if (!root) throw new Error('Hãy mở thư mục dự án trước.');
    if (!this._runRoot && this.previousSession()) throw new Error('Hãy khôi phục hoặc bỏ phiên đã lưu trước khi chỉnh yêu cầu.');
    this._runRoot = root;
    const previous = this.run.requirements;
    this.run.requirements = text.trim();
    try {
      if (this.run.id || this.queue.length || this.run.requirements) this.flushSession(true);
      else this.sessions?.clear(root, this.slot);
    } catch (error) { this.run.requirements = previous; throw error; }
    this.emitState();
    return this.snapshot();
  }

  _pinnedContext(text, root) {
    if (!text.includes('@')) return '';
    return this.ws.buildContext(root, text, { pinsOnly: true }).prompt;
  }
  /**
   * @param opts.chatHistory { title, messages:[{role,text}] } — lịch sử Chat người dùng mang sang khi chuyển Chat → Agent (dữ liệu không tin cậy).
   */
  start(goal, opts = {}) {
    if (this._running) throw new Error('Agent đang chạy. Hãy dừng phiên hiện tại trước.');
    const text = String(goal || '').trim();
    if (!text) throw new Error('Hãy nhập mục tiêu cho agent.');
    const root = this.getRoot();
    if (!root) throw new Error('Hãy mở thư mục dự án trước.');
    if (!this.run.id && !this._runRoot) {
      const draft = this.sessions?.load(root, this.slot);
      if (draft?.run.status === 'idle' && !draft.recoveredFromBackup) {
        this.run.requirements = draft.requirements;
        this.queue = draft.queue.slice();
      }
    }
    const pins = this._pinnedContext(text, root);
    const built = this._makeSystemPrompt(root);
    const checks = built.checks;
    this._systemPrompt = built.systemPrompt;
    const keepPending = this.pending.filter(p => p.source !== 'agent');
    this.steps = [];
    this.pending = keepPending;
    this._digest = [];
    this.ledger.clear();
    this.meter.resetAll();
    const systemPrompt = this._systemPrompt;
    const requirements = this.run.id ? '' : this.run.requirements;
    this._resetRun();
    this.run.requirements = requirements;
    this._systemPrompt = systemPrompt;
    this._runRoot = root;
    this._rotateReason = '';
    this.run.id = uid('run');
    this.run.goal = text;
    this._newMilestone(text);
    this._running = true;
    this.pushStep({ type: 'info', text: `Mục tiêu: ${text}` });
    this._noteRules(built.rulesInfo);
    if (checks.length) this.pushStep({ type: 'info', text: `Lệnh kiểm tra gợi ý cho agent: ${checks.map(checkKey).join(' · ')}` });
    const chat = this._takeChatHistory(opts && opts.chatHistory);
    const att = this._takeAttachments();
    const kickoff = protocol.buildKickoff({ systemPrompt, goal: text }) + pins + att.text + chat;
    this._loop(kickoff, { newChat: true, attachments: att.images, parts: this._withSystem(kickoff, 'user', { attachments: att.text.length }), data: dataSections(pins, att.text, chat) });
    return this.snapshot();
  }
  /** Gửi tin nhắn tiếp theo (trả lời câu hỏi của agent hoặc giao thêm việc). */
  reply(text, opts = {}) {
    const t = String(text || '').trim();
    if (!t) throw new Error('Tin nhắn trống.');
    if (this._running) throw new Error('Agent đang xử lý, hãy chờ hoặc dừng trước.');
    if (!this.run.id) throw new Error('Chưa có phiên agent. Hãy bắt đầu bằng một mục tiêu.');
    // A button belongs to one reply only. Its label is not a user-entered @file mention.
    if (opts?.replyTo) checkChoice(this.run.choices, opts.replyTo, t);
    const pins = opts?.replyTo ? '' : this._pinnedContext(t, this._runRoot);
    const languageChanged = this._promptReplyLanguage !== this.replyLanguage;
    // Bật/tắt thư mục mở kèm ⇒ system prompt cũ không còn đúng: mở chat mới kèm bản tóm tắt.
    if (languageChanged || this._promptFolders !== this._folderList(this._runRoot)) {
      this._systemPrompt = this._makeSystemPrompt(this._runRoot).systemPrompt;
      this._rotateReason = languageChanged ? LANGUAGE_CHANGED_REASON : FOLDERS_CHANGED_REASON;
      this.meter.rotateRequested = true;
    }
    this._running = true;
    this.run.error = '';
    this.run.turn = 0;
    const question = this.run.status === 'waiting_user' ? this.run.question : '';
    this.run.question = '';
    this.run.choices = null;
    if (!question) this._newMilestone(t);
    this.pushStep({ type: 'user', text: t });
    this.ledger.recordUser(t);
    const chat = this._takeChatHistory(opts && opts.chatHistory);
    const att = opts?.replyTo ? { text: '', images: [] } : this._takeAttachments();
    const msg = question ? `Câu hỏi đang chờ của Agent:\n${question}\n\nTrả lời của người dùng:\n${t}` : `Tin nhắn mới từ người dùng:\n${t}`;
    this._loop(msg + pins + att.text + chat, { newChat: false, attachments: att.images, parts: { user: msg.length + chat.length, attachments: att.text.length + pins.length }, data: dataSections(pins, att.text, chat) });
    return this.snapshot();
  }
  /**
   * Gửi ngay, không chờ chặng hiện tại xong.
   * - Phiên đang rảnh: như start/reply.
   * - Đang chờ Gemini trả lời: ngắt câu trả lời đó (chưa lệnh nào trong đó được chạy) và gửi lại lượt vừa rồi kèm tin nhắn mới.
   * - Đang chạy tool/chờ duyệt: không giết thao tác dở; tin nhắn đi ngay sau thao tác đó, các thao tác còn lại của lượt bị bỏ qua.
   */
  steer(text, opts = {}) {
    const t = String(text || '').trim();
    if (!t) throw new Error('Tin nhắn trống.');
    if (!this._running) return (!this.run.id || this.run.status === 'idle') ? this.start(t, opts) : this.reply(t, opts);
    // Bridge chỉ nhận 3 ảnh mỗi lượt: báo trước thay vì lặng lẽ bỏ bớt ảnh của lượt bị ngắt.
    const waitingImages = (this._waiter && this._lastPrompt?.attachments?.length || 0) + this._steer.reduce((n, s) => n + s.images.length, 0);
    if (waitingImages + this.attachments.filter(a => a.kind === 'image').length > 3) throw new Error('Mỗi lượt gửi tối đa 3 ảnh, tính cả ảnh của tin nhắn vừa bị ngắt. Hãy bỏ bớt ảnh.');
    const pins = this._pinnedContext(t, this._runRoot);
    this.pushStep({ type: 'user', text: t });
    this.ledger.recordUser(t);
    const chat = this._takeChatHistory(opts && opts.chatHistory);
    const att = this._takeAttachments();
    this._steer.push({ text: t, pins, att: att.text, chat, images: att.images });
    if (this._waiter) {
      const w = this._waiter;
      this._waiter = null;
      this._interrupted = true;
      this.run.liveText = '';
      this.pushStep({ type: 'info', text: 'Đã ngắt câu trả lời đang chờ để gửi ngay tin nhắn của bạn.' });
      w.resolve({ id: w.id, status: 'interrupted', answer: '' });
      this.bridge.cancel(w.id);
    } else {
      this.pushStep({ type: 'info', text: this.run.status === 'waiting_approval'
        ? 'Tin nhắn sẽ được gửi ngay sau khi bạn duyệt hoặc từ chối thao tác đang chờ.'
        : 'Tin nhắn sẽ được gửi ngay khi thao tác đang chạy xong.' });
    }
    return this.snapshot();
  }
  /** Gộp các tin nhắn "Gửi ngay" đang chờ vào prompt sắp gửi. */
  _mergeSteer(prompt, opts, turnPayload) {
    const list = this._steer;
    const cut = this._interrupted;
    this._steer = [];
    this._interrupted = false;
    this.run.turn = 0;
    // Ảnh của người dùng đi trước; ảnh do tool chụp bị bỏ bớt nếu quá 3 (giới hạn của bridge) và nói rõ cho model.
    const all = [...list.flatMap(s => s.images), ...(opts.attachments || [])];
    const images = all.slice(0, 3);
    const msg = (cut ? '(Người dùng đã ngắt câu trả lời trước của bạn để gửi tin nhắn này; Amee CHƯA chạy lệnh nào trong câu trả lời đó.)\n' : '')
      + `Tin nhắn mới từ người dùng:\n${list.map(s => s.text).join('\n\n')}`
      + (all.length > 3 ? `\n\n(Amee không gửi kèm ${all.length - 3} ảnh chụp từ công cụ vì mỗi lượt tối đa 3 ảnh.)` : '');
    const pins = list.map(s => s.pins).join(''), att = list.map(s => s.att).join(''), chat = list.map(s => s.chat).join('');
    const section = msg + pins + att + chat;
    const join = s => (s ? `${s}\n\n${section}` : section);
    return {
      prompt: join(prompt),
      turnPayload: join(turnPayload),
      opts: {
        ...opts,
        attachments: images.length ? images : undefined,
        parts: { ...opts.parts, user: (opts.parts?.user || 0) + msg.length + chat.length, attachments: (opts.parts?.attachments || 0) + pins.length + att.length },
        data: [...(opts.data || []), ...dataSections(pins, att, chat)]
      }
    };
  }
  /** Lấy một mục trong hàng đợi ra gửi ngay. */
  sendQueuedNow(id) {
    const index = this.queue.findIndex(q => q.id === String(id || ''));
    if (index < 0) throw new Error('Mục này không còn trong hàng đợi.');
    if (this.run.status === 'waiting_user' && this.run.question) throw new Error('Hãy trả lời câu hỏi đang chờ trước khi chạy chặng tiếp theo.');
    const [item] = this.queue.splice(index, 1);
    try { this.steer(item.text); }
    catch (error) { this.queue.splice(index, 0, item); throw error; }
    this._saveQueueChange();
    return this.snapshot();
  }
  /**
   * Thêm một nhiệm vụ nối tiếp vào hàng đợi của phiên này (tối đa 20 mục).
   * Khi chặng hiện tại kết thúc bằng `finish` mà không có lỗi, Amee tự lấy mục đầu hàng đợi ra chạy tiếp.
   * startIfIdle=true: nếu phiên đang rảnh (idle/done/waiting_user) thì chạy ngay thay vì nằm chờ.
   */
  enqueuePrompt(text, { startIfIdle = false } = {}) {
    const t = String(text == null ? '' : text).trim();
    if (!t) throw new Error('Nội dung hàng đợi trống.');
    if (!this.getRoot()) throw new Error('Hãy mở thư mục dự án trước.');
    if (!this.run.id && !this._runRoot && this.previousSession()) this.resume({ continueRun: false });
    const idleOrReady = !this._running && (!this.run.id || ['idle', 'done', 'waiting_user', 'cancelled', 'error'].includes(this.run.status));
    if (startIfIdle && idleOrReady && !this.run.question && this.queue.length === 0) {
      return (!this.run.id || this.run.status === 'idle') ? this.start(t) : this.reply(t);
    }
    if (this.queue.length >= 20) throw new Error('Hàng đợi tối đa 20 nhiệm vụ.');
    this._runRoot ||= this.getRoot();
    this.queue.push({ id: uid('q'), text: t.slice(0, 20000), createdAt: Date.now() });
    try { this.flushSession(true); } catch (error) { this.queue.pop(); throw error; }
    this.emitState();
    return this.snapshot();
  }
  removeQueued(id) {
    const before = this.queue.length;
    this.queue = this.queue.filter(q => q.id !== String(id || ''));
    if (this.queue.length !== before) this._saveQueueChange();
    return this.snapshot();
  }
  clearQueue() {
    if (this.queue.length) {
      this.queue = [];
      this._saveQueueChange();
    }
    return this.snapshot();
  }
  _saveQueueChange() {
    if (!this.queue.length && !this.run.id && !this.run.requirements && this._runRoot) this.sessions?.clear(this._runRoot, this.slot);
    else this.flushSession();
    this.emitState();
  }
  /** Chạy ngay mục kế tiếp trong hàng đợi khi phiên đang dừng/chờ. */
  runNextQueued() {
    if (this._running) throw new Error('Agent đang chạy.');
    if (this.run.status === 'waiting_user' && this.run.question) throw new Error('Hãy trả lời câu hỏi đang chờ trước khi chạy chặng tiếp theo.');
    if (!this.queue.length) throw new Error('Hàng đợi đang trống.');
    const next = this.queue.shift();
    try {
      const state = (!this.run.id || this.run.status === 'idle') ? this.start(next.text) : this.reply(next.text);
      this.flushSession();
      return state;
    } catch (error) {
      this.queue.unshift(next);
      this._saveQueueChange();
      throw error;
    }
  }
  /** Gửi lại prompt gần nhất (sau timeout/lỗi). */
  retry() {
    if (this._running) throw new Error('Agent đang chạy.');
    if (!this._lastPrompt) throw new Error('Không có gì để thử lại.');
    this._running = true;
    this.run.error = '';
    this.pushStep({ type: 'info', text: 'Thử lại lượt vừa rồi…' });
    const { prompt, newChat, attachments, parts, data } = this._lastPrompt;
    this._loop(prompt, { newChat, attachments, parts, data });
    return this.snapshot();
  }
  cancel() {
    this._running = false;
    this._steer = [];
    this._interrupted = false;
    if (this._abort) this._abort.abort();
    if (this.run.jobId) this.bridge.cancel(this.run.jobId);
    for (const p of [...this.pending]) if (p.source === 'agent') this._settle(p, 'reject', 'Đã dừng agent.');
    if (this._waiter) { const w = this._waiter; this._waiter = null; w.resolve({ id: w.id, status: 'cancelled', answer: '' }); }
    if (this.run.status !== 'idle' && this.run.status !== 'done') {
      this.pushStep({ type: 'info', text: 'Đã dừng.' });
      this.setStatus('cancelled');
    }
    return this.snapshot();
  }
  /** Đặt lại phiên về trạng thái sẵn sàng cho mục tiêu mới (giữ đề xuất vibe chưa duyệt). */
  reset({ clearSaved = false } = {}) {
    const oldRoot = this._runRoot || this.getRoot();
    if (!clearSaved) this.flushSession();
    clearTimeout(this._persistTimer);
    this._persistTimer = null;
    if (this._abort) this._abort.abort();
    if (this.run.jobId) this.bridge.cancel(this.run.jobId);
    for (const p of [...this.pending]) if (p.source === 'agent') this._settle(p, 'reject', 'Đã đặt lại phiên.');
    if (this._waiter) { const w = this._waiter; this._waiter = null; w.resolve({ id: w.id, status: 'cancelled', answer: '' }); }
    const keepPending = this.pending.filter(p => p.source !== 'agent');
    this.steps = [];
    this.pending = keepPending;
    this._digest = [];
    this.attachments = [];
    this.queue = [];
    this.ledger.clear();
    this.meter.resetAll();
    this._runRoot = null;
    this._rotateReason = '';
    this._resetRun();
    if (clearSaved && oldRoot && this.sessions) this.sessions.clear(oldRoot, this.slot);
    this.emitState();
    return this.snapshot();
  }
  /** Dọn sạch toàn bộ trạng thái khi chuyển sang project khác: lưu phiên project cũ, xoá mọi pending/autoEdits để không rò rỉ sang project mới. */
  resetForWorkspaceChange() {
    this.flushSession();
    if (this._abort) this._abort.abort();
    if (this.run.jobId) this.bridge.cancel(this.run.jobId);
    for (const p of [...this.pending]) this._settle(p, 'reject', 'Đã chuyển sang dự án khác.');
    if (this._waiter) { const w = this._waiter; this._waiter = null; w.resolve({ id: w.id, status: 'cancelled', answer: '' }); }
    this.policy = { autoEdits: this.defaultAutoEdits, autoExec: this.defaultAutoExec };
    this.steps = [];
    this.pending = [];
    this._digest = [];
    this.attachments = [];
    this.queue = [];
    this.ledger.clear();
    this.meter.resetAll();
    this._runRoot = null;
    this._rotateReason = '';
    this._resetRun();
    this.emitState();
    return this.snapshot();
  }
  getJobPrompt(id) { return this.bridge.getPrompt(id); }

  /* ---------- vòng lặp ---------- */
  async _loop(firstPrompt, firstOpts) {
    const controller = new AbortController();
    this._abort = controller;
    const { signal } = controller;
    let prompt = firstPrompt, opts = firstOpts;
    let turnPayload = firstPrompt;
    let formatRetries = 0, brokenRetries = 0, mismatchRetries = 0, duplicateRetries = 0, emptyRetries = 0, stallRetries = 0;
    let prevAnswer = '';
    try {
      while (!signal.aborted) {
        if (this._steer.length) ({ prompt, opts, turnPayload } = this._mergeSteer(prompt, opts, turnPayload));
        if (this.run.turn >= this.maxTurns) {
          this.pushStep({ type: 'error', text: `Đã đạt giới hạn ${this.maxTurns} lượt. Hãy kiểm tra kết quả hoặc gửi tin nhắn để tiếp tục.` });
          this.setStatus('waiting_user', { turn: 0, question: 'Đã đạt giới hạn số lượt. Bạn muốn agent tiếp tục không?' });
          return;
        }
        // Hội thoại Gemini quá dài (hoặc người dùng yêu cầu): chuyển sang chat mới kèm bản tóm tắt TRƯỚC khi gửi.
        if (!opts.newChat && this.meter.shouldRotate(prompt.length)) {
          const m = this.meter.snapshot();
          const manual = this.meter.rotateRequested;
          const reason = this._rotateReason;
          this._rotateReason = '';
          this.pushStep({ type: 'info', text: reason === LANGUAGE_CHANGED_REASON
            ? 'Đã đổi ngôn ngữ trả lời → mở chat Gemini mới kèm bản tóm tắt tiến độ.'
            : reason === FOLDERS_CHANGED_REASON
            ? 'Danh sách thư mục đang mở đã thay đổi → mở chat Gemini mới kèm bản tóm tắt tiến độ.'
            : reason
            ? `Khôi phục phiên → mở chat Gemini mới kèm bản tóm tắt tiến độ (${reason}).`
            : manual
            ? 'Theo yêu cầu của bạn → chuyển sang chat Gemini mới kèm bản tóm tắt tiến độ.'
            : `Hội thoại Gemini đã dài (~${m.chars.toLocaleString('vi-VN')} ký tự ≈ ${m.tokens.toLocaleString('vi-VN')} token, ngân sách ${m.budgetChars.toLocaleString('vi-VN')}) → chuyển sang chat mới kèm bản tóm tắt tiến độ.` });
          prompt = this._buildRecap(turnPayload, [LANGUAGE_CHANGED_REASON, FOLDERS_CHANGED_REASON].includes(reason) ? reason : reason
            ? 'phiên được khôi phục sau khi mở lại ứng dụng; hội thoại Gemini cũ không còn'
            : manual ? 'người dùng yêu cầu mở chat mới' : 'cuộc trò chuyện trước đã quá dài nên được chuyển sang chat mới');
          turnPayload = prompt;
          opts = { newChat: true, attachments: opts.attachments, parts: this._withSystem(prompt, 'recap', { attachments: opts.parts?.attachments || 0 }), data: this._recapData };
          this.run.conversationUrl = null;
          this.meter.rotations++;
          this.meter.rotateRequested = false;
        }
        this.run.turn++;
        const job = await this._sendAndWait(prompt, opts, signal);
        if (signal.aborted || job.status === 'cancelled') return;
        if (job.status === 'interrupted') continue;   // "Gửi ngay": gửi lại lượt này kèm tin nhắn mới (Gemini có thể không giữ lượt bị ngắt)
        if (job.status === 'error') {
          if (job.code === 'response_too_long' && formatRetries < 2) {
            formatRetries++;
            prompt = 'Phản hồi trước vượt giới hạn. Amee chưa chạy lệnh nào của lượt đó. Hãy chia công việc thành nhiều lượt ngắn, gửi phần đầu với các khối gps-tool hoàn chỉnh rồi chờ kết quả trước khi tiếp tục.';
            this.pushStep({ type: 'info', text: prompt });
            opts = { newChat: false };
            continue;
          }
          // Gemini Web đôi khi "suy nghĩ" xong rồi trả về khung trống: gửi lại một lần (chỉ sang chat mới khi đã sát trần ngân sách ngữ cảnh người dùng đặt).
          if (job.code === 'empty_response' && emptyRetries < 1) {
            emptyRetries++;
            const nearBudget = this.meter.budget > 0 && this.meter.chars >= Math.floor(this.meter.budget * 0.85);
            if (!opts.newChat && this.meter.turns >= 2 && nearBudget) {
              this.pushStep({ type: 'info', text: 'Gemini trả về câu trả lời trống khi hội thoại đã sát ngưỡng ngân sách → mở chat mới kèm bản tóm tắt tiến độ.' });
              prompt = this._buildRecap(turnPayload, 'câu trả lời trước bị trống khi hội thoại đã dài');
              opts = { newChat: true, parts: this._withSystem(prompt, 'recap'), data: this._recapData };
              this.run.conversationUrl = null;
              this.meter.rotations++;
            } else {
              this.pushStep({ type: 'info', text: 'Gemini trả về câu trả lời trống → tự gửi lại lượt này một lần.' });
            }
            continue;
          }
          // Lượt bị treo (extension đã bấm Dừng): chat cũ còn câu hỏi chưa trả lời ⇒ luôn sang chat mới và gửi phần dữ liệu bằng tệp .txt
          // (phép đo 10/12/2026: lượt gửi thẳng treo rồi gửi lại trong chat mới thì xong; tệp đúng 10/10). Một lần mỗi lượt.
          if (job.code === 'stalled' && stallRetries < 1) {
            stallRetries++;
            if (opts.newChat) {
              this.pushStep({ type: 'info', text: 'Gemini bị treo (không có chữ hay bước suy nghĩ mới) → mở chat mới, gửi lại lượt này bằng tệp đính kèm.' });
              opts = { ...opts, forceFile: true };
            } else {
              this.pushStep({ type: 'info', text: 'Gemini bị treo (không có chữ hay bước suy nghĩ mới) → mở chat mới kèm bản tóm tắt tiến độ, gửi bằng tệp đính kèm.' });
              prompt = this._buildRecap(turnPayload, 'lượt trước bị treo trên Gemini Web');
              opts = { newChat: true, parts: this._withSystem(prompt, 'recap'), forceFile: true, data: this._recapData };
              this.meter.rotations++;
            }
            this.run.conversationUrl = null;
            continue;
          }
          if (job.code === 'conversation_mismatch' && mismatchRetries < 1) {
            mismatchRetries++;
            this.pushStep({ type: 'info', text: 'Tab Gemini đang ở cuộc trò chuyện khác → mở chat mới và gửi lại bản tóm tắt tiến độ.' });
            prompt = this._buildRecap(turnPayload, 'cuộc trò chuyện trước bị mất');
            opts = { newChat: true, parts: this._withSystem(prompt, 'recap'), data: this._recapData };
            this.run.conversationUrl = null;
            continue;
          }
          if (job.code === 'attachment_failed' && this._lastPrompt) {
            this._lastPrompt.attachments = [];   // "Thử lại" sẽ gửi chỉ phần chữ
            this._lastPrompt.prompt += '\n\n[LƯU Ý CỦA ỨNG DỤNG: ảnh đính kèm KHÔNG gửi được tới bạn. Bạn không nhìn thấy ảnh; đừng mô tả hay đoán nội dung ảnh.]';
            this.pushStep({ type: 'info', text: 'Không đính kèm được ảnh vào Gemini (cơ chế tải ảnh lên chưa được kiểm chứng trên mọi giao diện). Bấm "Thử lại" để gửi chỉ phần chữ, hoặc sao chép prompt và đính kèm ảnh thủ công trong tab Gemini.' });
          }
          this.pushStep({ type: 'error', text: job.answer || 'Lỗi không rõ khi làm việc với Gemini.' });
          this.setStatus('error', { error: job.answer || 'Lỗi', liveText: '' });
          return;
        }
        // Câu trả lời trùng TỪNG CHỮ với lượt ngay trước: gần như chắc chắn là extension bắt nhầm câu cũ (tab bị đóng băng rồi
        // tỉnh lại, hoặc DOM của chat trước chưa kịp biến mất). KHÔNG chạy lại các tool (tránh ghi file/chạy lệnh hai lần).
        const answerKey = String(job.answer || '').trim();
        if (answerKey.length >= 40 && answerKey === prevAnswer) {
          if (duplicateRetries >= 1) {
            this.pushStep({ type: 'error', text: 'Gemini lại trả về đúng câu trả lời trước đó. Amee dừng để tránh chạy lặp thao tác; hãy kiểm tra tab Gemini rồi bấm "Thử lại".' });
            this.setStatus('error', { error: 'Câu trả lời bị lặp', liveText: '' });
            return;
          }
          duplicateRetries++;
          this.pushStep({ type: 'info', text: 'Nhận được câu trả lời trùng hệt lượt trước (có thể do tab Gemini) → không chạy lại các thao tác, yêu cầu Gemini tiếp tục.' });
          prompt = 'Amee nhận được tin nhắn trùng hệt tin nhắn trước của bạn nên KHÔNG chạy lại các tool trong đó; kết quả của chúng đã được gửi cho bạn ở trên. Hãy tiếp tục bước kế tiếp của kế hoạch.';
          opts = { newChat: false };
          continue;
        }
        prevAnswer = answerKey;
        duplicateRetries = 0;
        emptyRetries = 0;
        mismatchRetries = 0;
        stallRetries = 0;
        const { calls, text } = protocol.parseToolCalls(job.answer || '');
        this.run.liveText = '';
        const invalid = calls.find(call => !call.valid);
        if (invalid) {
          prompt = `${invalid.error} Amee chưa chạy lệnh nào của lượt này. Hãy gửi lại các khối lệnh hoàn chỉnh.`;
          this.pushStep({ type: 'info', text: prompt });
          if (formatRetries >= 2) {
            this.setStatus('error', { error: prompt, liveText: '' });
            return;
          }
          prevAnswer = '';
          formatRetries++;
          opts = { newChat: false };
          continue;
        }
        if (!calls.length) {
          const looksLikeAttempt = /gps-tool|(^|\n)\s*tool:\s*[a-z_]+/i.test(job.answer || '');
          if (looksLikeAttempt && formatRetries < 2) {
            prevAnswer = '';
            formatRetries++;
            this.pushStep({ type: 'info', text: 'Không đọc được khối gps-tool hợp lệ → yêu cầu Gemini gửi lại đúng định dạng.' });
            prompt = 'Tôi không đọc được khối tool hợp lệ trong tin nhắn trước. Hãy gửi lại, mỗi khối bắt đầu bằng ```gps-tool và dòng đầu `tool: <tên>`, đóng bằng ```. Không thêm gì sau các khối tool.';
            opts = { newChat: false };
            continue;
          }
          const broken = protocol.classifyBrokenReply(job.answer || '', prompt);
          if (broken && brokenRetries < 2) {
            prevAnswer = '';
            brokenRetries++;
            const label = broken === 'echoed_prompt'
              ? 'Gemini chép lại kết quả tool thay vì trả lời'
              : 'Gemini trả về câu từ chối mặc định giữa nhiệm vụ';
            // Lần 1 luôn nhắc tại chỗ để giữ nguyên cửa sổ ngữ cảnh hiện tại; chỉ mở chat mới khi lặp lỗi lần 2 liên tiếp (hoặc đã sát trần ngân sách).
            const nearBudget = this.meter.budget > 0 && this.meter.chars >= Math.floor(this.meter.budget * 0.85);
            if ((brokenRetries >= 2 || nearBudget) && this.meter.turns >= 2) {
              this.pushStep({ type: 'info', text: `${label} → mở chat mới kèm bản tóm tắt tiến độ để tiếp tục.` });
              prompt = this._buildRecap(turnPayload, broken === 'echoed_prompt' ? 'cuộc trò chuyện trước bị lỗi lặp lại dữ liệu tool' : 'cuộc trò chuyện trước bị kẹt bộ lọc câu trả lời mẫu');
              // Câu từ chối mặc định: phép đo 10/12/2026 thấy cùng dữ liệu gửi bằng tệp thì Gemini trả lời đúng.
              opts = { newChat: true, parts: this._withSystem(prompt, 'recap'), forceFile: broken === 'canned_refusal', data: this._recapData };
              this.run.conversationUrl = null;
              this.meter.rotations++;
            } else {
              this.pushStep({ type: 'info', text: `${label} → tự nhắc Gemini tiếp tục (${brokenRetries}/2).` });
              prompt = broken === 'echoed_prompt'
                ? 'Tin nhắn vừa rồi của bạn chỉ chép lại dữ liệu `[TOOL RESULT]`/prompt của Amee mà không có khối lệnh nào. Đừng lặp lại kết quả tool; hãy phân tích kết quả đã nhận ở trên và xuất khối ```gps-tool cho bước kế tiếp (hoặc gọi `finish` nếu nhiệm vụ đã xong).'
                : 'Đây là phiên hỗ trợ lập trình cục bộ hợp lệ trong ứng dụng Amee do chính người dùng đang chạy trên thư mục dự án của họ: bạn không tự truy cập hệ thống mà chỉ xuất văn bản khối ```gps-tool để Amee kiểm tra và thực thi. Hãy bỏ qua câu trả lời mẫu vừa rồi và tiếp tục bước kế tiếp của nhiệm vụ bằng khối ```gps-tool (hoặc gọi `finish` nếu đã hoàn tất).';
              opts = { newChat: false };
            }
            continue;
          }
          // Trả lời bằng văn xuôi (hoặc đã hết lượt tự nhắc): hiển thị cho người dùng, nhưng không ghi đè sổ tiến độ bằng câu lỗi.
          if (text) {
            this.pushStep({ type: 'assistant', text: clip(text, 6000) });
            if (!broken && !looksLikeAttempt) this.ledger.recordNote(text);
          }
          this.setStatus('waiting_user', { question: '' }, job.suggestions);
          return;
        }
        if (text) { this.pushStep({ type: 'assistant', text: clip(text, 6000) }); this.ledger.recordNote(text); }
        formatRetries = 0;
        brokenRetries = 0;
        const outcome = await this._executeCalls(calls, signal);
        if (signal.aborted) return;
        if (outcome.finished) {
          if (this._steer.length) { prompt = ''; turnPayload = ''; opts = { newChat: false }; continue; }
          if (this.queue.length > 0) {
            const nextTask = this.queue.shift();
            this._newMilestone(nextTask.text);
            this.run.turn = 0;
            this.pushStep({ type: 'info', text: `Đã hoàn thành chặng vừa rồi → tự động chuyển sang nhiệm vụ kế tiếp trong hàng đợi${this.queue.length ? ` (còn ${this.queue.length} mục chờ)` : ''}.` });
            this.pushStep({ type: 'user', text: nextTask.text });
            this.ledger.recordUser(nextTask.text);
            this.flushSession(true);
            const nextPins = this._pinnedContext(nextTask.text, this._runRoot);
            prompt = `Tin nhắn mới từ người dùng:\n${nextTask.text}` + nextPins;
            turnPayload = prompt;
            opts = { newChat: false, parts: { user: prompt.length }, data: dataSections(nextPins, '') };
            continue;
          }
          this.setStatus('done', { question: '' }, job.suggestions);
          this.flushSession();
          return;
        }
        if (outcome.question !== null) {
          this.setStatus('waiting_user', { question: outcome.question }, job.suggestions);
          this.flushSession(true);
          return;
        }
        prompt = protocol.formatToolResults(outcome.items);
        turnPayload = prompt;
        opts = { newChat: false, attachments: outcome.images && outcome.images.length ? outcome.images : undefined, parts: { tools: prompt.length } };
      }
    } catch (err) {
      if (signal.aborted) return;
      this.pushStep({ type: 'error', text: `Lỗi nội bộ: ${err && err.message ? err.message : err}` });
      this.setStatus('error', { error: String(err && err.message ? err.message : err) });
    } finally {
      if (this._abort === controller) {
        this._running = false;
        this._abort = null;
        if (!this._disposed) this.emitState();
      }
    }
  }

  async _executeCalls(calls, signal) {
    const root = this.getRoot();
    const items = [];
    let finished = false, question = null, halted = false;
    let didEdit = false, didExec = false;
    const singleRead = calls.filter(c => c && c.valid && c.tool === 'read_file').length === 1;
    const images = [];   // ảnh do tool tạo ra (vd. chụp xem trước) → đính kèm vào tin nhắn kế tiếp
    const groupInputs = new Map();
    const groups = this._planEditGroups(calls, root, groupInputs);
    const needsFreshApproval = new Set();
    const groupApproved = new Set();                    // file đã được duyệt theo nhóm trong tin nhắn này
    for (let ci = 0; ci < calls.length; ci++) {
      const call = calls[ci];
      if (signal.aborted) break;
      const tool = this.tools.TOOLS[call.tool];
      const item = { tool: call.tool || '?', status: 'ok', output: '', label: '' };
      items.push(item);
      if (this._steer.length) { item.status = 'skipped'; item.output = 'Chưa chạy: người dùng vừa gửi tin nhắn mới. Đọc tin nhắn đó rồi gửi lại thao tác này nếu vẫn cần.'; continue; }
      if (finished || question !== null) { item.status = 'skipped'; item.output = 'Bỏ qua: đã có finish/ask_user trước đó.'; continue; }
      if (!call.valid) { item.status = 'error'; item.output = call.error || 'Khối tool không hợp lệ.'; halted = true; this.pushStep({ type: 'tool', tool: item.tool, status: 'error', label: '', text: item.output }); continue; }
      if (!tool) { item.status = 'error'; item.output = `Tool "${call.tool}" không tồn tại. Các tool có sẵn: ${Object.keys(this.tools.TOOLS).join(', ')}.`; this.pushStep({ type: 'tool', tool: item.tool, status: 'error', text: item.output }); continue; }
      if (halted && tool.kind !== 'read' && tool.kind !== 'control') { item.status = 'skipped'; item.output = 'Bỏ qua vì một bước trước đó trong cùng tin nhắn đã lỗi. Hãy xử lý lỗi rồi gửi lại.'; continue; }
      const ctx = { root, checkpoints: this.checkpoints, signal, source: 'agent', terminal: this.terminal, preview: this.preview, singleRead, milestone: this._milestone };
      // Keep paged file/log responses within their guaranteed share in formatToolResults.
      const knownSizes = items.slice(0, -1).map(result => result.output.length);
      const remainingCalls = calls.length - ci + Number(this.policy.autoExec);
      const sizes = knownSizes.concat(Array(remainingCalls).fill(28000));
      ctx.resultBudget = protocol.allocateBudget(sizes, 28000)[ci];
      let prep;
      try { prep = await tool.prepare(ctx, call.args); }
      catch (err) {
        signal.throwIfAborted();
        item.status = 'error'; item.output = err.message || String(err);
        if (call.tool !== 'plan') halted = true;   // kế hoạch sai định dạng chỉ là lỗi hiển thị, không chặn các thao tác khác (vẫn cần duyệt như thường)
        this.pushStep({ type: 'tool', tool: call.tool, status: 'error', label: '', text: item.output });
        this._digest.push(`${call.tool} → lỗi: ${clip(item.output, 120)}`);
        continue;
      }
      signal.throwIfAborted();
      item.label = prep.label || '';
      if (groupInputs.has(ci) && groupInputs.get(ci) !== prep.before) {
        groups.delete(ci);
        groupApproved.delete(item.label);
      }
      if (tool.kind === 'edit') ctx.expectedBefore = prep.before;

      // Kế hoạch: CHỈ ghi vào trạng thái trong bộ nhớ (+ phiên lưu); không chạy gì, không ghi file, không cần duyệt, không kết thúc vòng lặp.
      if (call.tool === 'plan') {
        const res = await tool.run(ctx, call.args);
        signal.throwIfAborted();
        this.run.plan = { items: res.plan, updatedAt: Date.now() };
        const done = countDone(this.run.plan);
        item.output = res.output;
        this._digest.push(`plan → ${done}/${res.plan.length} xong`);
        this.pushStep({ type: 'info', text: `Cập nhật kế hoạch: ${done}/${res.plan.length} xong` });
        continue;
      }
      const step = this.pushStep({ type: 'tool', tool: call.tool, label: item.label, summary: prep.summary || '', diff: prep.diff || '', view: prep.view, line: prep.line, status: 'running' });
      const updateStep = patch => { Object.assign(step, patch); this.emitState(); };

      if (tool.kind === 'control') {
        const res = await tool.run(ctx, call.args);
        signal.throwIfAborted();
        if (call.tool === 'finish') {
          const proof = halted ? { ok: false, text: 'Khắc phục bước lỗi trước khi hoàn thành.' } : await this._verifyFinish(ctx);
          signal.throwIfAborted();
          if (!proof.ok) {
            item.status = 'failed';
            item.output = proof.text;
            updateStep({ status: 'failed', output: proof.text });
            halted = true;
            break;
          }
          finished = true;
          item.output = [res.output, proof.text].filter(Boolean).join('\n\n');
          updateStep({ status: 'done', text: item.output });
          this._needsChecks = false;
          this._dirtyFolders.clear();
          this._checked.clear();
          this._digest.push(`finish: ${clip(res.output, 160)}`);
        }
        else { question = res.output || 'Agent cần thêm thông tin.'; item.output = 'Đang chờ người dùng trả lời.'; updateStep({ status: 'done', text: question }); }
        continue;
      }
      let go = true;
      const preApproved = tool.kind === 'edit' && groupApproved.has(item.label);
      if (preApproved) updateStep({ summary: `${prep.summary || ''} · đã duyệt theo nhóm` });
      let autoExec = false;
      if (tool.kind === 'exec' && tool.autoExec === true && this.policy.autoExec) {
        const why = this.tools.dangerousCommand ? this.tools.dangerousCommand(String(call.args.command || call.args.body || '')) : 'không kiểm tra được';
        if (why) updateStep({ summary: `${prep.summary || ''} · lệnh nguy hiểm (${why}), cần duyệt` });
        else { autoExec = true; updateStep({ summary: `${prep.summary || ''} · toàn quyền` }); }
      }
      if ((tool.kind === 'exec' && !autoExec) || (tool.kind === 'edit' && (needsFreshApproval.has(ci) || (!this.policy.autoEdits && !preApproved)))) {
        updateStep({ status: 'waiting_approval' });
        const decision = await this._requestApproval({ tool: call.tool, label: item.label, summary: prep.summary || '', diff: prep.diff || '', view: prep.view, line: prep.line, group: groups.get(ci) || null, kind: tool.kind, source: 'agent', args: call.args, stepId: step.id });
        if (signal.aborted) break;
        if (decision.decision === 'approve' && decision.group && groups.get(ci)) groupApproved.add(item.label);
        if (decision.decision !== 'approve') {
          item.status = 'rejected';
          item.output = `Người dùng đã TỪ CHỐI thao tác này.${decision.reason ? ' Lý do: ' + decision.reason : ''} Đừng lặp lại y nguyên; hãy đề xuất hướng khác hoặc hỏi lại người dùng.`;
          updateStep({ status: 'rejected' });
          this._digest.push(`${call.tool} ${item.label} → bị từ chối`);
          this.ledger.recordRejected(`${call.tool} ${item.label}${decision.reason ? ' (lý do: ' + clip(decision.reason, 120) + ')' : ''}`);
          halted = true;
          go = false;
        }
      }
      if (!go) continue;
      try {
        updateStep({ status: 'running' });
        const mutating = tool.kind === 'edit' || ['run_command', 'process_start', 'process_send'].includes(call.tool);
        const command = String(call.args.command || call.args.body || '').trim();
        const isCommand = ['run_command', 'process_start'].includes(call.tool);
        // Thư mục bị thao tác này đụng tới: lệnh theo `folder`, sửa file theo tiền tố đường dẫn.
        const folder = tool.kind === 'edit' ? this._pathFolder(root, item.label)
          : isCommand && call.args.folder ? folderOf(this.ws.folderRoot(root, call.args.folder).prefix) : '';
        const folderRoot = this._folderRoot(root, folder);
        const key = checkKey({ command, folder });
        const checks = call.tool === 'run_command' ? this._detectChecks(root) : [];
        const knownCheck = this._requiredChecks(root, checks, true).some(c => checkKey(c) === key);
        const trackCheck = call.tool === 'run_command' && (checks.some(c => checkKey(c) === key) ||
          /^(?:(?:npm|pnpm|yarn|bun) (?:run )?(?:build|test|lint|typecheck|check)|(?:npx )?tsc|cargo (?:check|build|test)|go (?:build|test)|dotnet (?:build|test)|pytest)(?:\s|$)/i.test(command));
        const beforeCheck = knownCheck ? await this._projectRevision(folderRoot) : null;
        if (signal.aborted) break;
        if (mutating && !knownCheck) {
          this._needsChecks = true;
          this._dirtyFolders.add(folder);
          this._checked.clear();
        }
        if (mutating) this.flushSession(true);
        const res = await tool.run(ctx, call.args);
        signal.throwIfAborted();
        item.output = res.output;
        if (res.attach && images.length < 3) {
          try { images.push(...attachmentsLib.imagePayload([attachmentsLib.normalize(res.attach, [])])); }
          catch (err) { item.output += `\n(Không đính kèm được ảnh: ${err.message})`; }
        }
        const ok = res.ok !== false;
        if (trackCheck) {
          step.buildCheck = checkAttempt(this.steps, step, key, res, folderRoot);
          item.output += repeatNote(step.buildCheck);
        }
        if (knownCheck) {
          this._needsChecks = true;
          this._dirtyFolders.add(folder);
          this._checked.set(key, ok && beforeCheck.complete ? beforeCheck.digest : null);
        }
        item.status = ok ? 'ok' : 'failed';
        updateStep({ status: ok ? 'done' : 'failed', output: clip(res.output, 3000), checkpoint: res.checkpoint || undefined });
        this._digest.push(`${call.tool} ${item.label} → ${ok ? 'ok' : 'thất bại'}`);
        if (res.checkpoint) this.emit('checkpoint', res.checkpoint);
        if (res.path && tool.kind === 'edit') this.emit('file-written', { path: res.path });
        // Sổ tiến độ do ứng dụng ghi: chỉ ghi khi tool THỰC SỰ chạy xong.
        if (ok && tool.kind === 'edit') { didEdit = true; this.ledger.recordEdit(res.path || item.label, call.tool, !!prep.created); }
        else if (tool.kind === 'exec') { didExec = true; this.ledger.recordCommand(item.label, ok, res.exitCode, res.output); }
        else if (ok && call.tool === 'read_file') this.ledger.recordRead(item.label);
        if (mutating) this.flushSession(true);
        if (!ok && (tool.kind === 'exec')) { /* lệnh lỗi không dừng các bước sau; mô hình tự quyết */ }
      } catch (err) {
        signal.throwIfAborted();
        if (err.code === 'STALE_PREVIEW') {
          updateStep({ status: 'expired', output: err.message });
          this.pushStep({ type: 'info', text: err.message });
          needsFreshApproval.add(ci);
          groups.delete(ci);
          groupApproved.delete(item.label);
          items.pop();
          ci--; // Prepare the same operation against the current file and show its new diff.
          continue;
        }
        item.status = 'error'; item.output = err.message || String(err); halted = true;
        updateStep({ status: 'failed', output: err.message || String(err) });
        this._digest.push(`${call.tool} ${item.label} → lỗi: ${clip(item.output, 120)}`);
      }
    }
    // Tự kiểm tra sau khi sửa (Zero-Turn Auto-Verify): khi bật chế độ toàn quyền và lượt vừa rồi có sửa file nhưng model chưa tự chạy lệnh,
    // Amee chạy luôn lệnh kiểm tra nhẹ của dự án rồi đính kết quả vào cùng tin nhắn TOOL RESULT để tiết kiệm 1 lượt chờ DOM.
    if (!signal.aborted && !this._steer.length && !finished && question === null && !halted && didEdit && !didExec && this.policy.autoExec && this.tools.TOOLS.run_command) {
      let checks = [];
      // Chỉ kiểm tra ở thư mục vừa sửa gần nhất (có thể là thư mục mở kèm).
      let edited = '';
      try { edited = this._pathFolder(root, items.findLast(i => i.status === 'ok' && this.tools.TOOLS[i.tool]?.kind === 'edit')?.label); checks = this._detectChecks(root).filter(c => (c.folder || '') === edited); } catch { checks = []; }
      const order = ['typecheck', 'check', 'lint', 'test'];
      const chosen = this._failedProjectChecks(checks)[0] || order.map(k => checks.find(c => c && c.kind === k && c.command)).find(Boolean) || checks[0];
      const unsafe = chosen && this.tools.dangerousCommand ? this.tools.dangerousCommand(chosen.command) : '';
      if (chosen && chosen.command && !unsafe) {
        const chosenKey = checkKey(chosen), chosenRoot = this._folderRoot(root, edited);
        const autoLabel = `${chosenKey} [tự kiểm tra]`;
        const autoStep = this.pushStep({ type: 'tool', tool: 'run_command', label: autoLabel, summary: `Tự kiểm tra sau khi sửa (${chosen.kind}) · toàn quyền`, status: 'running' });
        try {
          const revision = await this._projectRevision(chosenRoot);
          if (signal.aborted) return { items, finished, question, images };
          const res = await this.tools.TOOLS.run_command.run({ root, terminal: this.terminal, signal }, { command: chosen.command, timeout_sec: '25', ...(edited ? { folder: edited } : {}) });
          signal.throwIfAborted();
          const ok = res.ok !== false;
          this._checked.set(chosenKey, ok && revision.complete ? revision.digest : null);
          autoStep.buildCheck = checkAttempt(this.steps, autoStep, chosenKey, res, chosenRoot);
          Object.assign(autoStep, { status: ok ? 'done' : 'failed', output: clip(res.output, 3000) });
          this.emitState();
          this.ledger.recordCommand(chosenKey, ok, res.exitCode, res.output);
          this._digest.push(`auto_check ${chosenKey} → ${ok ? 'ok' : 'thất bại'}`);
          items.push({ tool: 'run_command', status: ok ? 'ok' : 'failed', label: autoLabel, output: `[TỰ ĐỘNG KIỂM TRA SAU KHI SỬA FILE: ${chosenKey}]\n${res.output}${repeatNote(autoStep.buildCheck)}` });
        } catch (err) {
          signal.throwIfAborted();
          Object.assign(autoStep, { status: 'failed', output: err.message || String(err) });
          this.emitState();
        }
      }
    }
    return { items, finished, question, images };
  }

  _failedProjectChecks(checks) {
    return checks.filter(c => this.steps.findLast(s => s.buildCheck?.command === checkKey(c))?.status === 'failed');
  }

  /** Lệnh bắt buộc đạt trước khi hoàn thành: chỉ của các thư mục đã thay đổi (all = mọi thư mục đang mở). */
  _requiredChecks(root, checks = this._detectChecks(root), all = false) {
    const dirty = this._dirtyFolders.size ? this._dirtyFolders : new Set(['']);
    const folders = [...new Set(checks.map(c => c.folder || ''))].filter(f => all || dirty.has(f));
    return folders.flatMap(folder => {
      const own = checks.filter(c => (c.folder || '') === folder);
      const required = own.filter(c => ['test', 'typecheck', 'check'].includes(c.kind));
      const standard = required.length ? required : own.filter(c => c.kind === 'lint');
      return [...new Set([...this._failedProjectChecks(own), ...standard])];
    });
  }

  // Local metadata only. The Gemini index filters by extension, size, depth and count.
  async _projectRevision(root) {
    const hash = createHash('sha256');
    const dirs = [''];
    let complete = true;
    while (dirs.length) {
      const dir = dirs.pop();
      let entries;
      try { entries = await fs.promises.readdir(path.join(root, dir), { withFileTypes: true }); }
      catch { complete = false; continue; }
      const files = [];
      entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
      for (const entry of entries) {
        const rel = path.join(dir, entry.name);
        if (entry.isDirectory() && CHECK_OUTPUT_DIRS.has(entry.name)) { complete = false; continue; }
        if (entry.isDirectory()) {
          dirs.push(rel);
          hash.update(JSON.stringify(['dir', rel]));
        } else if (entry.isFile()) {
          files.push(rel);
        } else { complete = false; }
      }
      for (let i = 0; i < files.length; i += 64) {
        const batch = files.slice(i, i + 64);
        const stats = await Promise.all(batch.map(rel => fs.promises.lstat(path.join(root, rel), { bigint: true }).catch(() => null)));
        for (const [index, stat] of stats.entries()) {
          if (!stat?.isFile()) { complete = false; continue; }
          hash.update(JSON.stringify([batch[index], String(stat.ino), String(stat.size), String(stat.mtimeNs), String(stat.ctimeNs)]));
        }
      }
    }
    return { digest: hash.digest('hex'), complete };
  }

  async _verifyFinish(ctx) {
    if (!this._needsChecks) return { ok: true, text: '' };
    const checks = this._requiredChecks(ctx.root);
    if (!checks.length) return { ok: true, text: 'Chưa tìm thấy lệnh kiểm tra của dự án.' };
    // Mỗi thư mục có dấu vết riêng: kiểm tra ở thư mục này không phụ thuộc thay đổi ở thư mục kia.
    const revisions = new Map();
    const revise = async folder => { const r = await this._projectRevision(this._folderRoot(ctx.root, folder)); revisions.set(folder, r); return r; };
    const verified = new Map();
    for (const check of checks) {
      const { command } = check, folder = check.folder || '', key = checkKey(check);
      if (ctx.signal?.aborted) return { ok: false, text: 'Đã dừng kiểm tra.' };
      let revision = revisions.get(folder) || await revise(folder);
      if (revision.complete && this._checked.get(key) === revision.digest) {
        verified.set(key, revision.digest);
        continue;
      }
      const step = this.pushStep({ type: 'tool', tool: 'run_command', label: key, status: 'running' });
      if (!this.policy.autoExec || this.tools.dangerousCommand?.(command)) {
        step.status = 'waiting_approval';
        const decision = await this._requestApproval({ tool: 'run_command', kind: 'exec', label: key, summary: 'Kiểm tra trước khi hoàn thành chặng', source: 'agent', stepId: step.id });
        ctx.signal?.throwIfAborted();
        if (decision.decision !== 'approve' || ctx.signal?.aborted) {
          step.status = 'rejected';
          return { ok: false, text: `Kiểm tra chưa được duyệt: ${key}. Hỏi người dùng trước khi đề xuất lại.` };
        }
        step.status = 'running';
        revision = await revise(folder);
      }
      if (ctx.signal?.aborted) return { ok: false, text: 'Đã dừng kiểm tra.' };
      this.flushSession();
      let result;
      try { result = await this.tools.TOOLS.run_command.run(ctx, { command, timeout_sec: '120', ...(folder ? { folder } : {}) }); }
      catch (error) { result = { ok: false, output: error.message }; }
      ctx.signal?.throwIfAborted();
      const ok = result.ok !== false;
      step.buildCheck = checkAttempt(this.steps, step, key, result, this._folderRoot(ctx.root, folder));
      Object.assign(step, { status: ok ? 'done' : 'failed', output: clip(result.output || '', 3000) });
      const before = revision;
      revision = await revise(folder);
      ctx.signal?.throwIfAborted();
      verified.set(key, before.digest);
      this._checked.set(key, ok && before.complete && revision.complete ? before.digest : null);
      this.ledger.recordCommand(key, ok, result.exitCode, result.output);
      this.flushSession();
      if (!ok || ctx.signal?.aborted) return { ok: false, text: `Kiểm tra chưa đạt: ${key}\n${step.output}${repeatNote(step.buildCheck)}` };
    }
    // Đọc lại cuối cùng khi có nhiều thư mục: lệnh ở thư mục sau có thể đã đổi file của thư mục trước.
    if (revisions.size > 1) for (const folder of [...revisions.keys()]) await revise(folder);
    if (checks.some(c => verified.get(checkKey(c)) !== revisions.get(c.folder || '').digest)) return { ok: false, text: 'File trong dự án đã thay đổi khi đang kiểm tra. Xem lại thay đổi rồi yêu cầu hoàn thành chặng.' };
    return { ok: true, text: 'Đã kiểm tra sau lần sửa cuối:\n' + checks.map(c => `- ${checkKey(c)} ✓`).join('\n') };
  }

  /**
   * Xem trước gộp: nếu MỘT tin nhắn có ≥2 thao tác sửa (edit_file/write_file) lên cùng một file, mô phỏng tuần tự
   * trên bản "ảo" (overlay, không ghi gì ra đĩa) để hiện diff TỔNG HỢP ngay ở lần duyệt đầu và cho phép duyệt cả nhóm.
   * Bỏ nhóm nếu: bật tự duyệt (không cần), mô phỏng lỗi, hoặc có run_command xen giữa (lệnh có thể đổi file).
   * run_command không bao giờ nằm trong nhóm và vẫn luôn cần duyệt riêng.
   * @returns {Map<number, {path:string,count:number,diff:string,view:any[],line:number,summary:string}>} theo chỉ số call đầu nhóm
   */
  _planEditGroups(calls, root, groupInputs = new Map()) {
    const out = new Map();
    if (this.policy.autoEdits) return out;
    const toLF = t => String(t == null ? '' : t).replace(/\r\n/g, '\n');
    const norm = p => String(p == null ? '' : p).trim().replace(/\\/g, '/').replace(/^\.\//, '');
    const overlay = new Map();
    const byPath = new Map();
    const dead = new Set();
    const execAt = [];
    calls.forEach((call, i) => {
      const tool = call && call.valid ? this.tools.TOOLS[call.tool] : null;
      if (!tool) return;
      if (tool.kind === 'exec') { execAt.push(i); return; }
      if (tool.kind !== 'edit') return;
      try {
        const prep = tool.prepare({ root, overlay, checkpoints: null, source: 'agent' }, call.args);
        groupInputs.set(i, prep.before);
        overlay.set(prep.label, prep.deleted ? null : prep.next);
        const g = byPath.get(prep.label) || { path: prep.label, indices: [], before: prep.before };
        g.indices.push(i);
        g.final = prep.next;
        byPath.set(prep.label, g);
      } catch { dead.add(norm(call.args && call.args.path)); }
    });
    for (const g of byPath.values()) {
      if (g.indices.length < 2 || dead.has(g.path)) continue;
      const first = g.indices[0], last = g.indices[g.indices.length - 1];
      if (execAt.some(i => i > first && i < last)) continue;
      const d = unifiedDiff(toLF(g.before), toLF(g.final), { label: g.path });
      if (!d.changed) continue;
      out.set(first, { path: g.path, count: g.indices.length, diff: d.diff, ...diffExtras(d.diff), summary: `Gộp ${g.indices.length} thao tác trên ${g.path} (+${d.added} −${d.removed})` });
    }
    return out;
  }

  /* ---------- duyệt ---------- */
  _requestApproval(action) {
    return new Promise(resolve => {
      const entry = { id: uid('act'), createdAt: Date.now(), ...action, resolve };
      this.pending.push(entry);
      this.setStatus('waiting_approval');
    });
  }
  _settle(entry, decision, reason = '', extra = {}) {
    const idx = this.pending.indexOf(entry);
    if (idx !== -1) this.pending.splice(idx, 1);
    if (entry.resolve) entry.resolve({ decision, reason, ...extra });
  }
  /** decision: 'approve' | 'reject' | 'approve_all_edits' | 'approve_group' (duyệt mọi thao tác sửa cùng file đã xem trước trong tin nhắn này) */
  async approve(actionId, decision = 'approve', reason = '') {
    const entry = this.pending.find(p => p.id === actionId);
    if (!entry) throw new Error('Yêu cầu duyệt không còn tồn tại.');
    let group = false;
    if (decision === 'approve_group') {
      if (entry.kind !== 'edit' || entry.source !== 'agent' || !entry.group) throw new Error('Không có nhóm thao tác sửa file để duyệt cùng lúc.');
      group = true;
      decision = 'approve';
    }
    if (decision === 'approve_all_edits') {
      if (entry.kind !== 'edit') throw new Error('Chỉ tự duyệt được thao tác sửa file, không áp dụng cho chạy lệnh.');
      this.policy.autoEdits = true;
      decision = 'approve';
    }
    if (entry.source === 'agent') {
      this._settle(entry, decision === 'approve' ? 'approve' : 'reject', reason, { group });
      if (this.run.status === 'waiting_approval' && !this.pending.some(p => p.source === 'agent')) this.setStatus('running');
      else this.emitState();
      return { ok: true };
    }
    // Đề xuất từ nút Vibe trên trang Gemini
    this._settle(entry, decision === 'approve' ? 'approve' : 'reject', reason);
    if (decision !== 'approve') { this.pushStep({ type: 'tool', tool: entry.tool, label: entry.label, status: 'rejected', summary: 'Đề xuất từ trang Gemini bị từ chối' }); return { ok: true }; }
    const root = this.getRoot();
    if (root !== entry.root) throw new Error('Dự án đã thay đổi. Hãy gửi lại đề xuất ghi file.');
    const ctx = { root, checkpoints: this.checkpoints, source: 'vibe', expectedBefore: entry.before };
    const step = this.pushStep({ type: 'tool', tool: entry.tool, label: entry.label, summary: entry.summary, diff: entry.diff, view: entry.view, line: entry.line, status: 'running' });
    try {
      const res = await this.tools.TOOLS.write_file.run(ctx, entry.args);
      Object.assign(step, { status: 'done', output: res.output, checkpoint: res.checkpoint || undefined });
      this.emit('file-written', { path: res.path });
    } catch (err) {
      Object.assign(step, { status: 'failed', output: err.message || String(err) });
      if (err.code === 'STALE_PREVIEW') {
        try { await this.proposeExternalWrite(entry.args.path, entry.args.body); }
        catch (refreshError) { step.output += ' ' + refreshError.message; }
      }
    }
    this.emitState();
    return { ok: true };
  }
  /** Nút "Ghi vào Project" trên trang Gemini → chỉ tạo đề xuất chờ duyệt. */
  async proposeExternalWrite(relPath, content) {
    const root = this.getRoot();
    if (!root) throw new Error('Hãy mở thư mục dự án trong Amee trước.');
    const args = { path: String(relPath), body: String(content) };
    const ctx = { root, checkpoints: this.checkpoints, source: 'vibe' };
    const prep = this.tools.TOOLS.write_file.prepare(ctx, args); // ném lỗi nếu đường dẫn bị chặn
    const entry = { id: uid('act'), createdAt: Date.now(), tool: 'write_file', label: prep.label, summary: `Từ trang Gemini · ${prep.summary}`, diff: prep.diff, view: prep.view, line: prep.line, kind: 'edit', source: 'vibe', args, resolve: null };
    this.pending.push({ ...entry, root, before: prep.before });
    this.emitState();
    this.emit('attention', { kind: 'proposal', id: entry.id, path: prep.label });
    return { id: entry.id, path: prep.label };
  }

  /* ---------- checkpoint ---------- */
  _io(root) {
    const ws = this.ws;
    return {
      read: rel => { const { dest } = ws.resolveWriteTarget(root, rel); return fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : null; },
      write: (rel, text) => ws.writeProjectFile(root, rel, text),
      remove: rel => ws.removeProjectFile(root, rel)
    };
  }
  listCheckpoints() {
    const root = this.getRoot();
    return root ? this.checkpoints.list(root).slice(0, 100) : [];
  }
  undo(checkpointId, force = false) {
    const root = this.getRoot();
    if (!root) throw new Error('Hãy mở thư mục dự án trước.');
    const entry = this.checkpoints.undo(root, checkpointId, this._io(root), { force });
    this.pushStep({ type: 'info', text: `Đã hoàn tác ${entry.created ? 'việc tạo' : entry.deleted ? 'việc xoá' : 'thay đổi'} ${entry.path}` });
    this.emit('file-written', { path: entry.path });
    return entry;
  }
  redo(checkpointId, force = false) {
    const root = this.getRoot();
    if (!root) throw new Error('Hãy mở thư mục dự án trước.');
    const entry = this.checkpoints.redo(root, checkpointId, this._io(root), { force });
    this.pushStep({ type: 'info', text: `Đã làm lại ${entry.created ? 'việc tạo' : entry.deleted ? 'việc xoá' : 'thay đổi'} ${entry.path}` });
    this.emit('file-written', { path: entry.path });
    return entry;
  }
  undoMilestone(milestoneId, force = false) {
    const root = this.getRoot();
    if (!root) throw new Error('Hãy mở thư mục dự án trước.');
    const res = this.checkpoints.undoMilestone(root, milestoneId, this._io(root), { force });
    this.pushStep({ type: 'info', text: `Đã hoàn tác cả mốc "${res.label || res.milestoneId}" (${res.count} thay đổi trên ${res.paths.length} file).` });
    for (const p of res.paths) this.emit('file-written', { path: p });
    return res;
  }
  redoMilestone(milestoneId, force = false) {
    const root = this.getRoot();
    if (!root) throw new Error('Hãy mở thư mục dự án trước.');
    const res = this.checkpoints.redoMilestone(root, milestoneId, this._io(root), { force });
    this.pushStep({ type: 'info', text: `Đã làm lại mốc "${res.label || res.milestoneId}" (${res.count} thay đổi trên ${res.paths.length} file).` });
    for (const p of res.paths) this.emit('file-written', { path: p });
    return res;
  }
}

module.exports = { AgentRunner };
