import type { AiModel, AiProvider, Chat } from "@/core/platform";

export interface ModelOption {
  /** What goes to the provider; null is the model in settings. */
  id: string | null;
  label: string;
  /** Takes pictures; unknown counts as yes, so nothing is blocked on a guess. */
  vision: boolean;
}

/** Claude Code's aliases: each always means the newest model of that size. */
export const CLAUDE_ALIASES: ModelOption[] = [
  { id: "opus", label: "Opus", vision: true },
  { id: "sonnet", label: "Sonnet", vision: true },
  { id: "haiku", label: "Haiku", vision: true },
];

/** "anthropic/claude-sonnet-4.5" reads better as "claude-sonnet-4.5". */
const shortId = (id: string) => id.slice(id.indexOf("/") + 1);

/** A Claude alias or id as a label: "sonnet" → "Sonnet". */
function claudeLabel(id: string): string {
  return CLAUDE_ALIASES.find((a) => a.id === id)?.label ?? id;
}

/** The label of model `id` (null: the setting's model) for `provider`. */
export function modelLabel(
  provider: AiProvider,
  id: string | null,
  settingsModel: string | null,
  models: AiModel[] = []
): string {
  const chosen = id ?? settingsModel;
  if (!chosen) {
    return "Default model";
  }
  if (provider === "claudeCode") {
    return claudeLabel(chosen);
  }
  return models.find((m) => m.id === chosen)?.name ?? shortId(chosen);
}

/** The model a chat last used, if it was with the provider in use now. */
export function chatModelFor(
  chat: Chat | undefined,
  provider: AiProvider
): string | null {
  return chat?.model?.provider === provider ? chat.model.id : null;
}

/** OpenRouter models whose name or id holds every typed word. */
export function filterModels(models: AiModel[], query: string): AiModel[] {
  const words = query.toLowerCase().split(" ").filter(Boolean);
  return models.filter((m) => {
    const text = `${m.name} ${m.id}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** Whether `id` (null: the setting's) takes pictures, as far as we know. */
export function takesPictures(
  provider: AiProvider,
  id: string | null,
  settingsModel: string | null,
  models: AiModel[]
): boolean {
  if (provider === "claudeCode") {
    return true;
  }
  const chosen = id ?? settingsModel;
  return models.find((m) => m.id === chosen)?.vision ?? true;
}
