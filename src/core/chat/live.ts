import type { QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { vault } from "@/core/platform";
import { VaultError } from "@/core/platform/errors";
import type { Chat, ChatSend } from "@/core/platform/types";
import { chatKeys } from "./queries";

/**
 * Questions on their way and their answers as they stream in. Kept outside
 * React so an answer keeps arriving while you look at another page, and so
 * the chat page and the chat panel show the same one.
 */
export interface LiveAnswer {
  /** The answer so far. */
  answer: string;
  /** How many turns the chat had when this was asked (0 for a new chat). */
  baseTurns: number;
  /** Known once the server has started (a new chat gets its id then). */
  chatId: string | null;
  images: string[];
  key: string;
  question: string;
}

export interface AskHooks {
  /** The answer is in and saved. */
  onDone?: (chat: Chat) => void;
  /** It failed (an error) or was stopped before any answer: nothing was saved. */
  onFail?: (error: Error | null) => void;
}

let lives: LiveAnswer[] = [];
const listeners = new Set<() => void>();

function publish(next: LiveAnswer[]) {
  lives = next;
  for (const listener of listeners) {
    listener();
  }
}

const update = (key: string, change: Partial<LiveAnswer>) =>
  publish(lives.map((l) => (l.key === key ? { ...l, ...change } : l)));
const remove = (key: string) => publish(lives.filter((l) => l.key !== key));

/** How often streamed text is drawn: often enough to read as it comes. */
const FLUSH_MS = 60;

/** Sends `send` and streams its answer into the store; returns its key. */
export function askChat(
  client: QueryClient,
  send: ChatSend,
  baseTurns: number,
  hooks: AskHooks = {}
): string {
  const key = crypto.randomUUID();
  publish([
    ...lives,
    {
      key,
      chatId: send.id,
      question: send.text,
      images: send.images,
      answer: "",
      baseTurns,
    },
  ]);
  let buffered = "";
  let scheduled = false;
  const flush = () => {
    scheduled = false;
    const live = lives.find((l) => l.key === key);
    if (live && buffered) {
      update(key, { answer: live.answer + buffered });
    }
    buffered = "";
  };
  const fail = (error: Error | null) => {
    remove(key);
    hooks.onFail?.(error);
  };
  let finished = false;

  vault
    .chatStream(send, (event) => {
      switch (event.type) {
        case "start":
          update(key, { chatId: event.id });
          break;
        case "delta":
          buffered += event.text;
          if (!scheduled) {
            scheduled = true;
            setTimeout(flush, FLUSH_MS);
          }
          break;
        case "done":
          finished = true;
          client.setQueryData(chatKeys.chat(event.chat.id), event.chat);
          client.invalidateQueries({ queryKey: chatKeys.list() });
          flush();
          hooks.onDone?.(event.chat);
          // The cache draws next tick; the live copy hides itself as soon as
          // the chat has the turns, and goes a moment later.
          setTimeout(() => remove(key), 200);
          break;
        case "stopped":
          finished = true;
          fail(null);
          break;
        case "error":
          finished = true;
          fail(new VaultError(event.error));
          break;
        default:
          break;
      }
    })
    .then(() => {
      if (!finished) {
        fail(new Error("the answer was cut off; try again"));
      }
    })
    .catch((error: unknown) =>
      fail(error instanceof Error ? error : new Error(String(error)))
    );
  return key;
}

/** Cuts chat `id`'s answer short; what came so far is kept. */
export const stopChat = (id: string) => vault.chatStop(id);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The answer streaming in chat `chatId`, or for the send `key` (a new chat
 * before it has an id). Hidden once the saved chat has caught up.
 */
export function useLiveAnswer(
  chatId: string | null,
  key: string | null,
  savedTurns: number
): LiveAnswer | undefined {
  const all = useSyncExternalStore(subscribe, () => lives);
  const live = all.find(
    (l) =>
      (key !== null && l.key === key) ||
      (chatId !== null && l.chatId === chatId)
  );
  return live && savedTurns <= live.baseTurns ? live : undefined;
}
