/** Logo Amee: chữ "a" (vòng + thân) kèm tia sáng trên ô bo góc màu nhấn. Khớp scripts/generate-icons.mjs. */
export function AmeeLogo({ size = 22, className = 'brand-logo', title }: { size?: number; className?: string; title?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 128 128" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <rect x="8" y="8" width="112" height="112" rx="30" fill="#A5A3F2" />
      <circle cx="56" cy="72" r="19" fill="none" stroke="#1A1838" strokeWidth="12" />
      <line x1="81" y1="47" x2="81" y2="97" stroke="#1A1838" strokeWidth="12" strokeLinecap="round" />
      <path d="M100 22 Q100 32 110 32 Q100 32 100 42 Q100 32 90 32 Q100 32 100 22 Z" fill="#1A1838" />
    </svg>
  );
}
