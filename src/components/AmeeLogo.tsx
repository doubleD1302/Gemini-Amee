/**
 * Logo Amee (2026-12-10, bản 2): chữ "A" đầu tròn hình vòm cầu — Amee là cầu nối giữa máy bạn và Gemini Web.
 * Xanh chanh #C8F169 trên ô gần đen #111113, không tia sáng/gradient. Khớp scripts/generate-icons.mjs.
 */
export function AmeeLogo({ size = 22, className = 'brand-logo', title }: { size?: number; className?: string; title?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 128 128" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <rect x="6" y="6" width="116" height="116" rx="28" fill="#111113" />
      <path d="M30 96 V58 A34 34 0 0 1 98 58 V96 H82 V58 A18 18 0 0 0 46 58 V96 Z" fill="#C8F169" />
      <rect x="46" y="66" width="36" height="12" fill="#C8F169" />
    </svg>
  );
}
