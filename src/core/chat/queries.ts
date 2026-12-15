import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { vault } from "@/core/platform";
import type { Chat } from "@/core/platform/types";
import { vaultKeys } from "@/core/vault/queries";

export const chatKeys = {
  all: ["chat"] as const,
  list: () => [...chatKeys.all, "list"] as const,
  chat: (id: string) => [...chatKeys.all, "one", id] as const,
};

/** Every AI chat, newest first. */
export const useChats = () =>
  useQuery({ queryKey: chatKeys.list(), queryFn: () => vault.chatList() });

/** One chat with its messages; nothing is fetched for a new chat (null). */
export const useChat = (id: string | null) =>
  useQuery({
    queryKey: chatKeys.chat(id ?? ""),
    queryFn: () => vault.chatGet(id ?? ""),
    enabled: id !== null,
  });

/**
 * Sends a message (in a new chat when `id` is null). The answer comes back
 * with the whole chat, which replaces the cached one.
 */
export const useSendChat = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, text }: { id: string | null; text: string }) =>
      vault.chatSend(id, text),
    onSuccess: (chat: Chat) => {
      client.setQueryData(chatKeys.chat(chat.id), chat);
      client.invalidateQueries({ queryKey: chatKeys.list() });
    },
  });
};

export const useDeleteChat = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => vault.chatDelete(id),
    onSuccess: (_, id) => {
      client.removeQueries({ queryKey: chatKeys.chat(id) });
      client.invalidateQueries({ queryKey: chatKeys.list() });
    },
  });
};

/** Copies a chat into the vault as a note in `Chats/`. */
export const useSaveChatAsNote = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => vault.chatSaveNote(id),
    onSuccess: () => client.invalidateQueries({ queryKey: vaultKeys.all }),
  });
};
