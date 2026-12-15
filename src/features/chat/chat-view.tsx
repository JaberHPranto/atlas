import { Delete02Icon, NoteAddIcon } from "@hugeicons/core-free-icons";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useAiStatus } from "@/core/ai/queries";
import {
  useChat,
  useDeleteChat,
  useSaveChatAsNote,
  useSendChat,
} from "@/core/chat/queries";
import type { ChatTurn } from "@/core/platform";
import type { Tone } from "@/design";
import { Button, ConfirmDialog, IconButton, IndexCard } from "@/design";
import { ChatList } from "./chat-list";
import { Composer } from "./composer";
import { Message, Thinking } from "./message";

const STARTERS: { tone: Tone; text: string }[] = [
  { tone: "aqua", text: "Explain consistent hashing like I'm new to it" },
  { tone: "mint", text: "When should I pick SQL over a document store?" },
  {
    tone: "coral",
    text: "What does idempotent mean for an API, with an example?",
  },
];

/** A new chat: a line of welcome and a few questions to start from. */
function Welcome({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="pt-[12vh]">
      <h1 className="font-display text-[32px] leading-10 font-semibold tracking-[-0.03em]">
        Ask anything
      </h1>
      <p className="text-muted mt-1 text-sm">
        A plain chat with your AI model. Your notes aren't sent along.
      </p>
      <div className="mt-7 grid grid-cols-3 gap-3">
        {STARTERS.map((s) => (
          <button
            className="text-left transition-transform duration-(--dur) hover:-translate-y-0.5"
            key={s.text}
            onClick={() => onPick(s.text)}
            type="button"
          >
            <IndexCard
              className="h-full px-3.5 pt-5 pb-3.5 text-[13px] leading-[22px] font-medium"
              tone={s.tone}
            >
              {s.text}
            </IndexCard>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Says why sending can't work yet, with the way to fix it. */
function NotReady() {
  return (
    <p className="text-muted mb-2 text-center text-xs">
      AI isn't set up yet.{" "}
      <Link className="text-aqua underline underline-offset-2" to="/settings">
        Choose a provider in Settings
      </Link>
    </p>
  );
}

interface HeaderProps {
  id: string | null;
  title: string;
}

/** The chat's title, with Save as note and Delete for a saved chat. */
function Header({ id, title }: HeaderProps) {
  const navigate = useNavigate();
  const save = useSaveChatAsNote();
  const remove = useDeleteChat();
  const [confirming, setConfirming] = useState(false);
  const saved = save.data && save.variables === id ? save.data : null;

  return (
    <header className="border-line flex h-16 shrink-0 items-center gap-3 border-b pr-4 pl-6">
      <span className="min-w-0 flex-1 truncate text-sm font-semibold">
        {title}
      </span>
      {save.error ? (
        <span className="text-coral text-xs" role="alert">
          {save.error.message}
        </span>
      ) : null}
      {id && saved ? (
        <Link
          className="text-aqua text-xs font-semibold underline underline-offset-2"
          params={{ _splat: saved.path }}
          to="/note/$"
        >
          Saved to {saved.folder}, open note
        </Link>
      ) : null}
      {id && !saved ? (
        <Button
          disabled={save.isPending}
          icon={NoteAddIcon}
          onClick={() => save.mutate(id)}
          size="sm"
          variant="ghost"
        >
          Save as note
        </Button>
      ) : null}
      {id ? (
        <IconButton
          icon={Delete02Icon}
          label="Delete chat"
          onClick={() => setConfirming(true)}
        />
      ) : null}
      <ConfirmDialog
        confirmLabel="Delete"
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          if (id) {
            remove.mutate(id, { onSuccess: () => navigate({ to: "/chat" }) });
          }
        }}
        open={confirming}
        title="Delete this chat?"
      >
        It's removed from Atlas for good. A copy you saved as a note stays.
      </ConfirmDialog>
    </header>
  );
}

/** Keeps the newest message in view as the chat grows. */
function useStickToBottom(count: number) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (count > 0) {
      end.current?.scrollIntoView({ block: "end" });
    }
  }, [count]);
  return end;
}

/**
 * A plain AI chat for asking and explaining things. `id` null is a new chat;
 * its first answer gives it an id and a place in the list.
 */
export function ChatView({ id }: { id: string | null }) {
  const navigate = useNavigate();
  const status = useAiStatus();
  const chat = useChat(id);
  const send = useSendChat();
  const [draft, setDraft] = useState("");
  // The question on its way, shown until the answer replaces the chat.
  const [asking, setAsking] = useState<string | null>(null);

  const turns: ChatTurn[] = chat.data?.turns ?? [];
  const shown: ChatTurn[] = asking
    ? [...turns, { role: "user", text: asking }]
    : turns;
  const end = useStickToBottom(shown.length);
  const ready = status.data?.ready ?? true;

  const submit = (text: string) => {
    const message = text.trim();
    if (!message || send.isPending) {
      return;
    }
    setAsking(message);
    setDraft("");
    send.mutate(
      { id, text: message },
      {
        onSuccess: (answered) => {
          setAsking(null);
          if (answered.id !== id) {
            navigate({
              to: "/chat/$id",
              params: { id: answered.id },
              replace: true,
            });
          }
        },
        // Nothing was saved: put the question back to try again.
        onError: () => {
          setAsking(null);
          setDraft(message);
        },
      }
    );
  };

  const title = chat.data?.title ?? (id ? "" : "New chat");

  return (
    <div className="flex h-full">
      <ChatList activeId={id} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header id={id} title={title} />
        <div className="min-h-0 flex-1 overflow-y-auto px-10 pt-8 pb-6">
          <div className="mx-auto flex max-w-[760px] flex-col gap-6">
            {id === null && shown.length === 0 ? (
              <Welcome onPick={submit} />
            ) : null}
            {chat.error ? (
              <p className="text-coral text-sm" role="alert">
                {chat.error.message}
              </p>
            ) : null}
            {shown.map((turn, i) => (
              // Turns are only ever added at the end, so the index is stable.
              // biome-ignore lint/suspicious/noArrayIndexKey: append-only list
              <Message key={i} turn={turn} />
            ))}
            {send.isPending ? <Thinking /> : null}
            <div ref={end} />
          </div>
        </div>
        <div className="shrink-0 px-10 pb-6">
          <div className="mx-auto max-w-[760px]">
            {ready ? null : <NotReady />}
            {send.error && !send.isPending ? (
              <p className="text-coral mb-2 text-xs" role="alert">
                {send.error.message}
              </p>
            ) : null}
            <Composer
              busy={send.isPending}
              disabled={!ready}
              onChange={setDraft}
              onSend={() => submit(draft)}
              value={draft}
            />
            <p className="text-faint mt-2 text-center text-[11px]">
              Enter to send, Shift+Enter for a new line
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
