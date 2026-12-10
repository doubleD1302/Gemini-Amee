/**
 * Logo Amee (bộ nhận diện 2026-12-10): chữ "a" hình học — bát tròn liền thân, lỗ tròn ở giữa —
 * kèm tia sáng 4 cánh, màu trắng trên ô bo góc màu Iris #7366F0. Khớp scripts/generate-icons.mjs.
 */
export function AmeeLogo({ size = 22, className = 'brand-logo', title }: { size?: number; className?: string; title?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 128 128" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <rect x="6" y="6" width="116" height="116" rx="32" fill="#7366F0" />
      <circle cx="56" cy="72" r="20" fill="none" stroke="#FFFFFF" strokeWidth="15" />
      <line x1="76" y1="52" x2="76" y2="92" stroke="#FFFFFF" strokeWidth="15" strokeLinecap="round" />
      <path d="M98 20 Q98 32 110 32 Q98 32 98 44 Q98 32 86 32 Q98 32 98 20 Z" fill="#FFFFFF" />
    </svg>
  );
}
