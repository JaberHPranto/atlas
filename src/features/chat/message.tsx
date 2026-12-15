import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { useState } from "react";
import { Icon, MarkdownView } from "@/design";

/** Your message: a soft bubble on the right, as typed, with its pictures above. */
export function Question({ text, images }: { text: string; images: string[] }) {
  return (
    <div className="flex flex-col items-end gap-2">
      {images.length > 0 ? (
        <div className="flex max-w-[80%] flex-wrap justify-end gap-2">
          {images.map((src, i) => (
            <a href={src} key={src} rel="noopener noreferrer" target="_blank">
              <img
                alt={`Attachment ${i + 1}`}
                className="border-line h-auto max-h-56 w-auto max-w-[280px] rounded-2xl border object-cover"
                height={224}
                src={src}
                width={280}
              />
            </a>
          ))}
        </div>
      ) : null}
      {text ? (
        <div className="bg-raised max-w-[80%] rounded-[18px] rounded-br-md px-4 py-2.5 text-[15px] leading-6 break-words whitespace-pre-wrap">
          {text}
        </div>
      ) : null}
    </div>
  );
}

/** The model's answer: Markdown across the column, with a copy button once it's in. */
export function Answer({
  text,
  streaming = false,
}: {
  text: string;
  streaming?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="group">
      <MarkdownView markdown={text} />
      {streaming ? null : (
        <div className="mt-1.5 flex h-7 items-center opacity-0 transition-opacity duration-(--dur) group-hover:opacity-100 focus-within:opacity-100">
          <button
            aria-label={copied ? "Copied" : "Copy answer"}
            className="text-faint hover:bg-hover hover:text-text flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs font-medium"
            onClick={() => {
              navigator.clipboard.writeText(text).then(
                () => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                },
                () => undefined
              );
            }}
            type="button"
          >
            <Icon icon={copied ? Tick02Icon : Copy01Icon} size={14} />
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}
    </div>
  );
}

/** Three dots while the model writes; still for people who prefer less motion. */
export function Thinking() {
  return (
    <div
      aria-label="Thinking"
      className="flex h-8 items-center gap-1.5"
      role="status"
    >
      {[0, 1, 2].map((i) => (
        <span
          className="bg-faint size-1.5 rounded-full motion-safe:animate-pulse"
          key={i}
          style={{ animationDelay: `${i * 180}ms` }}
        />
      ))}
    </div>
  );
}
