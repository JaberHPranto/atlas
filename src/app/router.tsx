import {
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { HomeView } from "@/features/home/home-view";
import { NoteView } from "@/features/note/note-view";
import { SettingsView } from "@/features/settings/settings-view";
import { AppShell } from "@/features/shell/app-shell";

const rootRoute = createRootRoute({ component: AppShell });

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: HomeView,
});

/** `/note/System Design/URL shortener.md`: the splat is the vault-relative path. */
const noteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/note/$",
  component: function NoteRoute() {
    const { _splat } = noteRoute.useParams();
    return <NoteView key={_splat} path={_splat ?? ""} />;
  },
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings",
  component: SettingsView,
});

const routeTree = rootRoute.addChildren([homeRoute, noteRoute, settingsRoute]);

export const router = createRouter({ routeTree, defaultPreload: false });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
