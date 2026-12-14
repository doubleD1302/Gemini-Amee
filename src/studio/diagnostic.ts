import { getUiLanguage } from '../i18n';
import { diagnostics } from './en';

// Xét mẫu cụ thể trước mẫu bắt đầu bằng tham số. Không đưa tên hay nội dung lỗi vào RegExp.
const patterns = Object.entries(diagnostics).filter(([s]) => s.includes('{0}')).map(([source, en]) => ({
  parts: source.split(/\{\d+\}/), en,
})).sort((a, b) => b.parts[0].length - a.parts[0].length);

function translate(source: string, depth: number): string {
  if (depth > 5 || !source) return source;
  if (Object.hasOwn(diagnostics, source)) return diagnostics[source];
  for (const { parts, en } of patterns) {
    const last = parts.length - 1;
    if (!source.startsWith(parts[0]) || !source.endsWith(parts[last])) continue;
    const args: string[] = [];
    let pos = parts[0].length;
    for (let i = 1; i <= last; i++) {
      const end = i === last ? source.length - parts[i].length : source.indexOf(parts[i], pos);
      if (end < pos) break;
      args.push(source.slice(pos, end));
      pos = end + parts[i].length;
    }
    if (args.length !== last) continue;
    return en.replace(/\{(\d+)\}/g, (_, key) => {
      const i = Number(key);
      // Giữ nguyên tên do người dùng đặt trong dấu nháy, dịch lý do lỗi lồng bên trong.
      return parts[i].endsWith('"') ? args[i] : translate(args[i], depth + 1);
    });
  }
  const sep = source.indexOf(': ');
  if (sep > 0) return translate(source.slice(0, sep), depth + 1) + ': ' + translate(source.slice(sep + 2), depth + 1);
  return source;
}

export function diagnostic(text: string): string {
  if (getUiLanguage() !== 'en') return text;
  // Một lần nhập Godot có thể trả về nhiều lỗi trong cùng thông báo.
  const sentences = text.split(/(?<=\.) (?=\p{Lu})/u);
  if (sentences.length > 1) {
    const translated = sentences.map(s => translate(s, 0));
    if (translated.every((s, i) => s !== sentences[i])) return translated.join(' ');
  }
  return translate(text, 0);
}
