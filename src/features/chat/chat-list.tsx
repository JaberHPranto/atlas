import { PlusSignIcon } from "@hugeicons/core-free-icons";
import { Link } from "@tanstack/react-router";
import { useChats } from "@/core/chat/queries";
import { shortAgo } from "@/core/vault/format";
import { cx, Icon } from "@/design";

/** The chats down the left: a New chat button, then the newest first. */
export function ChatList({ activeId }: { activeId: string | null }) {
  const chats = useChats();
  const list = chats.data ?? [];
  return (
    <aside className="border-line flex w-[248px] shrink-0 flex-col border-r">
      <div className="p-3">
        <Link
          className={cx(
            "border-line-strong flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13px] font-semibold",
            activeId === null
              ? "bg-hover text-text"
              : "text-muted hover:bg-hover hover:text-text"
          )}
          to="/chat"
        >
          <Icon icon={PlusSignIcon} size={15} />
          New chat
        </Link>
      </div>
      <nav
        aria-label="Chats"
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-3"
      >
        {list.length === 0 && !chats.isPending ? (
          <p className="text-faint px-2.5 py-2 text-xs">
            Your chats will show up here.
          </p>
        ) : null}
        {list.map((chat) => (
          <Link
            className={cx(
              "flex h-9 items-center gap-2 rounded-[10px] px-2.5 text-[13px]",
              chat.id === activeId
                ? "bg-raised text-text font-semibold"
                : "text-muted hover:bg-raised hover:text-text font-medium"
            )}
            key={chat.id}
            params={{ id: chat.id }}
            title={chat.title}
            to="/chat/$id"
          >
            <span className="min-w-0 flex-1 truncate">{chat.title}</span>
            <span className="text-faint shrink-0 font-mono text-[11px]">
              {shortAgo(chat.updatedAt)}
            </span>
          </Link>
        ))}
      </nav>
    </aside>
  );
}
