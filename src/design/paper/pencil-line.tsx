import type { Tone } from "../components/pill";

/** One slightly curved pencil stroke under a page title. */
export function PencilLine({
  width = 200,
  tone = "aqua",
}: {
  width?: number;
  tone?: Tone;
}) {
  return (
    <svg
      aria-hidden="true"
      className="block"
      fill="none"
      height="10"
      viewBox={`0 0 ${width} 10`}
      width={width}
    >
      <path
        d={`M2 6 C${width * 0.3} 3.5 ${width * 0.6} 7.5 ${width - 3} 4.5`}
        opacity="0.9"
        stroke={`var(--${tone})`}
        strokeLinecap="round"
        strokeWidth="3"
      />
    </svg>
  );
}
