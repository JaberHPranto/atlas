import { useState } from "react";
import { useAiModels, useAiStatus } from "@/core/ai/queries";
import { chatModelFor, takesPictures } from "@/core/chat/models";
import type { Chat } from "@/core/platform";

/**
 * The model for the next message in chat `id`: the one picked here, else
 * the one the chat last used (with today's provider), else the setting's
 * (null). Picking applies to this chat only.
 */
export function useChatModel(id: string | null, chat: Chat | undefined) {
  const status = useAiStatus();
  const settings = status.data?.settings;
  const provider = settings?.provider ?? "claudeCode";
  const settingsModel =
    (provider === "openRouter"
      ? settings?.openrouterModel
      : settings?.claudeModel) ?? null;
  const list = useAiModels(provider === "openRouter");
  const models = list.data ?? [];
  const [picked, setPicked] = useState<{
    chat: string | null;
    id: string | null;
  } | null>(null);
  const value =
    picked && picked.chat === id ? picked.id : chatModelFor(chat, provider);

  return {
    provider,
    settingsModel,
    models,
    loading: list.isPending && provider === "openRouter",
    ready: status.data?.ready ?? true,
    value,
    pick: (model: string | null) => setPicked({ chat: id, id: model }),
    takesPictures: takesPictures(provider, value, settingsModel, models),
  };
}
