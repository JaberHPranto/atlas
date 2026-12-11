import { Alert02Icon, CheckmarkCircle02Icon } from "@hugeicons/core-free-icons";
import { useState } from "react";
import {
  useSyncConfigure,
  useSyncNow,
  useSyncSetToken,
  useSyncStatus,
} from "@/core/sync/queries";
import { Button, Icon } from "@/design";

const FIELD =
  "h-9 rounded-full border border-line bg-window px-4 text-[13px] outline-none placeholder:text-faint focus:border-aqua";

const STEPS = [
  "On github.com make a new private repository, for example atlas-notes. It can be empty.",
  "Open Settings → Developer settings → Personal access tokens → Fine-grained tokens, and make a token for that one repository with Contents: Read and write.",
  "Paste the repository and the token below, then press Save. Do the same on your other machine.",
];

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

type Status = NonNullable<ReturnType<typeof useSyncStatus>["data"]>;

/** The repository is set up: sync on a button press. */
function Connected({
  data,
  onChange,
  onDisconnect,
}: {
  data: Status;
  onChange: () => void;
  onDisconnect: () => void;
}) {
  const sync = useSyncNow();
  return (
    <>
      <div className="flex items-center gap-2 text-[13.5px]">
        <Icon className="text-mint" icon={CheckmarkCircle02Icon} size={18} />
        <span>
          Syncing with <span className="font-mono">{data.repo}</span>
        </span>
      </div>
      <p className="text-faint mt-1 text-xs">
        Token kept{" "}
        {data.token === "keychain" ? "in your keychain" : "in a private file"}
        {data.lastSynced
          ? ` · last synced ${data.lastSynced} UTC`
          : " · not synced yet"}
      </p>
      <div className="mt-4 flex flex-wrap gap-2.5">
        <Button
          disabled={sync.isPending || !data.ready}
          onClick={() => sync.mutate()}
        >
          {sync.isPending ? "Syncing…" : "Sync now"}
        </Button>
        <Button disabled={sync.isPending} onClick={onChange} variant="ghost">
          Change
        </Button>
        <Button
          disabled={sync.isPending}
          onClick={onDisconnect}
          variant="ghost"
        >
          Disconnect
        </Button>
      </div>
      {sync.isSuccess ? (
        <p className="text-muted mt-3 text-xs" role="status">
          Synced: {plural(sync.data.uploaded, "file")} sent,{" "}
          {plural(sync.data.downloaded, "file")} received
          {sync.data.conflicts
            ? `. ${plural(sync.data.conflicts, "note")} changed in the same place on both machines: your version stayed, the other is saved next to it as "(conflict)".`
            : "."}
        </p>
      ) : null}
      {sync.isError ? (
        <p className="text-coral mt-3 text-xs" role="alert">
          {sync.error.message}
        </p>
      ) : null}
      <p className="text-faint mt-3 text-xs">
        Finish typing before you sync, and sync before switching machines.
      </p>
    </>
  );
}

/** The steps and the two fields that connect a repository. */
function ConnectForm({
  data,
  initialRepo,
  onCancel,
  onDone,
}: {
  data: Status;
  initialRepo: string;
  onCancel?: () => void;
  onDone: () => void;
}) {
  const configure = useSyncConfigure();
  const setToken = useSyncSetToken();
  const [repo, setRepo] = useState(initialRepo);
  const [token, setTokenText] = useState("");
  const save = async () => {
    await configure.mutateAsync(repo.trim() || null);
    if (token.trim()) {
      await setToken.mutateAsync(token.trim());
    }
    setTokenText("");
    onDone();
  };
  const failure = configure.error ?? setToken.error;
  return (
    <>
      <ol className="text-muted list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed">
        {STEPS.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap gap-2.5">
        <input
          aria-label="GitHub repository"
          autoComplete="off"
          className={`${FIELD} w-[240px] font-mono`}
          onChange={(e) => setRepo(e.target.value)}
          placeholder="owner/atlas-notes"
          spellCheck={false}
          value={repo}
        />
        <input
          aria-label="GitHub token"
          autoComplete="off"
          className={`${FIELD} w-[260px] font-mono`}
          onChange={(e) => setTokenText(e.target.value)}
          placeholder={
            data.token ? "Token (leave empty to keep)" : "github_pat_…"
          }
          spellCheck={false}
          type="password"
          value={token}
        />
        <Button
          disabled={
            configure.isPending ||
            setToken.isPending ||
            !repo.trim() ||
            !(token.trim() || data.token)
          }
          onClick={save}
        >
          Save
        </Button>
        {onCancel ? (
          <Button onClick={onCancel} variant="ghost">
            Cancel
          </Button>
        ) : null}
      </div>
      {failure ? (
        <p className="text-coral mt-3 text-xs" role="alert">
          {failure.message}
        </p>
      ) : null}
      <p className="text-faint mt-3 text-xs">
        The token stays on this computer, in the keychain where there is one,
        and is never shown again. On the second machine, start with a new empty
        vault folder so its starter note doesn't clash.
      </p>
    </>
  );
}

/** Connects the vault to a private GitHub repository and syncs it on a button press. */
export function GithubSyncSection() {
  const status = useSyncStatus();
  const configure = useSyncConfigure();
  const setToken = useSyncSetToken();
  const [editing, setEditing] = useState(false);

  if (!status.data) {
    return <p className="text-faint text-[13px]">Loading…</p>;
  }
  const { data } = status;
  const connected = data.repo !== null && data.token !== null && !editing;
  const disconnect = async () => {
    await configure.mutateAsync(null);
    await setToken.mutateAsync(null);
  };

  return (
    <div className="border-line bg-raised rounded-2xl border p-4">
      {data.git ? null : (
        <p
          className="text-coral mb-3 flex items-start gap-2 text-[13px]"
          role="alert"
        >
          <Icon className="mt-0.5 shrink-0" icon={Alert02Icon} size={16} />
          Git isn't installed on this computer. Install it from git-scm.com,
          then come back.
        </p>
      )}
      {connected ? (
        <Connected
          data={data}
          onChange={() => setEditing(true)}
          onDisconnect={disconnect}
        />
      ) : (
        <ConnectForm
          data={data}
          initialRepo={data.repo ?? ""}
          onCancel={editing ? () => setEditing(false) : undefined}
          onDone={() => setEditing(false)}
        />
      )}
    </div>
  );
}
