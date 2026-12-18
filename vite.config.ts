import { cpSync, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

/**
 * Excalidraw draws text with its own fonts. Atlas serves them itself, under
 * `/excalidraw/fonts/` (board-canvas.tsx sets EXCALIDRAW_ASSET_PATH), so no
 * CDN is needed. The large CJK font (Xiaolai, 13 MB) is left out; such text
 * falls back to a system font.
 */
const EXCALIDRAW_FONTS = fileURLToPath(
  new URL(
    "./node_modules/@excalidraw/excalidraw/dist/prod/fonts",
    import.meta.url
  )
);
const SKIPPED_FONTS = /[\\/]Xiaolai(?:[\\/]|$)/u;

function excalidrawFonts(): Plugin {
  return {
    name: "atlas-excalidraw-fonts",
    configureServer(server) {
      server.middlewares.use(
        "/excalidraw/fonts/",
        (request, response, next) => {
          const file = join(
            EXCALIDRAW_FONTS,
            decodeURIComponent(request.url ?? "").split("?")[0] ?? ""
          );
          if (!(file.startsWith(EXCALIDRAW_FONTS) && existsSync(file))) {
            next();
            return;
          }
          response.setHeader("Content-Type", "font/woff2");
          response.end(readFileSync(file));
        }
      );
    },
    writeBundle(options) {
      cpSync(
        EXCALIDRAW_FONTS,
        join(options.dir ?? "dist", "excalidraw", "fonts"),
        {
          recursive: true,
          filter: (source) => !SKIPPED_FONTS.test(source),
        }
      );
    },
  };
}

/** The Atlas server (`atlas serve`), and where it keeps its session token. */
const ATLAS = "http://127.0.0.1:4317";
const sessionFile =
  process.platform === "win32"
    ? join(process.env.APPDATA || homedir(), "dev.pranto.atlas", "session")
    : join(
        process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"),
        "dev.pranto.atlas",
        "session"
      );

/**
 * In `pnpm app:dev` the page comes from Vite, so the proxy makes its API calls
 * look like Atlas's own window: Atlas's origin, and the session cookie read
 * from the token file (fresh each request, since the server makes a new one
 * whenever it starts).
 */
const toAtlas = {
  target: ATLAS,
  changeOrigin: true,
  configure: (proxy: {
    on: (
      event: "proxyReq",
      listener: (request: {
        removeHeader: (name: string) => void;
        setHeader: (name: string, value: string) => void;
      }) => void
    ) => void;
  }) => {
    proxy.on("proxyReq", (request) => {
      request.removeHeader("origin");
      try {
        const token = readFileSync(sessionFile, "utf8").trim();
        request.setHeader("cookie", `atlas_session=${token}`);
      } catch {
        // Server not started yet: the request fails with 401 and is retried.
      }
    });
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), excalidrawFonts()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/native/**"] },
    proxy: { "/api": toAtlas },
  },
  build: {
    target: "es2022",
    // One local bundle served from disk; size matters less than for the web.
    chunkSizeWarningLimit: 2000,
  },
  test: {
    globals: true,
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.mjs"],
  },
});
