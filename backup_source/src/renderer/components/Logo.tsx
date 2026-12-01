export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="lumen-mark" x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
          <stop stopColor="rgb(var(--brand))" />
          <stop offset="1" stopColor="rgb(var(--accent))" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="13" fill="url(#lumen-mark)" opacity="0.16" />
      <rect x="2" y="2" width="44" height="44" rx="13" stroke="url(#lumen-mark)" strokeOpacity="0.45" strokeWidth="1.5" />
      <path d="M16 12.5v23h16" stroke="url(#lumen-mark)" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M16 27.5 33 15" stroke="url(#lumen-mark)" strokeWidth="3.4" strokeLinecap="round" opacity="0.75" />
      <circle cx="33.5" cy="30.5" r="3.2" fill="rgb(var(--accent))" />
    </svg>
  );
}
