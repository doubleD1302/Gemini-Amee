import { en } from './i18n.en';

export type UiLanguage = 'vi' | 'en';
const STORAGE_KEY = 'gps.uiLang';

function readLanguage(): UiLanguage {
  try { return localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'vi'; } catch { return 'vi'; }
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
