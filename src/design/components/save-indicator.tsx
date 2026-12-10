import { CheckmarkCircle01Icon, Clock01Icon } from "@hugeicons/core-free-icons";
import { Icon } from "./icon";

type SaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

/** "Editing… / Saving… / Saved" for a page that saves itself. */
export function SaveIndicator({ status }: { status: SaveStatus }) {
  if (status === "idle") {
    return null;
  }
  const label = {
    pending: "Editing…",
    saving: "Saving…",
    saved: "Saved",
    error: "Couldn't save. Retrying when you type again.",
  }[status];
  return (
    <span
      aria-live="polite"
      className={
        status === "error"
          ? "text-coral flex items-center gap-1.5 text-xs"
          : "text-faint flex items-center gap-1.5 text-xs"
      }
    >
      <Icon
        icon={status === "saved" ? CheckmarkCircle01Icon : Clock01Icon}
        size={14}
      />
      {label}
    </span>
  );
}
