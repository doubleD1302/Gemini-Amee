'use strict';
/**
 * Ngôn ngữ trả lời của AI (cài đặt `replyLanguage`). 'auto' = theo ngôn ngữ người dùng viết (không thêm chỉ dẫn).
 * Chỉ dẫn là một câu cố định do ỨNG DỤNG viết từ bảng dưới (không nhận chuỗi tự do từ giao diện).
 */
const REPLY_LANGUAGES = Object.freeze({
  auto: { label: 'Tự động (theo câu hỏi)', name: '' },
  vi: { label: 'Tiếng Việt', name: 'Vietnamese (tiếng Việt)' },
  en: { label: 'English', name: 'English' },
  zh: { label: '中文（简体）', name: 'Simplified Chinese' },
  ja: { label: '日本語', name: 'Japanese' },
  ko: { label: '한국어', name: 'Korean' },
  fr: { label: 'Français', name: 'French' },
  de: { label: 'Deutsch', name: 'German' },
  es: { label: 'Español', name: 'Spanish' },
  pt: { label: 'Português', name: 'Portuguese' },
  th: { label: 'ไทย', name: 'Thai' },
  id: { label: 'Bahasa Indonesia', name: 'Indonesian' }
});

function normalizeReplyLanguage(v) {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(REPLY_LANGUAGES, v) ? v : 'auto';
}

/** Câu chỉ dẫn chèn vào prompt; '' khi 'auto' hoặc mã lạ. Code, tên file, lệnh giữ nguyên. */
function replyLanguageLine(code) {
  const c = normalizeReplyLanguage(code);
  if (c === 'auto') return '';
  return `REPLY LANGUAGE: Always write your explanations and messages to the user in ${REPLY_LANGUAGES[c].name}, whatever language the question or the files are in. Keep code, identifiers, file paths and commands unchanged.`;
}

module.exports = { REPLY_LANGUAGES, normalizeReplyLanguage, replyLanguageLine };
