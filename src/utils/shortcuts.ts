export const SHORTCUTS = [
  { id: 'history', label: 'Lịch sử trò chuyện', defaults: ['Ctrl+H'] },
  { id: 'newChat', label: 'Cuộc trò chuyện mới', defaults: ['Ctrl+N'] },
  { id: 'search', label: 'Tìm file trong dự án', defaults: ['Ctrl+K', 'Ctrl+P'] },
  { id: 'sidebar', label: 'Ẩn/hiện thanh bên trái', defaults: ['Ctrl+B'] },
  { id: 'inspector', label: 'Ẩn/hiện bảng bên phải', defaults: ['Ctrl+J'] },
  { id: 'agentMode', label: 'Chuyển Chat / Agent', defaults: ['Ctrl+Shift+A'] },
  { id: 'preview', label: 'Mở bảng Xem trước', defaults: ['Ctrl+1'] },
  { id: 'agent', label: 'Mở bảng Agent', defaults: ['Ctrl+2'] },
  { id: 'bridge', label: 'Mở bảng Kết nối', defaults: ['Ctrl+3'] },
  { id: 'settings', label: 'Mở Cài đặt', defaults: ['Ctrl+4'] },
  { id: 'save', label: 'Lưu file đang sửa', defaults: ['Ctrl+S'] },
  { id: 'shortcuts', label: 'Mở bảng phím tắt', defaults: ['Ctrl+/'] },
] as const;

export type ShortcutId = typeof SHORTCUTS[number]['id'];
export type ShortcutOverrides = Partial<Record<ShortcutId, string>>;
const STORAGE_KEY = 'gps.shortcuts';

export function combosFor(id: ShortcutId, overrides: ShortcutOverrides): readonly string[] {
  const custom = overrides[id];
  return custom ? [custom] : SHORTCUTS.find(entry => entry.id === id)!.defaults;
}

export function findShortcut(combo: string, overrides: ShortcutOverrides, except?: ShortcutId) {
  return SHORTCUTS.find(entry => entry.id !== except && combosFor(entry.id, overrides).includes(combo));
}

function validCombo(combo: unknown): combo is string {
  return typeof combo === 'string' && /^Ctrl\+(?:Shift\+)?[A-Z0-9/]$/.test(combo) &&
    !/^Ctrl\+(?:[ACVXYZ]|Shift\+Z)$/.test(combo);
}

type ShortcutEvent = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'isComposing'>;

export function comboFromEvent(event: ShortcutEvent): string {
  if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.isComposing) return '';
  let key = event.key.toUpperCase();
  if (event.shiftKey && !/^[A-Z0-9/]$/.test(key)) {
    const digit = /^Digit([0-9])$/.exec(event.code);
    if (digit) key = digit[1];
    else if (event.code === 'Slash') key = '/';
  }
  const combo = `Ctrl+${event.shiftKey ? 'Shift+' : ''}${key}`;
  return validCombo(combo) ? combo : '';
}

export function matchCombo(event: ShortcutEvent, combo: string): boolean {
  return comboFromEvent(event) === combo;
}

export function formatCombo(combo: string): string {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
    ? combo.replace(/^Ctrl\+/, '⌘+')
    : combo;
}

export function parseShortcuts(raw: string | null): ShortcutOverrides {
  if (!raw) return {};
  try {
    const saved: unknown = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return {};
    const values = saved as Record<string, unknown>;
    const overrides: ShortcutOverrides = {};
    for (const { id } of SHORTCUTS) {
      const combo = values[id];
      if (validCombo(combo)) overrides[id] = combo;
    }
    // Khôi phục các mục bị trùng ngay cả khi file lưu tay khiến phím mặc định tiếp tục bị trùng.
    let conflicts;
    do {
      conflicts = SHORTCUTS.filter(({ id }) => overrides[id] && findShortcut(overrides[id], overrides, id));
      for (const { id } of conflicts) delete overrides[id];
    } while (conflicts.length);
    return overrides;
  } catch {
    return {};
  }
}

export function loadShortcuts(): ShortcutOverrides {
  try { return parseShortcuts(localStorage.getItem(STORAGE_KEY)); } catch { return {}; }
}

export function saveShortcuts(overrides: ShortcutOverrides) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides)); } catch { /* bộ nhớ trình duyệt không khả dụng */ }
}
