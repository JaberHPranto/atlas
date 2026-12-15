import type { Chat, ChatSummary } from "./bindings";

const LEADING_MARKS = /^[#>*\- ]+/u;

/** A stand-in answer for `pnpm dev`: Markdown with the usual pieces, so the chat view can be styled. */
export function mockAnswer(question: string): string {
  return [
    `Short answer: here's how I'd think about **${question.slice(0, 80)}**.`,
    "",
    "1. Start from what the thing has to guarantee.",
    "2. Pick the simplest structure that keeps that guarantee.",
    "3. Only then worry about speed.",
    "",
    "```ts",
    "const cache = new Map<string, number>();",
    'cache.set("hits", (cache.get("hits") ?? 0) + 1);',
    "```",
    "",
    "| Option | Cost | When |",
    "| --- | --- | --- |",
    "| In memory | Low | One server |",
    "| Redis | Medium | Many servers |",
    "",
    "> This is the browser mock; the real app asks your AI provider.",
  ].join("\n");
}

/** Mirrors `title_from` in Rust closely enough for the mock. */
export function mockTitle(message: string): string {
  const line =
    message
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean)
      ?.replace(LEADING_MARKS, "") ?? "New chat";
  return line.length <= 60 ? line : `${line.slice(0, 59).trimEnd()}…`;
}

export const summaryOf = (chat: Chat): ChatSummary => ({
  id: chat.id,
  title: chat.title,
  updatedAt: chat.updatedAt,
});

/** One chat to start with, so the list isn't empty. */
export function seedChats(now: number): Chat[] {
  return [
    {
      id: "18c0ffee-0001",
      title: "Why does Raft need a leader?",
      updatedAt: now - 3 * 3600,
      model: null,
      note: null,
      turns: [
        { role: "user", text: "Why does Raft need a leader?", images: [] },
        {
          role: "assistant",
          text: "Short answer: a single leader makes agreeing on the **order** of log entries simple.\n\n- Clients send writes to the leader.\n- The leader appends, replicates, and commits once a majority has the entry.\n- If it fails, followers time out and elect a new one.",
          images: [],
        },
      ],
    },
  ];
}
