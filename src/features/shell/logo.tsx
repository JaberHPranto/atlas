/** The Atlas mark: an ink "A" with a waypoint dot on an aqua tile. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg
      aria-label="Atlas"
      className="shrink-0"
      height={size}
      role="img"
      viewBox="0 0 100 100"
      width={size}
    >
      <rect fill="var(--aqua)" height="100" rx="28" width="100" />
      <path
        d="M27 80 L50 20 L73 80"
        fill="none"
        stroke="var(--ink)"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="10"
      />
      <circle cx="50" cy="58" fill="var(--ink)" r="8" />
    </svg>
  );
}
