import {
  ArrowDown01Icon,
  Image01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { useEffect, useRef, useState } from "react";
import type { ModelOption } from "@/core/chat/models";
import { CLAUDE_ALIASES, filterModels, modelLabel } from "@/core/chat/models";
import type { AiModel, AiProvider } from "@/core/platform";
import { cx, Icon } from "@/design";

interface ModelPickerProps {
  /** Still fetching OpenRouter's list. */
  loading: boolean;
  models: AiModel[];
  onChange: (id: string | null) => void;
  provider: AiProvider;
  settingsModel: string | null;
  value: string | null;
}

/** How many OpenRouter models to draw at once; typing narrows the rest. */
const SHOWN = 80;

function Option({
  option,
  selected,
  onPick,
}: {
  option: ModelOption;
  selected: boolean;
  onPick: () => void;
}) {
  return (
    <li>
      <button
        aria-pressed={selected}
        className={cx(
          "flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13px]",
          selected
            ? "bg-hover text-text font-semibold"
            : "text-muted hover:bg-hover hover:text-text"
        )}
        onClick={onPick}
        type="button"
      >
        <span className="min-w-0 flex-1 truncate">{option.label}</span>
        {option.vision ? (
          <span className="text-faint" title="Takes pictures">
            <Icon icon={Image01Icon} size={13} />
          </span>
        ) : null}
        <span className={selected ? "text-aqua" : "invisible"}>
          <Icon icon={Tick02Icon} size={14} />
        </span>
      </button>
    </li>
  );
}

/** The choices: the setting's model first, then Claude's aliases or OpenRouter's list. */
function optionsFor(
  provider: AiProvider,
  settingsModel: string | null,
  models: AiModel[],
  query: string
): ModelOption[] {
  const fallback: ModelOption = {
    id: null,
    label: `${modelLabel(provider, null, settingsModel, models)} (from Settings)`,
    vision:
      provider === "claudeCode" ||
      (models.find((m) => m.id === settingsModel)?.vision ?? true),
  };
  if (provider === "claudeCode") {
    return [fallback, ...CLAUDE_ALIASES];
  }
  const listed = filterModels(models, query)
    .slice(0, SHOWN)
    .map((m) => ({ id: m.id, label: m.name, vision: m.vision }));
  return query ? listed : [fallback, ...listed];
}

/** Which model answers the next message. Shown under the message box. */
export function ModelPicker(props: ModelPickerProps) {
  const { provider, settingsModel, models, loading, value, onChange } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);

  // A click outside or Escape closes the list.
  useEffect(() => {
    if (!open) {
      return;
    }
    const onDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const options = optionsFor(provider, settingsModel, models, query);
  const pick = (id: string | null) => {
    onChange(id);
    setOpen(false);
    setQuery("");
  };

  return (
    <div className="relative" ref={root}>
      <button
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label="Model"
        className="text-muted hover:bg-hover hover:text-text flex h-8 max-w-[240px] items-center gap-1.5 rounded-full px-3 text-xs font-medium"
        onClick={() => setOpen((o) => !o)}
        title="Which model answers"
        type="button"
      >
        <span className="truncate">
          {modelLabel(provider, value, settingsModel, models)}
        </span>
        <Icon icon={ArrowDown01Icon} size={13} />
      </button>
      {open ? (
        <div className="border-line-strong bg-panel shadow-pop absolute bottom-full left-0 z-30 mb-2 w-[320px] rounded-2xl border p-1.5">
          {provider === "openRouter" ? (
            <input
              aria-label="Find a model"
              autoFocus
              className="border-line-strong bg-window focus:border-aqua mb-1.5 h-9 w-full rounded-lg border px-2.5 text-[13px] outline-none"
              onChange={(e) => setQuery(e.target.value)}
              placeholder={loading ? "Loading models…" : "Find a model"}
              value={query}
            />
          ) : null}
          <ul className="max-h-72 overflow-y-auto">
            {options.map((option) => (
              <Option
                key={option.id ?? "settings"}
                onPick={() => pick(option.id)}
                option={option}
                selected={option.id === value}
              />
            ))}
          </ul>
          {options.length === 0 ? (
            <p className="text-faint px-2.5 py-2 text-xs">No model matches.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
