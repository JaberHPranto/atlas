// `pnpm install:local`: builds Atlas and installs it for this user, with a
// launcher entry. Linux: ~/.local/bin/atlas + an app-menu entry. Windows:
// %LOCALAPPDATA%\Programs\Atlas\atlas.exe + a Start menu shortcut.
// Run it again to update.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const run = (command, args, options = {}) =>
  execFileSync(command, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
    ...options,
  });

run("pnpm", ["build"]);
run("cargo", ["build", "--release"], { cwd: "native" });

if (process.platform === "win32") {
  const dir = join(process.env.LOCALAPPDATA || homedir(), "Programs", "Atlas");
  mkdirSync(dir, { recursive: true });
  const exe = join(dir, "atlas.exe");
  copyFileSync(join("native", "target", "release", "atlas.exe"), exe);
  copyFileSync(join("native", "icons", "icon.ico"), join(dir, "atlas.ico"));
  const shortcut = join(
    process.env.APPDATA || homedir(),
    "Microsoft",
    "Windows",
    "Start Menu",
    "Programs",
    "Atlas.lnk"
  );
  const script = [
    "$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:ATLAS_LNK)",
    "$s.TargetPath = $env:ATLAS_EXE",
    "$s.IconLocation = $env:ATLAS_ICO",
    "$s.Save()",
  ].join("; ");
  execFileSync("powershell", ["-NoProfile", "-Command", script], {
    stdio: "inherit",
    env: {
      ...process.env,
      ATLAS_LNK: shortcut,
      ATLAS_EXE: exe,
      ATLAS_ICO: join(dir, "atlas.ico"),
    },
  });
  console.log(`Installed ${exe} and a Start menu shortcut.`);
} else {
  const data = process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
  const bin = join(homedir(), ".local", "bin");
  const icons = join(data, "icons", "hicolor", "128x128", "apps");
  const apps = join(data, "applications");
  for (const dir of [bin, icons, apps]) {
    mkdirSync(dir, { recursive: true });
  }
  const exe = join(bin, "atlas");
  copyFileSync(join("native", "target", "release", "atlas"), exe);
  copyFileSync(
    join("native", "icons", "128x128.png"),
    join(icons, "atlas.png")
  );
  writeFileSync(
    join(apps, "atlas.desktop"),
    `[Desktop Entry]
Type=Application
Name=Atlas
Comment=A calm, local-first study desk
Exec=${exe}
Icon=atlas
Terminal=false
Categories=Education;Office;
StartupWMClass=Atlas
`
  );
  console.log(`Installed ${exe} and an app-menu entry (Atlas).`);
}
