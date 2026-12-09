import {
  Home01Icon,
  Search01Icon,
  Settings01Icon,
} from "@hugeicons/core-free-icons";
import { Link } from "@tanstack/react-router";
import { useVaultInfo } from "@/core/vault/queries";
import { Icon, Kbd } from "@/design";
import { Explorer } from "./explorer/explorer";
import { Logo } from "./logo";

export function Sidebar({ onOpenPalette }: { onOpenPalette: () => void }) {
  const info = useVaultInfo();

  return (
    <nav
      aria-label="Main"
      className="flex w-[248px] shrink-0 flex-col px-2.5 py-3.5"
    >
      <div className="flex items-center gap-2.5 px-2 pt-1 pb-3.5">
        <Logo size={28} />
        <span className="font-display text-lg font-semibold tracking-[-0.02em]">
          Atlas
        </span>
      </div>

      <button
        className="border-line bg-panel text-faint hover:border-line-strong mb-2.5 flex h-9 items-center gap-2 rounded-xl border pr-2 pl-3 text-[13px]"
        onClick={onOpenPalette}
        type="button"
      >
        <Icon icon={Search01Icon} size={15} />
        <span className="flex-1 text-left">Search or jump to…</span>
        <Kbd>Ctrl K</Kbd>
      </button>

      <Link
        activeOptions={{ exact: true }}
        activeProps={{ className: "bg-raised font-semibold text-text" }}
        className="text-muted hover:bg-raised hover:text-text flex h-[34px] items-center gap-2.5 rounded-[10px] px-2.5 text-[13.5px] font-medium"
        to="/"
      >
        <Icon icon={Home01Icon} />
        Home
      </Link>

      <Explorer />

      <div className="flex items-center gap-1 pt-2">
        <div
          className="text-faint min-w-0 flex-1 truncate px-2.5 text-xs"
          title={info.data?.root}
        >
          {info.data
            ? `${info.data.noteCount} notes · ${info.data.root}`
            : null}
        </div>
        <Link
          activeProps={{ className: "bg-raised text-text" }}
          aria-label="Settings"
          className="text-muted hover:bg-raised hover:text-text grid size-8 shrink-0 place-items-center rounded-lg"
          title="Settings (Ctrl ,)"
          to="/settings"
        >
          <Icon icon={Settings01Icon} size={16} />
        </Link>
      </div>
    </nav>
  );
}
