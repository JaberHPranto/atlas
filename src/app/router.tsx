import {
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { BoardEditorDialog } from "@/features/board/board-editor-dialog";
import { BoardSurface, BoardView } from "@/features/board/board-view";
import { HomeView } from "@/features/home/home-view";
import { NoteView } from "@/features/note/note-view";
import { StudyVideoDialog } from "@/features/note/study-video-dialog";
import { SettingsView } from "@/features/settings/settings-view";
import { AppShell } from "@/features/shell/app-shell";

/** The app layer composes features: the shell, plus dialogs any feature can open. */
const rootRoute = createRootRoute({
  component: function Root() {
    return (
      <>
        <AppShell />
        <StudyVideoDialog />
        <BoardEditorDialog />
      </>
    );
  },
});

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: HomeView,
});

/** `/note/System Design/URL shortener.md`: the splat is the vault-relative path. */
/** A note; a video note can show its sketch board beside it (Alt B). */
const noteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/note/$",
  component: function NoteRoute() {
    const { _splat } = noteRoute.useParams();
    return (
      <NoteView
        key={_splat}
        path={_splat ?? ""}
        renderBoard={(board) => <BoardSurface {...board} />}
      />
    );
  },
});

/** `/board/Sketches/Message flow.excalidraw`: a board on its own page. */
const boardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/board/$",
  component: function BoardRoute() {
    const { _splat } = boardRoute.useParams();
    return <BoardView key={_splat} path={_splat ?? ""} />;
  },
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings",
  component: SettingsView,
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  noteRoute,
  boardRoute,
  settingsRoute,
]);

export const router = createRouter({ routeTree, defaultPreload: false });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
