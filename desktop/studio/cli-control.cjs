'use strict';

// One budget for the project's current Studio session. Every CLI invocation,
// including independent advice, batch calls and reviews, passes this gate.
class StudioCliControl {
  constructor({
    isOut = () => false,
    windowOf = () => null,
    changed = () => {},
    load = () => null,
    save = () => {},
  } = {}) {
    this.isOut = isOut;
    this.windowOf = windowOf;
    this.changed = changed;
    this.load = load;
    this.save = save;
    this.limit = 0;
    this.used = 0;
    this.memory = new Map();
  }
  prefs(id) {
    if (!this.memory.has(id)) {
      const p = this.load(id);
      this.memory.set(id, {
        mode: p?.mode === 'drawing' ? 'drawing' : 'auto',
        after: p?.after || '',
        since: p?.since || 0,
        renewed: false,
      });
    }
    return this.memory.get(id);
  }
  assertAvailable(spec) {
    if (spec?.kind !== 'cli' || !spec.profileId) throw new Error('Chưa chọn AI.');
    if (this.limit && this.used >= this.limit)
      throw new Error('Đã hết lượt AI của buổi vẽ. Hãy mở phần Lượt AI để điều chỉnh.');
    if (this.isOut(spec.profileId, spec.model))
      throw new Error('Tài khoản đã hết hạn mức. Chọn tài khoản khác hoặc đợi cấp lại.');
  }
  charge(spec) {
    this.assertAvailable(spec);
    this.used++;
    this.changed();
  }
  history(id, chat) {
    const { mode, after, since } = this.prefs(id);
    if (mode === 'drawing') return [];
    if (!after) return chat;
    const i = chat.findIndex((m) => m.id === after);
    return i < 0 ? chat.filter((m) => m.at > since) : chat.slice(i + 1);
  }
  shouldRenew(id, brain) {
    const prefs = this.prefs(id),
      ctx = brain?.session?.state.context;
    const full = !!(ctx?.window && ctx.used >= ctx.window * 0.85);
    if (full) prefs.renewed = true;
    return prefs.mode === 'drawing' || full;
  }
  manage(agent, id, command = {}) {
    const chat = agent.svc.session(id).chat;
    const prefs = this.prefs(id),
      busy = agent.running(id);
    const action = command?.action;
    if (action === 'limit') {
      if (!Number.isInteger(command.limit) || command.limit < 0 || command.limit > 9999)
        throw new Error('Nhập số lượt từ 0 đến 9999.');
      this.limit = command.limit;
    }
    if (action === 'restart') {
      if (agent.runs.size || agent.asking.size) throw new Error('Đợi AI hoàn tất rồi thử lại.');
      this.used = 0;
    }
    if (action === 'reset' || action === 'mode') {
      if (busy) throw new Error('Đợi AI hoàn tất rồi thử lại.');
      if (action === 'mode') prefs.mode = command.mode === 'drawing' ? 'drawing' : 'auto';
      if (action === 'reset') {
        prefs.after = chat.at(-1)?.id || '';
        prefs.since = chat.at(-1)?.at || 0;
      }
      this.save(id, { mode: prefs.mode, after: prefs.after, since: prefs.since });
      prefs.renewed = false;
      agent.forget(id);
    }
    if (action) this.changed();
    const state = agent.brains.get(id)?.brain.session?.state;
    return {
      limit: this.limit,
      used: this.used,
      busy,
      mode: prefs.mode,
      renewed: prefs.renewed,
      profileId: state?.profileId || '',
      model: state?.model || '',
      effort: state?.effort || '',
      context: state?.context || null,
      thread: !!state?.thread,
      messages: this.history(id, chat)
        .filter((m) => m.role === 'user' || m.role === 'agent')
        .slice(-10).length,
    };
  }
}
module.exports = { StudioCliControl };
