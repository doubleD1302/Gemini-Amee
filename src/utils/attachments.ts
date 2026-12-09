/**
 * Tệp đính kèm ở khung nhập (Chat / Agent / CLI). Chỉ nằm trong bộ nhớ của giao diện đến khi gửi;
 * backend (desktop/attachments.cjs) kiểm tra lại bằng magic bytes, giới hạn dung lượng và tên nhạy cảm.
 */
export const ATTACH_MAX_FILES = 3;
export const ATTACH_MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const ATTACH_MAX_TEXT_BYTES = 100 * 1024;
export const ATTACH_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,.txt,.log,.md,.json,.csv,.xml,.yml,.yaml,.ts,.tsx,.js,.jsx,.cjs,.mjs,.py,.java,.go,.rs,.c,.cpp,.h,.cs,.php,.rb,.sh,.ps1,.sql,.html,.css,.toml,.ini';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const IMAGE_EXT = /\.(png|jpe?g|gif|webp)$/i;

export interface ComposerFile {
  id: string;
  name: string;
  kind: 'image' | 'text';
  size: number;
  base64: string;
  /** URL tạm (blob:) để xem trước ảnh; thu hồi khi bỏ tệp/gửi xong. */
  previewUrl?: string;
}

/** Dạng gửi qua IPC. */
export function toPayload(files: ComposerFile[]): { name: string; base64: string }[] {
  return files.map(f => ({ name: f.name, base64: f.base64 }));
}

export function isImageFile(file: { type?: string; name?: string }): boolean {
  return IMAGE_TYPES.includes(String(file.type || '').toLowerCase()) || IMAGE_EXT.test(String(file.name || ''));
}

export function formatSize(n: number): string {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** Kiểm tra nhanh phía giao diện (backend vẫn kiểm tra lại). Trả về thông báo lỗi tiếng Việt hoặc ''. */
export function checkFile(file: { name: string; size: number; type?: string }, current: number): string {
  if (current >= ATTACH_MAX_FILES) return `Tối đa ${ATTACH_MAX_FILES} tệp đính kèm cho mỗi tin nhắn.`;
  if (!file.size) return `${file.name || 'Tệp'}: tệp trống.`;
  if (isImageFile(file)) {
    if (file.size > ATTACH_MAX_IMAGE_BYTES) return `${file.name}: ảnh quá lớn (tối đa ${ATTACH_MAX_IMAGE_BYTES / 1024 / 1024} MB).`;
  } else if (file.size > ATTACH_MAX_TEXT_BYTES) {
    return `${file.name}: tệp văn bản quá lớn (tối đa ${ATTACH_MAX_TEXT_BYTES / 1024} KB). Ảnh phải là PNG, JPEG, GIF hoặc WEBP.`;
  }
  return '';
}

export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được tệp.'));
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
    reader.readAsDataURL(file);
  });
}

let seq = 0;
/** Đọc các tệp người dùng chọn/dán/thả. Tệp lỗi được báo qua `errors`, tệp hợp lệ vẫn được thêm. */
export async function readFiles(files: File[], current: ComposerFile[]): Promise<{ added: ComposerFile[]; errors: string[] }> {
  const added: ComposerFile[] = [];
  const errors: string[] = [];
  for (const file of files) {
    const name = file.name || (isImageFile(file) ? `anh-dan-${Date.now()}.png` : 'tep-dinh-kem.txt');
    const err = checkFile({ name, size: file.size, type: file.type }, current.length + added.length);
    if (err) { errors.push(err); continue; }
    try {
      const kind = isImageFile(file) ? 'image' : 'text';
      const base64 = await fileToBase64(file);
      added.push({ id: `cf_${Date.now().toString(36)}_${(++seq).toString(36)}`, name, kind, size: file.size, base64, previewUrl: kind === 'image' ? URL.createObjectURL(file) : undefined });
    } catch (e) {
      errors.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { added, errors };
}

export function revokeAll(files: ComposerFile[]): void {
  for (const f of files) if (f.previewUrl) { try { URL.revokeObjectURL(f.previewUrl); } catch { /* bỏ qua */ } }
}

/** Lấy tệp từ sự kiện dán (ảnh chụp màn hình, tệp copy từ Explorer). */
export function filesFromClipboard(e: { clipboardData: DataTransfer | null }): File[] {
  const dt = e.clipboardData;
  if (!dt) return [];
  const out = Array.from(dt.files || []);
  if (!out.length) for (const item of Array.from(dt.items || [])) if (item.kind === 'file') { const f = item.getAsFile(); if (f) out.push(f); }
  return out;
}

/** Sự kiện kéo có mang tệp không (để hiện vùng thả). */
export function dragHasFiles(e: { dataTransfer: DataTransfer | null }): boolean {
  return !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
}
