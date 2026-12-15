import {
  Add01Icon,
  Cancel01Icon,
  Note01Icon,
} from "@hugeicons/core-free-icons";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import type { LiveAnswer } from "@/core/chat/live";
import { askChat, stopChat, useLiveAnswer } from "@/core/chat/live";
import { useChat } from "@/core/chat/queries";
import type { Chat, ChatNote, ChatTurn } from "@/core/platform";
import { vault } from "@/core/platform";
import { cx, Icon } from "@/design";
import { Composer } from "./composer";
import { Answer, Question, Thinking } from "./message";
import { ModelPicker } from "./model-picker";
import { useChatModel } from "./use-chat-model";
import { usePictures } from "./use-pictures";

interface Row {
  images: string[];
  role: ChatTurn["role"];
  text: string;
}

/** The saved turns, plus the question and answer still streaming in. */
function rowsOf(
  chatId: string | null,
  turns: ChatTurn[],
  live: LiveAnswer | undefined
): Row[] {
  const rows: Row[] = turns.map((turn) => ({
    role: turn.role,
    text: turn.text,
    images: chatId
      ? (turn.images ?? []).map((name) => vault.chatImageUrl(chatId, name))
      : [],
  }));
  if (live) {
    rows.push({ role: "user", text: live.question, images: live.images });
    if (live.answer) {
      rows.push({ role: "assistant", text: live.answer, images: [] });
    }
  }
  return rows;
}

function RowView({ row, streaming }: { row: Row; streaming: boolean }) {
  return row.role === "user" ? (
    <Question images={row.images} text={row.text} />
  ) : (
    <Answer streaming={streaming} text={row.text} />
  );
}

/**
 * Follows the conversation down as it grows, unless you've scrolled up to
 * read: then it stays where you are.
 */
function useFollow(size: number) {
  const box = useRef<HTMLDivElement>(null);
  const near = useRef(true);
  useEffect(() => {
    const el = box.current;
    if (el && near.current && size > 0) {
      el.scrollTop = el.scrollHeight;
    }
  }, [size]);
  const onScroll = () => {
    const el = box.current;
    if (el) {
      near.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    }
  };
  return { box, onScroll };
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

/** The note sent along as context, or an offer to send the one open. */
function NoteChip({
  note,
  offer,
  onDrop,
  onUse,
}: {
  note: ChatNote | null;
  offer: ChatNote | null;
  onDrop: () => void;
  onUse: () => void;
}) {
  if (note) {
    return (
      <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full bg-(--soft-aqua) pr-1 pl-2.5 text-xs font-semibold text-(--on-soft-aqua)">
        <Icon icon={Note01Icon} size={13} />
        <span
          className="truncate"
          title="This note goes along with your questions"
        >
          {note.title}
        </span>
        <button
          aria-label="Don't send the note along"
          className="grid size-5 shrink-0 place-items-center rounded-full hover:bg-black/10"
          onClick={onDrop}
          type="button"
        >
          <Icon icon={Cancel01Icon} size={11} />
        </button>
      </span>
    );
  }
  if (!offer) {
    return null;
  }
  return (
    <button
      className="border-line-strong text-muted hover:bg-hover hover:text-text inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium"
      onClick={onUse}
      type="button"
    >
      <Icon icon={Add01Icon} size={13} />
      <span className="truncate">Ask about {offer.title}</span>
    </button>
  );
}

/**
 * The note that goes with the next question: one picked here, else the
 * chat's own, else the one offered (the note open beside the panel).
 */
function useNoteChoice(
  id: string | null,
  chat: Chat | undefined,
  offer: ChatNote | null
) {
  const [choice, setChoice] = useState<{
    chat: string | null;
    note: ChatNote | null;
  } | null>(null);
  const note =
    choice && choice.chat === id ? choice.note : (chat?.note ?? offer);
  return {
    note,
    drop: () => setChoice({ chat: id, note: null }),
    use: () => setChoice({ chat: id, note: offer }),
  };
}

/** A quote for the message box: each line behind `> `, then a blank line. */
const quoted = (text: string) =>
  `${text
    .trim()
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n")}\n\n`;

export interface ChatSessionProps {
  /** Shown above the box for a new, empty chat. */
  empty?: (ask: (text: string) => void) => ReactNode;
  id: string | null;
  /** A note that may go along (the one open beside the panel). */
  offer?: ChatNote | null;
  /** The chat was saved under a (new) id. */
  onSaved: (id: string) => void;
  /** The seed is in the box; clear it so it isn't quoted twice. */
  onSeedUsed?: () => void;
  /** Narrow, for the side panel. */
  panel?: boolean;
  /** Text to quote into the box; a new `n` quotes again. */
  seed?: { n: number; text: string } | null;
}

/** One chat: the conversation, streaming answers, and the message box. */
export function ChatSession({
  empty,
  id,
  offer = null,
  onSaved,
  onSeedUsed,
  panel = false,
  seed,
}: ChatSessionProps) {
  const client = useQueryClient();
  const chat = useChat(id);
  const model = useChatModel(id, chat.data);
  const tray = usePictures();
  const noteChoice = useNoteChoice(id, chat.data, offer);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const saved = chat.data?.turns ?? [];
  const live = useLiveAnswer(id, sending, saved.length);
  const rows = rowsOf(id, saved, live);
  const follow = useFollow(rows.length + (live?.answer.length ?? 0));

  const seedN = seed?.n;
  const seedText = seed?.text ?? "";
  const seedUsed = useRef(onSeedUsed);
  seedUsed.current = onSeedUsed;
  // Each seed once, even when effects run twice (React's development mode).
  const applied = useRef<number | null>(null);
  useEffect(() => {
    if (seedN !== undefined && seedText && applied.current !== seedN) {
      applied.current = seedN;
      setDraft((old) => old + quoted(seedText));
      seedUsed.current?.();
    }
  }, [seedN, seedText]);

  const blocked =
    tray.pictures.length > 0 && !model.takesPictures
      ? "This model doesn't take pictures"
      : null;

  const ask = (text: string) => {
    const message = text.trim();
    if (live || (!message && tray.pictures.length === 0)) {
      return;
    }
    const images = tray.take();
    setDraft("");
    setFailure(null);
    const note = noteChoice.note?.path ?? null;
    const key = askChat(
      client,
      { id, text: message, images, model: model.value, note },
      saved.length,
      {
        onDone: (answered) => {
          setSending(null);
          if (answered.id !== id) {
            onSaved(answered.id);
          }
        },
        // Nothing was saved: put the question back to try again.
        onFail: (problem) => {
          setSending(null);
          setDraft((old) => old || message);
          tray.restore(images);
          setFailure(problem?.message ?? null);
        },
      }
    );
    setSending(key);
  };

  const error = tray.error ?? failure;
  const pad = panel ? "px-4" : "px-10";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className={cx("min-h-0 flex-1 overflow-y-auto pt-6 pb-4", pad)}
        onScroll={follow.onScroll}
        ref={follow.box}
      >
        <div
          className={cx(
            "mx-auto flex flex-col gap-6",
            panel ? "" : "max-w-[760px]"
          )}
        >
          {id === null && rows.length === 0 && empty ? empty(ask) : null}
          {chat.error ? (
            <p className="text-coral text-sm" role="alert">
              {chat.error.message}
            </p>
          ) : null}
          {rows.map((row, i) => (
            <RowView
              // Turns are only ever added at the end, so the index is stable.
              // biome-ignore lint/suspicious/noArrayIndexKey: append-only list
              key={i}
              row={row}
              streaming={live !== undefined && i === rows.length - 1}
            />
          ))}
          {live && !live.answer ? <Thinking /> : null}
        </div>
      </div>
      <div className={cx("shrink-0 pb-4", pad)}>
        <div className={cx("mx-auto", panel ? "" : "max-w-[760px]")}>
          {model.ready ? null : <NotReady />}
          {error ? (
            <p className="text-coral mb-2 text-xs" role="alert">
              {error}
            </p>
          ) : null}
          {noteChoice.note || offer ? (
            <div className="mb-2 flex">
              <NoteChip
                note={noteChoice.note}
                offer={offer}
                onDrop={noteChoice.drop}
                onUse={noteChoice.use}
              />
            </div>
          ) : null}
          <Composer
            below={
              <ModelPicker
                loading={model.loading}
                models={model.models}
                onChange={model.pick}
                provider={model.provider}
                settingsModel={model.settingsModel}
                value={model.value}
              />
            }
            blocked={blocked}
            busy={live !== undefined}
            disabled={!model.ready}
            onAddFiles={(files) => {
              tray.add(files).catch(() => undefined);
            }}
            onChange={setDraft}
            onRemovePicture={tray.remove}
            onSend={() => ask(draft)}
            onStop={() => {
              if (live?.chatId) {
                stopChat(live.chatId).catch(() => undefined);
              }
            }}
            pictures={tray.pictures}
            value={draft}
          />
        </div>
      </div>
    </div>
  );
}
