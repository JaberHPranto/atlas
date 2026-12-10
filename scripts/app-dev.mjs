// `pnpm app:dev`: the Rust server (`atlas serve`) and Vite with hot reload,
// with the UI talking to the real vault through Vite's proxy (vite.config.ts).
// Stops both on Ctrl+C or when either exits.
import { spawn } from "node:child_process";

const children = [
  spawn("cargo", ["run", "--", "serve"], { cwd: "native", stdio: "inherit" }),
  spawn("pnpm", ["exec", "vite", "--open"], {
    stdio: "inherit",
    env: { ...process.env, VITE_ATLAS_SERVER: "1" },
    shell: process.platform === "win32",
  }),
];

const stop = (code = 0) => {
  for (const child of children) {
    child.kill();
  }
  process.exit(code);
};
for (const child of children) {
  child.on("exit", (code) => stop(code ?? 0));
}
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
