import { en } from './i18n.en';

export type UiLanguage = 'vi' | 'en';
const STORAGE_KEY = 'gps.uiLang';

function readLanguage(): UiLanguage {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'vi') return saved;
    // Lần mở đầu tiên: theo ngôn ngữ người dùng chọn trong bộ cài (nếu có), rồi nhớ lại như lựa chọn bình thường.
    const studio = typeof window !== 'undefined' ? (window as unknown as { studio?: { installLanguage?: () => string } }).studio : undefined;
    const fromInstaller = studio?.installLanguage?.();
    if (fromInstaller === 'en' || fromInstaller === 'vi') { localStorage.setItem(STORAGE_KEY, fromInstaller); return fromInstaller; }
  } catch { /* mặc định tiếng Việt */ }
  return 'vi';
}

let language = readLanguage();
if (typeof document !== 'undefined') document.documentElement.lang = language;

export function getUiLanguage(): UiLanguage { return language; }

export function setUiLanguage(value: UiLanguage) {
  language = value;
  document.documentElement.lang = value;
  try { localStorage.setItem(STORAGE_KEY, value); } catch { /* vẫn áp dụng cho cửa sổ này */ }
}

export function t(source: string, values: Record<string, string | number> = {}): string {
  const template = language === 'en' && Object.hasOwn(en, source) ? en[source] : source;
  return template.replace(/\{(\w+)\}/g, (token, key) => Object.hasOwn(values, key) ? String(values[key]) : token);
}

/** Phần giao diện nạp sau (Studio) tự thêm bản dịch của mình, để không làm nặng lần mở app. */
export function addEnglish(more: Record<string, string>) { for (const [k, v] of Object.entries(more)) if (!Object.hasOwn(en, k)) en[k] = v; }
