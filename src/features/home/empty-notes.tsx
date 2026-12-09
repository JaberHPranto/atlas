import { PencilEdit01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/design";

/** Empty state: a blank index card with a paperclip and a pencil. */
export function EmptyNotes({ onCreate }: { onCreate: () => void }) {
  const stroke = {
    stroke: "var(--text)",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const;
  return (
    <div className="border-line flex flex-col items-center rounded-2xl border px-6 py-8 text-center">
      <svg
        aria-hidden="true"
        fill="none"
        height="128"
        viewBox="0 0 180 160"
        width="144"
      >
        <g transform="rotate(-6 90 90)">
          <rect
            fill="var(--panel)"
            height="80"
            rx="5"
            width="104"
            x="40"
            y="44"
            {...stroke}
          />
          <path d="M40 58 H144" stroke="var(--aqua)" strokeWidth="3" />
          {[0, 1, 2, 3].map((i) => (
            <path
              d={`M52 ${72 + i * 14} H132`}
              key={i}
              stroke="var(--text)"
              strokeOpacity="0.3"
              strokeWidth="1.2"
            />
          ))}
        </g>
        <path
          d="M5 30V7a3 3 0 0 1 6 0v26a5.5 5.5 0 0 1-11 0V9"
          transform="translate(118 28) rotate(14)"
          {...stroke}
        />
        <g transform="rotate(-28 110 132)">
          <rect
            fill="var(--butter)"
            height="11"
            rx="2"
            width="96"
            x="54"
            y="126"
            {...stroke}
          />
          <path
            d="M150 126 L164 131.5 L150 137 Z"
            fill="var(--panel)"
            {...stroke}
          />
        </g>
      </svg>
      <div className="font-display mt-3 text-[17px] font-semibold">
        No notes yet
      </div>
      <p className="text-muted mt-1 max-w-[260px] text-[13.5px]">
        Start a blank note now. Studying from a YouTube link arrives in the next
        milestone.
      </p>
      <Button
        className="mt-4"
        icon={PencilEdit01Icon}
        onClick={onCreate}
        tone="aqua"
      >
        New note
      </Button>
    </div>
  );
}
