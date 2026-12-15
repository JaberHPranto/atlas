import {
  ArrowExpand01Icon,
  Cancel01Icon,
  Clock01Icon,
  PlusSignIcon,
} from "@hugeicons/core-free-icons";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useChat, useChats } from "@/core/chat/queries";
import type { ChatNote } from "@/core/platform";
import { onChatRequest } from "@/core/ui/requests";
import { shortAgo } from "@/core/vault/format";
import { cx, IconButton, Kbd } from "@/design";
import { ChatSession } from "./chat-session";

const MD_EXT = /\.md$/u;

/** "System Design/Rate limiter.md" → "Rate limiter". */
const titleOf = (path: string) =>
  (path.split("/").at(-1) ?? path).replace(MD_EXT, "");

/** The note open on the page, if any: what the panel offers as context. */
function useOpenNote(): ChatNote | null {
  const path = useRouterState({
    select: (s) =>
      s.matches.find((m) => m.routeId === "/note/$")?.params._splat,
  });
  return path ? { path, title: titleOf(path) } : null;
}

/** Recent chats inside the panel, to pick up an older one. */
function History({ onPick }: { onPick: (id: string) => void }) {
  const chats = useChats();
  const list = chats.data ?? [];
  return (
    <nav
      aria-label="Recent chats"
      className="border-line max-h-64 overflow-y-auto border-b px-2 py-2"
    >
      {list.length === 0 ? (
        <p className="text-faint px-2.5 py-1.5 text-xs">No chats yet.</p>
      ) : null}
      {list.slice(0, 30).map((chat) => (
        <button
          className="text-muted hover:bg-raised hover:text-text flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13px] font-medium"
          key={chat.id}
          onClick={() => onPick(chat.id)}
          type="button"
        >
          <span className="min-w-0 flex-1 truncate">{chat.title}</span>
          <span className="text-faint shrink-0 font-mono text-[11px]">
            {shortAgo(chat.updatedAt)}
          </span>
        </button>
      ))}
    </nav>
  );
}

/** A new chat in the panel: what it's for, briefly. */
function PanelWelcome({ offer }: { offer: ChatNote | null }) {
  return (
    <div className="pt-6">
      <p className="font-display text-[19px] font-semibold tracking-[-0.015em]">
        Ask anything
      </p>
      <p className="text-muted mt-1 text-[13px] leading-5">
        {offer
          ? "This note goes along so the answer can use it. Take it off below for a plain question."
          : "A plain chat with your AI model."}{" "}
        Select text in a note and press Ask to quote it here.
      </p>
    </div>
  );
}

/**
 * The chat beside your work: slides in over the page (Alt+C, the chat
 * button on a note, or Ask on a selection) and offers the open note as
 * context. Hidden on the chat page itself.
 */
export function ChatPanel() {
  const navigate = useNavigate();
  const offer = useOpenNote();
  const onChatPage = useRouterState({
    select: (s) => s.location.pathname.startsWith("/chat"),
  });
  const [open, setOpen] = useState(false);
  const [chatId, setChatId] = useState<string | null>(null);
  const [history, setHistory] = useState(false);
  const [seed, setSeed] = useState<{ n: number; text: string } | null>(null);
  const chat = useChat(chatId);

  useEffect(
    () =>
      onChatRequest((request) => {
        setOpen(true);
        const { quote } = request;
        if (quote) {
          setSeed((old) => ({ n: (old?.n ?? 0) + 1, text: quote }));
        }
      }),
    []
  );

  // Alt+C opens and closes it from anywhere; Escape closes it from inside.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const plainAlt =
        event.altKey && !(event.ctrlKey || event.metaKey || event.shiftKey);
      if (plainAlt && event.code === "KeyC") {
        event.preventDefault();
        setOpen((o) => !o);
      } else if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        document.activeElement?.closest("[data-chat-panel]")
      ) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const shown = open && !onChatPage;
  // Tells the page to make room (see global.css).
  useEffect(() => {
    document.documentElement.toggleAttribute("data-chat-panel", shown);
    return () => document.documentElement.removeAttribute("data-chat-panel");
  }, [shown]);

  if (!shown) {
    return null;
  }

  const pick = (id: string | null) => {
    setChatId(id);
    setHistory(false);
  };

  return (
    <aside
      aria-label="AI chat"
      className="border-line-strong bg-panel shadow-pop fixed top-2 right-2 bottom-2 z-40 flex w-[min(440px,calc(100vw-16px))] flex-col overflow-hidden rounded-[18px] border"
      data-chat-panel
    >
      <header className="border-line flex h-14 shrink-0 items-center gap-1 border-b pr-2 pl-4">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">
          {chat.data?.title ?? "New chat"}
        </span>
        <IconButton
          className={cx(history && "bg-hover text-text")}
          icon={Clock01Icon}
          label="Recent chats"
          onClick={() => setHistory((h) => !h)}
        />
        <IconButton
          icon={PlusSignIcon}
          label="New chat"
          onClick={() => pick(null)}
        />
        <IconButton
          icon={ArrowExpand01Icon}
          label="Open on the chat page"
          onClick={() =>
            chatId
              ? navigate({ to: "/chat/$id", params: { id: chatId } })
              : navigate({ to: "/chat" })
          }
        />
        <IconButton
          icon={Cancel01Icon}
          label="Close (Alt C)"
          onClick={() => setOpen(false)}
        />
      </header>
      {history ? <History onPick={pick} /> : null}
      <ChatSession
        empty={() => <PanelWelcome offer={offer} />}
        id={chatId}
        key={chatId ?? "new"}
        offer={offer}
        onSaved={setChatId}
        onSeedUsed={() => setSeed(null)}
        panel
        seed={seed}
      />
      <p className="text-faint shrink-0 pb-2 text-center text-[11px]">
        <Kbd>Alt C</Kbd> to open or close
      </p>
    </aside>
  );
}
