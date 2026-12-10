/**
 * The drawing surface: Excalidraw, themed to Atlas, saving itself. Loaded on
 * demand (Excalidraw is large), so notes never pay for it.
 *
 * Each save writes the scene and an SVG picture of it; notes show boards
 * through that picture. The picture is drawn light on a clear background,
 * and notes darken it with the same filter Excalidraw uses in dark mode.
 */
import "@excalidraw/excalidraw/index.css";
import "./board.css";
import {
  Excalidraw,
  exportToBlob,
  exportToSvg,
  getNonDeletedElements,
  hashElementsVersion,
  restore,
  serializeAsJSON,
} from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";
import { useEffect, useMemo, useRef } from "react";
import { vault } from "@/core/platform";
import { announceBoardSaved } from "@/core/ui/requests";
import type { SaveStatus } from "@/core/vault/use-autosave";
import { useAutosave } from "@/core/vault/use-autosave";
import { wireframeLibrary } from "./wireframes";

interface Snapshot {
  appState: AppState;
  elements: readonly ExcalidrawElement[];
  files: BinaryFiles;
}

/** What the page around the board can do with it. */
export interface BoardActions {
  /** The board as a PNG, in the theme on screen. */
  exportPng: () => Promise<Blob | null>;
  /** Redraws after the board was hidden and shown again (its size changed). */
  refresh: () => void;
  /** Saves now, picture included; resolves when it's on disk. */
  saveNow: () => Promise<void>;
}

interface BoardCanvasProps {
  onReady?: (actions: BoardActions) => void;
  onStatus?: (status: SaveStatus) => void;
  path: string;
  /** The scene as read from disk (Excalidraw JSON). */
  scene: string;
  theme: "dark" | "light";
}

function parseScene(scene: string) {
  try {
    const data = JSON.parse(scene) as Parameters<typeof restore>[0];
    return restore(data, null, null);
  } catch {
    return restore(null, null, null);
  }
}

/** The SVG notes show: light strokes, no background, a little padding. */
async function pictureOf(snapshot: Snapshot): Promise<string> {
  const svg = await exportToSvg({
    elements: getNonDeletedElements(snapshot.elements),
    appState: {
      ...snapshot.appState,
      exportBackground: false,
      exportWithDarkMode: false,
    },
    files: snapshot.files,
    exportPadding: 16,
  });
  return svg.outerHTML;
}

/** Changes the drawing, not just the view: what's worth saving. */
const versionOf = (
  elements: readonly ExcalidrawElement[],
  files: BinaryFiles
) => `${hashElementsVersion(elements)}:${Object.keys(files).length}`;

export default function BoardCanvas({
  path,
  scene,
  theme,
  onReady,
  onStatus,
}: BoardCanvasProps) {
  const initial = useMemo(() => parseScene(scene), [scene]);
  const latest = useRef<Snapshot | null>(null);
  const saved = useRef(versionOf(initial.elements, initial.files));
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const autosave = useAutosave(async (json) => {
    const snapshot = latest.current;
    const picture = snapshot ? await pictureOf(snapshot) : null;
    await vault.saveBoard(path, json, picture);
    announceBoardSaved(path);
  }, 800);

  useEffect(() => onStatus?.(autosave.status), [autosave.status, onStatus]);

  const current = (): Snapshot | null => {
    const excalidraw = api.current;
    return excalidraw
      ? {
          elements: excalidraw.getSceneElements(),
          appState: excalidraw.getAppState(),
          files: excalidraw.getFiles(),
        }
      : latest.current;
  };

  // Hand the page its actions once; they read the board when called.
  const actionsRef = useRef<BoardActions>({
    exportPng: async () => {
      const snapshot = current();
      if (!snapshot) {
        return null;
      }
      return await exportToBlob({
        elements: getNonDeletedElements(snapshot.elements),
        appState: {
          ...snapshot.appState,
          exportBackground: true,
          exportWithDarkMode: themeRef.current === "dark",
        },
        files: snapshot.files,
        mimeType: "image/png",
        exportPadding: 24,
      });
    },
    refresh: () => api.current?.refresh(),
    saveNow: async () => {
      const snapshot = current();
      if (snapshot) {
        latest.current = snapshot;
        autosave.queue(
          serializeAsJSON(
            snapshot.elements,
            snapshot.appState,
            snapshot.files,
            "local"
          )
        );
      }
      await autosave.flush();
    },
  });
  useEffect(() => onReady?.(actionsRef.current), [onReady]);

  return (
    <div className="atlas-board size-full">
      <Excalidraw
        excalidrawAPI={(excalidraw) => {
          api.current = excalidraw;
        }}
        initialData={{
          elements: initial.elements,
          files: initial.files,
          appState: { ...initial.appState, theme },
          scrollToContent: true,
          // Wireframe shapes in the Library panel, ready to drag in.
          libraryItems: wireframeLibrary(),
        }}
        onChange={(elements, appState, files) => {
          const version = versionOf(elements, files);
          if (version === saved.current) {
            return;
          }
          saved.current = version;
          latest.current = { elements, appState, files };
          autosave.queue(serializeAsJSON(elements, appState, files, "local"));
        }}
        theme={theme}
        UIOptions={{
          canvasActions: {
            // Atlas saves and exports; Excalidraw's own file actions would
            // download copies outside the vault.
            loadScene: false,
            saveToActiveFile: false,
            export: false,
            toggleTheme: false,
          },
        }}
      />
    </div>
  );
}
