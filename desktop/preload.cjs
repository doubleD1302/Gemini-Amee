'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const invoke = (channel,...args) => ipcRenderer.invoke(channel,...args);

/** API Agent gắn với một phiên (sessionId được gắn vào cuối mỗi lời gọi IPC; main xử lý mặc định là 'main'). */
function agentApi(sid) {
  return {
    state: () => invoke('agent:state', sid),
    start: goal => invoke('agent:start', goal, sid),
    reply: text => invoke('agent:reply', text, sid),
    retry: () => invoke('agent:retry', sid),
    rotateNext: () => invoke('agent:rotate-next', sid),
    previous: () => invoke('agent:previous', sid),
    openInEditor: (rel, line, editor) => invoke('agent:open-in-editor', rel, line, editor),
    resume: opts => invoke('agent:resume', opts, sid),
    discardPrevious: () => invoke('agent:discard-previous', sid),
    attach: (name, base64) => invoke('agent:attach', name, base64, sid),
    detach: id => invoke('agent:detach', id, sid),
    cancel: () => invoke('agent:cancel', sid),
    reset: () => invoke('agent:reset', sid),
    proposeWrite: (relPath, content) => invoke('agent:propose-write', relPath, content, sid),
    approve: (id, decision, reason) => invoke('agent:approve', id, decision, reason, sid),
    setPolicy: policy => invoke('agent:set-policy', policy, sid),
    jobPrompt: id => invoke('agent:job-prompt', id),
    checkpoints: () => invoke('agent:checkpoints'),
    undo: (id, force) => invoke('agent:undo', id, force, sid),
    onState: callback => {
      const listener = (_event, snapshot) => { if ((snapshot && snapshot.sessionId) === sid) callback(snapshot); };
      ipcRenderer.on('studio:agent', listener);
      return () => ipcRenderer.removeListener('studio:agent', listener);
    }
  };
}

contextBridge.exposeInMainWorld('studio', {
  init: () => invoke('studio:init'),
  chooseFolder: () => invoke('studio:choose-folder'),
  projects: {
    list: () => invoke('projects:list'),
    open: (id, root) => invoke('projects:open', id, root),
    addFolders: id => invoke('projects:add-folders', id),
    edit: (id, patch) => invoke('projects:edit', id, patch),
    reorder: (id, direction) => invoke('projects:reorder', id, direction),
    removeFolder: (id, root) => invoke('projects:remove-folder', id, root),
    remove: id => invoke('projects:remove', id),
    reveal: (id, root) => invoke('projects:reveal', id, root),
    search: (id, query) => invoke('projects:search', id, query),
    runAction: (id, index) => invoke('projects:run-action', id, index)
  },
  readFile: path => invoke('studio:read-file',path),
  writeFile: (path, content) => invoke('studio:write-file', path, content),
  search: query => invoke('studio:search',query),
  prepare: (question,activePath,isFollowUp,opts) => invoke('studio:prepare',question,activePath,isFollowUp,opts),
  send: (question,activePath,isFollowUp,opts) => invoke('studio:send',question,activePath,isFollowUp,opts),
  cancelJob: id => invoke('studio:cancel', id),
  resetChat: () => invoke('studio:reset-chat'),
  proposeWrite: (path, content) => invoke('agent:propose-write', path, content, 'main'),
  connection: () => invoke('studio:connection'),
  pairInfo: () => invoke('studio:pair-info'),
  copy: value => invoke('studio:copy',value),
  readClipboard: () => invoke('studio:read-clipboard'),
  openGemini: browser => invoke('studio:open-gemini', browser),
  showExtension: () => invoke('studio:show-extension'),
  importReply: (id,text) => invoke('studio:import-reply',id,text),
  onJob: callback => {
    const listener = (_event, message) => callback(message);
    ipcRenderer.on('studio:job', listener);
    return () => ipcRenderer.removeListener('studio:job',listener);
  },
  onConnection: callback => {
    const listener = (_event,info) => callback(info);
    ipcRenderer.on('studio:connection',listener);
    return () => ipcRenderer.removeListener('studio:connection',listener);
  },
  // Tệp Gemini tạo ra (chỉ theo id; byte đọc qua read để tạo blob URL trong giao diện).
  received: {
    read: id => invoke('received:read', id),
    open: id => invoke('received:open', id),
    reveal: id => invoke('received:reveal', id),
    save: id => invoke('received:save', id)
  },
  // Mở bộ chọn Drive/Photos/Sổ ghi chú/Nhập mã trong tab Gemini; kết quả về qua onUi.
  uploadSource: target => invoke('gemini:upload-source', target),
  onUi: callback => {
    const listener = (_event, ev) => callback(ev);
    ipcRenderer.on('studio:ui', listener);
    return () => ipcRenderer.removeListener('studio:ui', listener);
  },
  model: {
    get: () => invoke('model:get'),
    select: target => invoke('model:select', target),
    scan: () => invoke('model:scan'),
    thinking: level => invoke('model:thinking', level),
    onChange: callback => {
      const listener = (_event, state) => callback(state);
      ipcRenderer.on('studio:model', listener);
      return () => ipcRenderer.removeListener('studio:model', listener);
    }
  },
  settings: {
    get: () => invoke('settings:get'),
    set: patch => invoke('settings:set', patch),
    reset: () => invoke('settings:reset'),
    pickDir: () => invoke('settings:pick-dir'),
    checkUpdate: () => invoke('app:check-update'),
    openRelease: url => invoke('app:open-release', url)
  },
  preview: {
    status: () => invoke('preview:status'),
    open: url => invoke('preview:open', url),
    close: () => invoke('preview:close'),
    captureAttach: sid => invoke('preview:capture-attach', sid),
    onChange: callback => {
      const listener = (_event, st) => callback(st);
      ipcRenderer.on('studio:preview', listener);
      return () => ipcRenderer.removeListener('studio:preview', listener);
    }
  },
  terminal: {
    list: () => invoke('term:list'),
    start: (command, name) => invoke('term:start', command, name),
    read: (id, since, tail) => invoke('term:read', id, since, tail),
    send: (id, input) => invoke('term:send', id, input),
    stop: id => invoke('term:stop', id),
    stopAll: () => invoke('term:stop-all'),
    onUpdate: callback => {
      const listener = (_event, list) => callback(list);
      ipcRenderer.on('studio:terminal', listener);
      return () => ipcRenderer.removeListener('studio:terminal', listener);
    }
  },
  git: {
    status: () => invoke('git:status'),
    diff: (path, staged) => invoke('git:diff', path, staged),
    commit: req => invoke('git:commit', req)
  },
  rules: {
    get: () => invoke('rules:get'),
    save: text => invoke('rules:save', text),
    saveSkill: (name, text) => invoke('rules:save-skill', name, text),
    deleteSkill: name => invoke('rules:delete-skill', name),
    trust: hash => invoke('rules:trust', hash),
    revoke: () => invoke('rules:revoke')
  },
  agent: agentApi('main'),
  // Mỗi phiên song song có API riêng gắn với sessionId (tối đa 3: main, s2, s3).
  agentFor: sid => agentApi(String(sid || 'main')),
  sessions: {
    list: () => invoke('agent:sessions'),
    create: () => invoke('agent:new-session'),
    close: sid => invoke('agent:close-session', sid),
    onChange: callback => {
      const listener = (_event, list) => callback(list);
      ipcRenderer.on('studio:sessions', listener);
      return () => ipcRenderer.removeListener('studio:sessions', listener);
    }
  },
  // Codex CLI / Antigravity CLI: profile, model, hạn mức, phiên chạy trực tiếp trong thư mục project.
  cli: {
    profiles: () => invoke('cli:profiles'),
    addProfile: (kind, name) => invoke('cli:add-profile', kind, name),
    removeProfile: id => invoke('cli:remove-profile', id),
    login: id => invoke('cli:login', id),
    models: (id, refresh) => invoke('cli:models', id, refresh === true),
    quota: (id, refresh) => invoke('cli:quota', id, refresh === true),
    state: sid => invoke('cli:state', sid),
    send: (sid, prompt, opts) => invoke('cli:send', sid, prompt, opts),
    cancel: sid => invoke('cli:cancel', sid),
    reset: sid => invoke('cli:reset', sid),
    close: sid => invoke('cli:close', sid),
    onState: callback => {
      const listener = (_event, st) => callback(st);
      ipcRenderer.on('studio:cli', listener);
      return () => ipcRenderer.removeListener('studio:cli', listener);
    }
  },
  // Điều khiển từ điện thoại (LAN): xem link ghép nối, đổi mã. Bật/tắt qua settings.
  remote: {
    info: () => invoke('remote:info'),
    rotate: () => invoke('remote:rotate'),
    onChange: callback => {
      const listener = (_event, info) => callback(info);
      ipcRenderer.on('studio:remote', listener);
      return () => ipcRenderer.removeListener('studio:remote', listener);
    }
  },
  onFileWritten: callback => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('studio:file-written', listener);
    return () => ipcRenderer.removeListener('studio:file-written', listener);
  },
  onAttention: callback => {
    const listener = (_event, info) => callback(info);
    ipcRenderer.on('studio:attention', listener);
    return () => ipcRenderer.removeListener('studio:attention', listener);
  }
});
