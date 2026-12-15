import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { Outlet, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { setZen, toggleSidebar, toggleZen, useUiPref } from "@/core/ui/prefs";
import { onPaletteRequest, onScratchpadRequest } from "@/core/ui/requests";
import { useVaultChanges } from "@/core/vault/queries";
import { cx, Icon, Kbd, Panel } from "@/design";
import { CommandPalette } from "./command-palette";
import { Scratchpad } from "./scratchpad";
import { Sidebar, SidebarRail } from "./sidebar";

/** The full sidebar, or its slim rail when folded away. */
function SideNav({
  open,
  openPalette,
}: {
  open: boolean;
  openPalette: () => void;
}) {
  return open ? (
    <Sidebar onOpenPalette={openPalette} />
  ) : (
    <SidebarRail onOpenPalette={openPalette} />
  );
}

/**
 * Window layout: sidebar on the window background, content in one floating
 * panel. Ctrl+B folds the sidebar into a slim rail; zen mode hides it and
 * lets the page fill the window.
 */
export function AppShell() {
  const navigate = useNavigate();
  const zen = useUiPref("zen");
  const sidebarOpen = useUiPref("sidebar");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [scratchOpen, setScratchOpen] = useState(false);
  const closeScratchpad = useCallback(() => setScratchOpen(false), []);
  useVaultChanges();
  useEffect(() => onPaletteRequest(() => setPaletteOpen(true)), []);
  useEffect(() => onScratchpadRequest(() => setScratchOpen(true)), []);

  // App-wide shortcuts: Ctrl+K palette, Ctrl+. zen mode, Ctrl+, settings, Ctrl+; scratchpad.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) {
        return;
      }
      const action = {
        k: () => setPaletteOpen((open) => !open),
        ".": toggleZen,
        ",": () => navigate({ to: "/settings" }),
        ";": () => setScratchOpen((open) => !open),
      }[event.key.toLowerCase()];
      if (action) {
        event.preventDefault();
        action();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  // Ctrl+B toggles the sidebar, like VS Code. In a note with text selected it
  // stays Bold; anywhere else the sidebar wins. Listening in the capture
  // phase lets this run before the editor sees the key.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const isCtrlB =
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "b";
      if (!isCtrlB) {
        return;
      }
      const inEditor =
        document.activeElement?.closest(".atlas-prose") !== null &&
        document.activeElement !== null;
      const selected = !(window.getSelection()?.isCollapsed ?? true);
      if (inEditor && selected) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      toggleSidebar();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <div className="bg-window flex h-full">
      {zen ? null : (
        <SideNav open={sidebarOpen} openPalette={() => setPaletteOpen(true)} />
      )}
      <Panel
        className={cx(
          "relative flex min-w-0 flex-1 flex-col overflow-hidden",
          zen ? "m-0 rounded-none border-0" : "m-2 ml-0"
        )}
        data-main-panel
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
      <Scratchpad onClose={closeScratchpad} open={scratchOpen} />
    </div>
  );
}
