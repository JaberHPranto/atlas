import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { setZen, toggleZen, useUiPref } from "@/core/ui/prefs";
import { onPaletteRequest } from "@/core/ui/requests";
import { useVaultChanges } from "@/core/vault/queries";
import { cx, Icon, Kbd, Panel } from "@/design";
import { CommandPalette } from "./command-palette";
import { Sidebar } from "./sidebar";

/**
 * Window layout: sidebar on the window background, content in one floating
 * panel. Zen mode hides the sidebar and lets the page fill the window.
 */
export function AppShell() {
  const navigate = useNavigate();
  const zen = useUiPref("zen");
  const [paletteOpen, setPaletteOpen] = useState(false);
  useVaultChanges();
  useEffect(() => onPaletteRequest(() => setPaletteOpen(true)), []);

  // App-wide shortcuts: Ctrl+K palette, Ctrl+. zen mode, Ctrl+, settings.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) {
        return;
      }
      const action = {
        k: () => setPaletteOpen((open) => !open),
        ".": toggleZen,
        ",": () => navigate({ to: "/settings" }),
      }[event.key.toLowerCase()];
      if (action) {
        event.preventDefault();
        action();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  return (
    <div className="bg-window flex h-full">
      {zen ? null : <Sidebar onOpenPalette={() => setPaletteOpen(true)} />}
      <Panel
        className={cx(
          "relative flex min-w-0 flex-1 flex-col overflow-hidden",
          zen ? "m-0 rounded-none border-0" : "m-2 ml-0"
        )}
        data-zen={zen || undefined}
      >
        {zen ? (
          <button
            className="group text-faint hover:bg-raised hover:text-text absolute top-3 right-4 z-20 flex h-8 items-center gap-2 rounded-full px-3 text-xs opacity-40 hover:opacity-100 focus-visible:opacity-100"
            onClick={() => setZen(false)}
            type="button"
          >
            <Icon icon={Cancel01Icon} size={14} />
            Leave zen
            <Kbd>Ctrl .</Kbd>
          </button>
        ) : null}
        <Outlet />
      </Panel>
      <CommandPalette
        onClose={() => setPaletteOpen(false)}
        open={paletteOpen}
      />
    </div>
  );
}
