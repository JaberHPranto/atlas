import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  CloudIcon,
  CommandLineIcon,
  SquareLock02Icon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { useId, useState } from "react";
import {
  useAiConfigure,
  useAiModels,
  useAiSetKey,
  useAiStatus,
  useAiTest,
} from "@/core/ai/queries";
import type { AiProvider, AiSettings, AiStatus } from "@/core/platform/types";
import { Button, cx, Icon } from "@/design";

const PROVIDERS: {
  id: AiProvider;
  label: string;
  icon: IconSvgElement;
  note: string;
}[] = [
  {
    id: "claudeCode",
    label: "Claude Code",
    icon: CommandLineIcon,
    note: "Your Claude subscription, through the claude command. No key.",
  },
  {
    id: "openRouter",
    label: "OpenRouter",
    icon: CloudIcon,
    note: "Any model, paid per use with your own API key.",
  },
];

const CLAUDE_MODELS: { value: string; label: string }[] = [
  { value: "", label: "Claude Code's default" },
  { value: "sonnet", label: "Sonnet" },
  { value: "opus", label: "Opus" },
  { value: "haiku", label: "Haiku" },
];

const FIELD =
  "h-9 rounded-full border border-line bg-window px-4 text-[13px] outline-none placeholder:text-faint focus:border-aqua";

/** Picks the AI provider and model, keeps the OpenRouter key, and tests it. */
export function AiSection() {
  const status = useAiStatus();
  const configure = useAiConfigure();
  const test = useAiTest();

  if (!status.data) {
    return <p className="text-faint text-[13px]">Loading…</p>;
  }
  const { settings } = status.data;
  const update = (change: Partial<AiSettings>) => {
    test.reset();
    configure.mutate({ ...settings, ...change });
  };

  return (
    <div className="border-line bg-raised rounded-2xl border p-4">
      <fieldset className="grid grid-cols-2 gap-3">
        <legend className="sr-only">AI provider</legend>
        {PROVIDERS.map((p) => {
          const chosen = settings.provider === p.id;
          return (
            <label
              className={cx(
                "cursor-pointer rounded-2xl border p-4 has-focus-visible:outline-2 has-focus-visible:outline-aqua",
                chosen
                  ? "border-aqua bg-panel"
                  : "border-line hover:border-line-strong hover:bg-panel/60"
              )}
              key={p.id}
            >
              <input
                checked={chosen}
                className="sr-only"
                name="ai-provider"
                onChange={() => update({ provider: p.id })}
                type="radio"
                value={p.id}
              />
              <Icon
                className={chosen ? "text-aqua" : "text-muted"}
                icon={p.icon}
                size={20}
              />
              <span className="mt-3 block text-[14px] font-semibold">
                {p.label}
              </span>
              <span className="text-faint block text-xs">{p.note}</span>
            </label>
          );
        })}
      </fieldset>

      <div className="mt-4">
        {settings.provider === "claudeCode" ? (
          <ClaudeCodeSettings onChange={update} status={status.data} />
        ) : (
          <OpenRouterSettings onChange={update} status={status.data} />
        )}
      </div>

      {configure.isError ? (
        <p className="text-coral mt-3 text-xs" role="alert">
          Couldn't save that: {configure.error.message}
        </p>
      ) : null}

      <div className="border-line mt-4 flex items-center gap-3 border-t pt-4">
        <Button
          disabled={!status.data.ready || test.isPending}
          onClick={() => test.mutate()}
          size="sm"
          tone="aqua"
          variant="solid"
        >
          {test.isPending ? "Asking…" : "Test"}
        </Button>
        <TestResult
          answer={test.data}
          error={test.error?.message}
          pending={test.isPending}
          ready={status.data.ready}
        />
      </div>
    </div>
  );
}

function TestResult({
  answer,
  error,
  pending,
  ready,
}: {
  answer?: string;
  error?: string;
  pending: boolean;
  ready: boolean;
}) {
  if (pending) {
    return (
      <span className="text-faint text-xs">Waiting for the first answer…</span>
    );
  }
  if (error) {
    return (
      <span className="text-coral flex min-w-0 items-center gap-1.5 text-xs">
        <Icon icon={Alert02Icon} size={14} />
        <span className="truncate" title={error}>
          {error}
        </span>
      </span>
    );
  }
  if (answer) {
    return (
      <span className="flex min-w-0 items-center gap-1.5 text-xs">
        <Icon className="text-mint" icon={CheckmarkCircle02Icon} size={14} />
        <span className="text-muted truncate" title={answer}>
          {answer}
        </span>
      </span>
    );
  }
  return (
    <span className="text-faint text-xs">
      {ready
        ? "Sends one short message to check it works."
        : "Finish the setup above to try it."}
    </span>
  );
}

interface ProviderProps {
  onChange: (change: Partial<AiSettings>) => void;
  status: AiStatus;
}

function ClaudeCodeSettings({ status, onChange }: ProviderProps) {
  const modelId = useId();
  return (
    <div className="grid gap-3">
      {status.claudePath ? (
        <p className="text-muted flex items-center gap-1.5 text-[13px]">
          <Icon className="text-mint" icon={CheckmarkCircle02Icon} size={15} />
          Found <span className="font-mono text-xs">{status.claudePath}</span>
        </p>
      ) : (
        <p className="text-coral text-[13px]">
          No <span className="font-mono">claude</span> command found. Install
          Claude Code and sign in once in a terminal, then come back.
        </p>
      )}
      <div className="flex items-center gap-3">
        <label className="text-muted w-16 text-[13px]" htmlFor={modelId}>
          Model
        </label>
        <select
          className={cx(FIELD, "min-w-56")}
          id={modelId}
          onChange={(e) => onChange({ claudeModel: e.target.value || null })}
          value={status.settings.claudeModel ?? ""}
        >
          {CLAUDE_MODELS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function OpenRouterSettings({ status, onChange }: ProviderProps) {
  const setKey = useAiSetKey();
  const models = useAiModels(true);
  const [draftKey, setDraftKey] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [draftModel, setDraftModel] = useState(
    status.settings.openrouterModel ?? ""
  );
  const keyId = useId();
  const modelId = useId();
  const listId = useId();

  const saveKey = () =>
    setKey.mutate(draftKey, {
      onSuccess: () => {
        setDraftKey("");
        setReplacing(false);
      },
    });
  const saveModel = () => {
    const model = draftModel.trim() || null;
    if (model !== status.settings.openrouterModel) {
      onChange({ openrouterModel: model });
    }
  };
  const showKeyForm = !status.openrouterKey || replacing;

  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-3">
        <label className="text-muted w-16 text-[13px]" htmlFor={keyId}>
          Key
        </label>
        {showKeyForm ? (
          <form
            className="flex flex-1 gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              saveKey();
            }}
          >
            <input
              autoComplete="off"
              className={cx(FIELD, "flex-1 font-mono")}
              id={keyId}
              onChange={(e) => setDraftKey(e.target.value)}
              placeholder="sk-or-v1-…"
              spellCheck={false}
              type="password"
              value={draftKey}
            />
            <Button
              disabled={draftKey.trim() === "" || setKey.isPending}
              size="md"
              type="submit"
            >
              Save key
            </Button>
            {replacing ? (
              <Button onClick={() => setReplacing(false)} variant="ghost">
                Cancel
              </Button>
            ) : null}
          </form>
        ) : (
          <div className="flex flex-1 items-center gap-2">
            <Icon className="text-mint" icon={SquareLock02Icon} size={16} />
            <span className="flex-1 text-[13px]" id={keyId}>
              {status.openrouterKey === "keychain"
                ? "Saved in your system keychain"
                : "Saved in a private file (no keychain found)"}
            </span>
            <Button
              onClick={() => setReplacing(true)}
              size="sm"
              variant="ghost"
            >
              Replace
            </Button>
            <Button
              disabled={setKey.isPending}
              onClick={() => setKey.mutate(null)}
              size="sm"
              variant="ghost"
            >
              Remove
            </Button>
          </div>
        )}
      </div>
      {setKey.isError ? (
        <p className="text-coral pl-19 text-xs" role="alert">
          {setKey.error.message}
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <label className="text-muted w-16 text-[13px]" htmlFor={modelId}>
          Model
        </label>
        <input
          className={cx(FIELD, "flex-1 font-mono")}
          id={modelId}
          list={listId}
          onBlur={saveModel}
          onChange={(e) => setDraftModel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              saveModel();
            }
          }}
          placeholder={
            models.isPending ? "Loading models…" : "anthropic/claude-sonnet-4.5"
          }
          spellCheck={false}
          value={draftModel}
        />
        <datalist id={listId}>
          {models.data?.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </datalist>
      </div>
      <p className="text-faint pl-19 text-xs">
        {models.isError
          ? "Couldn't load OpenRouter's model list; type a model id."
          : "Type to search OpenRouter's models. The key stays in Atlas's native side; this page never sees it."}
      </p>
    </div>
  );
}
