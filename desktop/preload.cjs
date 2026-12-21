'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const invoke = (channel,...args) => ipcRenderer.invoke(channel,...args);

/** API Agent gắn với một phiên (sessionId được gắn vào cuối mỗi lời gọi IPC; main xử lý mặc định là 'main'). */
function agentApi(sid) {
  return {
    state: () => invoke('agent:state', sid),
    setRequirements: (text, runId) => invoke('agent:set-requirements', text, runId, sid),
    start: (goal, opts) => invoke('agent:start', goal, opts, sid),
    reply: (text, opts) => invoke('agent:reply', text, opts, sid),
    sendNow: (text, opts) => invoke('agent:send-now', text, opts, sid),
    sendQueuedNow: id => invoke('agent:send-queued-now', id, sid),
    queue: (text, opts) => invoke('agent:queue', text, opts, sid),
    unqueue: id => invoke('agent:unqueue', id, sid),
    clearQueue: () => invoke('agent:clear-queue', sid),
    runQueued: () => invoke('agent:run-queued', sid),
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
    checkpoints: () => invoke('agent:checkpoints', sid),
    undo: (id, force) => invoke('agent:undo', id, force, sid),
    redo: (id, force) => invoke('agent:redo', id, force, sid),
    undoMilestone: (milestoneId, force) => invoke('agent:undo-milestone', milestoneId, force, sid),
    redoMilestone: (milestoneId, force) => invoke('agent:redo-milestone', milestoneId, force, sid),
    worktreeDiff: () => invoke('agent:worktree-diff', sid),
    worktreeApply: () => invoke('agent:worktree-apply', sid),
    onState: callback => {
      const listener = (_event, snapshot) => { if ((snapshot && snapshot.sessionId) === sid) callback(snapshot); };
      ipcRenderer.on('studio:agent', listener);
      return () => ipcRenderer.removeListener('studio:agent', listener);
    }
  };
}

let windowHidden = false;
ipcRenderer.on('studio:window-hidden', (_event, hidden) => { windowHidden = hidden; });

contextBridge.exposeInMainWorld('studio', {
  integratedTitlebar: process.platform === 'win32',
  systemAudio: process.platform === 'win32',
  onWindowHidden: callback => {
    const notify = () => callback(windowHidden);
    ipcRenderer.on('studio:window-hidden', notify);
    notify();
    return () => ipcRenderer.removeListener('studio:window-hidden', notify);
  },
  chatHistory: {
    load: () => ipcRenderer.sendSync('history:chats'),
    save: (ids, changed) => ipcRenderer.sendSync('history:save-chats', ids, changed)
  },
  init: refresh => invoke('studio:init', refresh === true),
  chooseFolder: () => invoke('studio:choose-folder'),
  openReplyPath: (value, root, sid, preview) => invoke('studio:open-reply-path', value, root, sid, preview),
  projects: {
    history: () => invoke('projects:history'),
    openHistory: (project, root, id) => invoke('projects:open-history', project, root, id),
    onHistory: callback => {
      const listener = (_event, row) => callback(row);
      ipcRenderer.on('studio:work-history', listener);
      return () => ipcRenderer.removeListener('studio:work-history', listener);
    },
    list: () => invoke('projects:list'),
    open: (id, root) => invoke('projects:open', id, root),
    addFolders: id => invoke('projects:add-folders', id),
    edit: (id, patch) => invoke('projects:edit', id, patch),
    reorder: (id, direction) => invoke('projects:reorder', id, direction),
    removeFolder: (id, root) => invoke('projects:remove-folder', id, root),
    setTogether: (id, root, on) => invoke('projects:together', id, root, on),
    onActivity: callback => {
      const listener = (_event, activity) => callback(activity);
      ipcRenderer.on('studio:activity', listener);
      return () => ipcRenderer.removeListener('studio:activity', listener);
    },
    onWorkspace: callback => {
      const listener = (_event, index) => callback(index);
      ipcRenderer.on('studio:workspace', listener);
      return () => ipcRenderer.removeListener('studio:workspace', listener);
    },
    remove: id => invoke('projects:remove', id),
    reveal: (id, root) => invoke('projects:reveal', id, root),
    search: (id, query) => invoke('projects:search', id, query),
    runAction: (id, index) => invoke('projects:run-action', id, index)
  },
  readFile: path => invoke('studio:read-file',path),
  writeFile: (path, content) => invoke('studio:write-file', path, content),
  search: query => invoke('studio:search',query),
  folderPreview: (...args) => invoke('studio:folder-preview', ...args),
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
    info: id => invoke('received:info', id),
    open: id => invoke('received:open', id),
    reveal: id => invoke('received:reveal', id),
    save: id => invoke('received:save', id)
  },
  // Mở bộ chọn Drive/Photos/Sổ ghi chú/Nhập mã trong tab Gemini; kết quả về qua onUi.
  selectorRepair: (mode, rules) => invoke('gemini:selectors', mode, rules),
  uploadSource: target => invoke('gemini:upload-source', target),
  geminiUsage: language => invoke('gemini:usage', language),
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
  updates: {
    get: () => invoke('update:get'),
    check: () => invoke('update:check'),
    install: () => invoke('update:install'),
    onChange: callback => {
      const listener = (_event, state) => callback(state);
      ipcRenderer.on('studio:update', listener);
      return () => ipcRenderer.removeListener('studio:update', listener);
    }
  },
  inbox: {
    get: () => invoke('inbox:get'),
    onOpenUpdate: callback => {
      const listener = (_event, key) => callback(key);
      ipcRenderer.on('studio:open-update', listener);
      return () => ipcRenderer.removeListener('studio:open-update', listener);
    },
    markRead: id => invoke('inbox:read', id),
    remove: id => invoke('inbox:remove', id),
    clear: () => invoke('inbox:clear'),
    onChange: callback => {
      const listener = (_event, snap) => callback(snap);
      ipcRenderer.on('studio:inbox', listener);
      return () => ipcRenderer.removeListener('studio:inbox', listener);
    }
  },
  assistant: {
    welcome: opts => invoke('assistant:welcome', opts),
    picked: kind => invoke('assistant:picked', kind),
    related: (query, exclude) => invoke('assistant:related', query, exclude)
  },
  installLanguage: () => { try { return ipcRenderer.sendSync('app:install-language'); } catch { return ''; } },
  preview: {
    status: () => invoke('preview:status'),
    logs: opts => invoke('preview:logs', opts),
    clearLogs: () => invoke('preview:clear-logs'),
    open: url => invoke('preview:open', url),
    close: () => invoke('preview:close'),
    comparisonShot: () => invoke('preview:comparison-shot'),
    attachPair: (sid, reference, actual) => invoke('preview:attach-pair', sid, reference, actual),
    captureAttach: sid => invoke('preview:capture-attach', sid),
    onChange: callback => {
      const listener = (_event, st) => callback(st);
      ipcRenderer.on('studio:preview', listener);
      return () => ipcRenderer.removeListener('studio:preview', listener);
    }
  },
  terminal: {
    list: () => invoke('term:list'),
    start: (command, name, folder) => invoke('term:start', command, name, folder),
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
    status: folder => invoke('git:status', folder),
    diff: (path, staged, folder) => invoke('git:diff', path, staged, folder),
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
    create: opts => invoke('agent:new-session', opts),
    close: sid => invoke('agent:close-session', sid),
    onChange: callback => {
      const listener = (_event, list) => callback(list);
      ipcRenderer.on('studio:sessions', listener);
      return () => ipcRenderer.removeListener('studio:sessions', listener);
    }
  },
  // Codex CLI / Antigravity CLI / OpenCode CLI: profile, model, hạn mức, phiên chạy trực tiếp trong thư mục project.
  // Studio tạo asset: model 3D, ảnh 2D, hoạt hình
  asset: {
    catalog: () => invoke('asset:catalog'),
    list: () => invoke('asset:list'),
    gameScan: (id,dir) => invoke('asset:game-scan',id,dir),
    mapImage: (ticket,source) => invoke('asset:map-image',ticket,source),
    mapOpen: (ticket,id) => invoke('asset:map-open',ticket,id),
    mapSave: (ticket,options) => invoke('asset:map-save',ticket,options),
    mapPlan: (ticket,request) => invoke('asset:map-plan',ticket,request),
    mapStop: ticket => invoke('asset:map-stop',ticket),
    gameSave: (ticket,settings,id,link) => invoke('asset:game-save',ticket,settings,id,link),
    gameCreate: (ticket,options) => invoke('asset:game-create',ticket,options),
    gameKit: (ticket,options) => invoke('asset:game-kit',ticket,options),
    gamePlayable: (ticket,id,receipt) => invoke('asset:game-playable',ticket,id,receipt),
    gameTest: (ticket,id,rig) => invoke('asset:game-test',ticket,id,rig),
    gameAudit: ticket => invoke('asset:game-audit',ticket),
    gameGodot: (ticket,id,receipt) => invoke('asset:game-godot',ticket,id,receipt),
    gameClose: ticket => invoke('asset:game-close',ticket),
    gameOptimize: (ticket,id,receipt) => invoke('asset:game-optimize',ticket,id,receipt),
    gameExport: (ticket,id,receipt,replace) => invoke('asset:game-export',ticket,id,receipt,replace),
    create: opts => invoke('asset:create', opts),
    open: id => invoke('asset:open', id),
    close: id => invoke('asset:close', id),
    chat: (id, opts) => invoke('asset:chat', id, opts),
    conceptPreview: (key, request, revision) => invoke('asset:concept-preview', key, request, revision),
    conceptDrop: key => invoke('asset:concept-drop', key),
    conceptList: () => invoke('asset:concept-list'),
    conceptDetails: key => invoke('asset:concept-details', key),
    conceptRetry: key => invoke('asset:concept-retry', key),
    tabletList: () => invoke('asset:tablet-list'),
    tabletConnect:(id,serial,english)=>invoke('asset:tablet-connect',id,serial,english),
    tabletStatus:()=>invoke('asset:tablet-status'),
    tabletStop:session=>invoke('asset:tablet-stop',session),
    tabletFrame:(session,frame)=>invoke('asset:tablet-frame',session,frame),
    tabletAck:(session,seq,ok)=>invoke('asset:tablet-ack',session,seq,ok),
    cliControl: (id,cmd) => invoke('asset:cli-control',id,cmd),
    drawingAdvice: (id,frame,question,brain,english) => invoke('asset:drawing-advice',id,frame,question,brain,english),
    stop: id => invoke('asset:stop', id),
    previewOps: (id, ops) => invoke('asset:preview-ops', id, ops),
    apply: (id, ops, opts) => invoke('asset:apply', id, ops, opts),
    undo: (id, n) => invoke('asset:undo', id, n),
    redo: id => invoke('asset:redo', id),
    sync: (id, have, which) => invoke('asset:sync', id, have, which),
    check: (id, which) => invoke('asset:check', id, which),
    previewLod: id => invoke('asset:preview-lod', id),
    blenderCopy: (id, action) => invoke('asset:blender-copy', id, action),
    freeze: (id, part) => invoke('asset:freeze', id, part),
    preparePaint: (id, part, opts) => invoke('asset:prepare-paint', id, part, opts),
    describeStyle: (blobs, brain, kind) => invoke('asset:describe-style', blobs, brain, kind),
    duplicate: (id, name) => invoke('asset:duplicate', id, name),
    remove: id => invoke('asset:remove', id),
    restore: token => invoke('asset:restore', token),
    thumb: id => invoke('asset:thumb', id),
    blob: id => invoke('asset:blob', id),
    putImage: bytes => invoke('asset:put-image', bytes),
    importImage: (bytes, name, opts) => invoke('asset:import-image', bytes, name, opts),
    importFiles: () => invoke('asset:import'),
    exportFile: (id, format) => invoke('asset:export-file', id, format),
    saveWebm: bytes => invoke('asset:save-webm',bytes),
    exportProject: (id, format, folder) => invoke('asset:export-project', id, format, folder),
    undoExport: token => invoke('asset:undo-export', token),
    reveal: rel => invoke('asset:reveal', rel),
    chooseBlender: () => invoke('asset:choose-blender'),
    keep: (id, only) => invoke('asset:keep', id, only),
    discard: id => invoke('asset:discard', id),
    pick: (id, i) => invoke('asset:pick', id, i),
    clearChat: id => invoke('asset:clear-chat', id),
    batch: () => invoke('asset:batch'),
    batchPlan: o => invoke('asset:batch-plan', o),
    batchStart: o => invoke('asset:batch-start', o),
    batchRestyle: o => invoke('asset:batch-restyle', o),
    batchStop: () => invoke('asset:batch-stop'),
    batchResume: () => invoke('asset:batch-resume'),
    batchRetry: i => invoke('asset:batch-retry', i),
    batchClear: () => invoke('asset:batch-clear'),
    engineCheck: id => invoke('asset:engine-check', id),
    image3d: () => invoke('asset:image3d'),
    image3dPreview: o => invoke('asset:image3d-preview', o),
    image3dRun: o => invoke('asset:image3d-run', o),
    image3dStop: () => invoke('asset:image3d-stop'),
    image3dChoose: () => invoke('asset:image3d-choose'),
    saveStyle: style => invoke('asset:save-style', style),
    removeStyle: id => invoke('asset:remove-style', id),
    palette: (blobs, n) => invoke('asset:palette', blobs, n),
    onEvent: callback => {
      const listener = (_event, ev) => callback(ev);
      ipcRenderer.on('studio:asset', listener);
      return () => ipcRenderer.removeListener('studio:asset', listener);
    }
  },
  cli: {
    profiles: refresh => invoke('cli:profiles', refresh === true),
    installed: () => invoke('cli:installed'),
    addProfile: (kind, name) => invoke('cli:add-profile', kind, name),
    removeProfile: id => invoke('cli:remove-profile', id),
    login: id => invoke('cli:login', id),
    models: (id, refresh) => invoke('cli:models', id, refresh === true),
    quotas: refresh => invoke('cli:quotas', refresh === true),
    availableProfiles: () => invoke('cli:available-profiles'),
    history: () => invoke('cli:history'),
    openFolder: id => invoke('cli:open-folder', id),
    onQuota: fn => {
      const listener = (_event, ev) => fn(ev);
      ipcRenderer.on('studio:cli-quota', listener);
      return () => ipcRenderer.removeListener('studio:cli-quota', listener);
    },
    onProfiles: fn => {
      const listener = (_event, list) => fn(list);
      ipcRenderer.on('studio:cli-profiles', listener);
      return () => ipcRenderer.removeListener('studio:cli-profiles', listener);
    },
    quota: (id, refresh) => invoke('cli:quota', id, refresh === true),
    state: sid => invoke('cli:state', sid),
    send: (sid, prompt, opts) => invoke('cli:send', sid, prompt, opts),
    sendNow: (sid, prompt, opts) => invoke('cli:send-now', sid, prompt, opts),
    sendQueuedNow: (sid, qid) => invoke('cli:send-queued-now', sid, qid),
    queue: (sid, prompt, opts) => invoke('cli:queue', sid, prompt, opts),
    unqueue: (sid, qid) => invoke('cli:unqueue', sid, qid),
    clearQueue: sid => invoke('cli:clear-queue', sid),
    runNext: sid => invoke('cli:run-next', sid),
    freshNext: (sid, on) => invoke('cli:fresh-next', sid, on === true),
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
