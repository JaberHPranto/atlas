import { Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useVaultChanges } from "@/core/vault/queries";
import { Panel } from "@/design";
import { Sidebar } from "./sidebar";

/** Window layout: sidebar on the window background, content in one floating panel. */
export function AppShell() {
  const navigate = useNavigate();
  useVaultChanges();

  // Ctrl/Cmd+K opens search from anywhere.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        navigate({ to: "/search", search: { q: "" } });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  return (
    <div className="bg-window flex h-full">
      <Sidebar />
      <Panel className="relative m-2 ml-0 flex min-w-0 flex-1 flex-col overflow-hidden">
        <Outlet />
      </Panel>
    </div>
  );
}
