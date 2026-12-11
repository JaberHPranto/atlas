import {
  ComputerIcon,
  Folder01Icon,
  Moon02Icon,
  Sun03Icon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { vault } from "@/core/platform";
import type { ThemeChoice } from "@/core/ui/prefs";
import { setTheme, useUiPref } from "@/core/ui/prefs";
import { useOpenVault, useSettings, useVaultInfo } from "@/core/vault/queries";
import { Button, cx, Icon, Kbd, PencilLine } from "@/design";
import { AiSection } from "./ai-section";
import { BackupSection } from "./backup-section";
import { GithubSyncSection } from "./github-sync-section";

const THEMES: {
  id: ThemeChoice;
  label: string;
  icon: IconSvgElement;
  note: string;
}[] = [
  {
    id: "dark",
    label: "Dark",
    icon: Moon02Icon,
    note: "Ink desk, the reference look",
  },
  { id: "light", label: "Light", icon: Sun03Icon, note: "Paper in daylight" },
  {
    id: "system",
    label: "System",
    icon: ComputerIcon,
    note: "Follow the OS setting",
  },
];

const SHORTCUTS: [string, string][] = [
  ["Ctrl K", "Search notes and run commands"],
  ["Ctrl N", "New note in the library"],
  ["Ctrl Shift N", "New folder"],
  ["F2", "Rename the selected note or folder"],
  ["Delete", "Move the selected note or folder to the trash"],
  [
    "Ctrl B",
    "Collapse or expand the sidebar (Bold when text is selected in a note)",
  ],
  ["Ctrl .", "Zen mode"],
  ["Ctrl ,", "Settings"],
  ["/", "Insert a block (in a note)"],
  ["[[", "Link to another note"],
  [":", "Insert an emoji"],
  ["Ctrl D", "Duplicate the current block"],
  ["Ctrl J", "AI: clean up, summarize or diagram the note (or the selection)"],
  [
    "Enter / Backspace",
    "Keep or undo the AI change in focus; arrows move, Esc discards the rest",
  ],
  ["Alt T", "Timestamp at the video's current time (video notes)"],
  ["Alt S", "Capture the video frame into the note (video notes)"],
];

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-9">
      <h2 className="text-faint text-xs font-semibold tracking-[0.08em] uppercase">
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function SettingsView() {
  const theme = useUiPref("theme");
  const info = useVaultInfo();
  const settings = useSettings();
  const openVault = useOpenVault();
  const navigate = useNavigate();
  const [notice, setNotice] = useState<string>();

  const switchTo = (path: string | null) =>
    openVault.mutate(path, {
      onSuccess: () => {
        setNotice(undefined);
        navigate({ to: "/" });
      },
    });

  const changeFolder = async () => {
    const picked = await vault.pickFolder();
    if (picked) {
      switchTo(picked);
    } else {
      setNotice(
        "No folder chosen. (Picking a folder works in the desktop app.)"
      );
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[720px] px-10 py-10">
        <h1 className="font-display text-[32px] font-semibold tracking-[-0.03em]">
          Settings
        </h1>
        <PencilLine width={110} />

        <Section title="Appearance">
          <fieldset className="grid grid-cols-3 gap-3">
            <legend className="sr-only">Theme</legend>
            {THEMES.map((t) => (
              <label
                className={cx(
                  "cursor-pointer rounded-2xl border p-4 has-focus-visible:outline-2 has-focus-visible:outline-aqua",
                  theme === t.id
                    ? "border-aqua bg-raised"
                    : "border-line hover:border-line-strong hover:bg-raised/60"
                )}
                key={t.id}
              >
                <input
                  checked={theme === t.id}
                  className="sr-only"
                  name="theme"
                  onChange={() => setTheme(t.id)}
                  type="radio"
                  value={t.id}
                />
                <Icon
                  className={theme === t.id ? "text-aqua" : "text-muted"}
                  icon={t.icon}
                  size={20}
                />
                <span className="mt-3 block text-[14px] font-semibold">
                  {t.label}
                </span>
                <span className="text-faint block text-xs">{t.note}</span>
              </label>
            ))}
          </fieldset>
        </Section>

        <Section title="Vault">
          <div className="border-line bg-raised rounded-2xl border p-4">
            <div className="flex items-center gap-3">
              <Icon className="text-muted" icon={Folder01Icon} size={20} />
              <div className="min-w-0 flex-1">
                <div
                  className="truncate font-mono text-[13px]"
                  title={info.data?.root}
                >
                  {info.data?.root ?? "…"}
                </div>
                <div className="text-faint text-xs">
                  {info.data ? `${info.data.noteCount} notes` : ""}
                  {settings.data?.vaultPath ? "" : " · default location"}
                </div>
              </div>
            </div>
            <p className="text-muted mt-3 text-[13px] leading-relaxed">
              Notes are plain Markdown files in this folder. Pick an existing
              folder (an Obsidian vault works) or an empty one. The trash is
              kept in a hidden <span className="font-mono">.atlas</span> folder
              inside.
            </p>
            <div className="mt-4 flex gap-2.5">
              <Button disabled={openVault.isPending} onClick={changeFolder}>
                Change folder…
              </Button>
              {settings.data?.vaultPath ? (
                <Button
                  disabled={openVault.isPending}
                  onClick={() => switchTo(null)}
                  variant="ghost"
                >
                  Use the default folder
                </Button>
              ) : null}
            </div>
            {openVault.isError ? (
              <p className="text-coral mt-3 text-xs" role="alert">
                Couldn't open that folder: {openVault.error.message}
              </p>
            ) : null}
            {notice ? (
              <p className="text-faint mt-3 text-xs">{notice}</p>
            ) : null}
          </div>
        </Section>

        <Section title="Sync with GitHub">
          <GithubSyncSection />
        </Section>

        <Section title="Folder sync and zip">
          <BackupSection />
        </Section>

        <Section title="AI">
          <AiSection />
        </Section>

        <Section title="Keyboard">
          <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2.5 text-[13.5px]">
            {SHORTCUTS.map(([keys, what]) => (
              <div className="contents" key={keys}>
                <dt>
                  <Kbd>{keys}</Kbd>
                </dt>
                <dd className="text-muted">{what}</dd>
              </div>
            ))}
          </dl>
        </Section>
      </div>
    </div>
  );
}
