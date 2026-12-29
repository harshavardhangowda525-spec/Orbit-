/** Orbit's logo, "Open door": a ring that never quite closes, and a customer walking in. Colours and shape come from design/logos (open). */
export function Logo({ size = 26, ring = '#2456f5', ball = '#ff5a36', className }: { size?: number; ring?: string; ball?: string; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="-34 -34 68 68" className={className} aria-hidden="true">
      <path d="M2.72-25.86A26 26 0 1 0 25.86-2.72" fill="none" stroke={ring} strokeWidth="13" strokeLinecap="round" />
      <circle cx="18.38" cy="-18.38" r="7.4" fill={ball} />
    </svg>
  );
}
