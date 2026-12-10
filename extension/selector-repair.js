/* Local CSS overrides. Tests and reports never type, click, or read chat text. */
(() => {
  const S = globalThis.__gpsSelectors;
  const keys = ['composer', 'sendButton', 'response', 'responseContent'];
  const defaults = Object.fromEntries(keys.map(key => [key, S.SELECTORS[key]]));
  const storageKey = 'ameeSelectorRules';
  let active = {};

  function validate(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Cần một đối tượng JSON.');
    const clean = {};
    for (const [key, selector] of Object.entries(value)) {
      if (!keys.includes(key) || typeof selector !== 'string' || !selector.trim() || selector.length > 300)
        throw Error('Quy tắc không hợp lệ: ' + key.slice(0, 40));
      try { document.querySelector(selector); } catch { throw Error('CSS không hợp lệ: ' + key); }
      clean[key] = selector.trim();
    }
    return clean;
  }
  function use(rules) {
    for (const key of keys) S.SELECTORS[key] = rules[key] ? [rules[key], ...defaults[key]] : defaults[key];
    active = rules;
  }
  function load(state) {
    try { use(validate(state?.current || {})); } catch { use({}); }
  }
  const read = async () => (await chrome.storage.local.get(storageKey))[storageKey] || {};
  let pendingState;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[storageKey]) pendingState = changes[storageKey].newValue || {};
  });
  // Other tabs finish their current turn using the same selectors from send to capture.
  function syncWhenIdle() {
    if (pendingState === undefined) return;
    load(pendingState);
    pendingState = undefined;
  }
  const ready = read().then(load).catch(() => use({}));

  function inspect(rules) {
    const old = active;
    try {
      use(rules);
      const { results } = S.diagnose(document);
      const matched = {};
      for (const key of keys) matched[key] = !!results[key].ok;
      for (const [key, selector] of Object.entries(rules)) {
        const row = results[key];
        const candidate = row.tried[0];
        let valid = !candidate.error && candidate.matches > 0 && row.winner?.selector === selector;
        if (key === 'composer' || key === 'sendButton') {
          const nodes = [...document.querySelectorAll(selector)].filter(el => !el.closest(S.SELECTORS.ownUi) && el.getBoundingClientRect().width && el.getBoundingClientRect().height);
          valid &&= nodes.length === 1 && (key === 'composer'
            ? nodes[0].matches('textarea') || nodes[0].isContentEditable
            : nodes[0].matches('button,[role="button"],input[type="submit"]'));
        }
        matched[key] = !!valid;
      }
      return matched;
    } finally { use(old); }
  }
  async function run({ mode, rules }, actionId) {
    await ready;
    const state = await read();
    const original = validate(state.current || {});
    let current = original, previous = state.previous;
    if (state.lastAction === actionId && actionId) {
      return { current, matched: inspect(current), canUndo: !!previous };
    }
    let matched;
    if (mode === 'inspect') matched = inspect(current);
    else if (mode === 'undo') {
      if (!previous) throw Error('Chưa có bộ quy tắc để hoàn tác.');
      current = validate(previous);
      previous = null;
      await chrome.storage.local.set({ [storageKey]: { current, previous, lastAction: actionId } });
      use(current);
      matched = inspect(current);
    } else if (mode === 'test' || mode === 'apply') {
      const candidate = validate(rules);
      matched = inspect(candidate);
      const valid = Object.keys(candidate).every(key => matched[key]);
      if (mode === 'apply') {
        if (!valid) throw Error('Bộ chọn chưa khớp trên tab hiện tại.');
        const changed = keys.some(key => original[key] !== candidate[key]);
        if (changed) previous = original;
        current = candidate;
        await chrome.storage.local.set({ [storageKey]: { current, previous, lastAction: actionId } });
        use(current);
      }
      return { current, matched, valid, canUndo: !!previous };
    } else throw Error('Thao tác không hợp lệ.');
    return { current, matched, canUndo: !!previous };
  }
  globalThis.__ameeSelectorRepair = { ready, syncWhenIdle, run };
})();
