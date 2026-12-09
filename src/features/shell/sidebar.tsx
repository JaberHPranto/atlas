import { Home01Icon, Search01Icon } from "@hugeicons/core-free-icons";
import { Link } from "@tanstack/react-router";
import { useVaultInfo } from "@/core/vault/queries";
import { Icon, Kbd } from "@/design";
import { Explorer } from "./explorer/explorer";
import { Logo } from "./logo";

export function Sidebar() {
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

      <Link
        className="border-line bg-panel text-faint hover:border-line-strong mb-2.5 flex h-9 items-center gap-2 rounded-xl border pr-2 pl-3 text-[13px]"
        search={{ q: "" }}
        to="/search"
      >
        <Icon icon={Search01Icon} size={15} />
        <span className="flex-1">Search</span>
        <Kbd>Ctrl K</Kbd>
      </Link>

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

      {info.data ? (
        <div
          className="text-faint truncate px-2.5 pt-2 text-xs"
          title={info.data.root}
        >
          {info.data.noteCount} notes · {info.data.root}
        </div>
      ) : null}
    </nav>
  );
}
