import {
  CodeIcon,
  HighlighterIcon,
  Link01Icon,
  TextBoldIcon,
  TextItalicIcon,
  TextStrikethroughIcon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { useEditorState } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { useEffect, useState } from "react";
import { cx, Icon } from "@/design";
import { HIGHLIGHT_TONES } from "./extensions/highlight";
import { normalizeLink } from "./link";

interface ToolProps {
  active: boolean;
  icon: IconSvgElement;
  label: string;
  onClick: () => void;
}

function Tool({ icon, label, active, onClick }: ToolProps) {
  return (
    <button
      aria-label={label}
      aria-pressed={active}
      className={cx(
        "grid size-8 place-items-center rounded-lg",
        active
          ? "bg-(--soft-aqua) text-(--on-soft-aqua)"
          : "text-muted hover:bg-hover hover:text-text"
      )}
      onClick={onClick}
      onMouseDown={(e) => e.preventDefault()}
      title={label}
      type="button"
    >
      <Icon icon={icon} size={16} />
    </button>
  );
}

const HEADINGS = [
  { label: "Text", level: 0 },
  { label: "H1", level: 1 },
  { label: "H2", level: 2 },
  { label: "H3", level: 3 },
] as const;

/** Formatting toolbar over selected text: block type, marks and links. */
export function BubbleToolbar({ editor }: { editor: Editor }) {
  const [linkDraft, setLinkDraft] = useState<string | null>(null);
  const [linkError, setLinkError] = useState(false);
  const [picking, setPicking] = useState(false);

  // Closing the toolbar (an empty selection) also closes the colour row.
  useEffect(() => {
    const reset = () => {
      if (editor.state.selection.empty) {
        setPicking(false);
      }
    };
    editor.on("selectionUpdate", reset);
    return () => {
      editor.off("selectionUpdate", reset);
    };
  }, [editor]);

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      highlight: e.isActive("highlight"),
      tone: (e.getAttributes("highlight").tone as string | null) ?? "butter",
      link: e.isActive("link"),
      href: (e.getAttributes("link").href as string | undefined) ?? "",
      level:
        ([1, 2, 3] as const).find((l) => e.isActive("heading", { level: l })) ??
        0,
    }),
  });

  const chain = () => editor.chain().focus();

  const applyLink = () => {
    if (linkDraft === null) {
      return;
    }
    if (!linkDraft.trim()) {
      chain().extendMarkRange("link").unsetLink().run();
      setLinkDraft(null);
      return;
    }
    const href = normalizeLink(linkDraft);
    if (!href) {
      setLinkError(true);
      return;
    }
    chain().extendMarkRange("link").setLink({ href }).run();
    setLinkDraft(null);
  };

  return (
    <BubbleMenu
      editor={editor}
      options={{ placement: "top", offset: 10 }}
      shouldShow={({ editor: e, state: s }) =>
        !(
          s.selection.empty ||
          s.selection instanceof NodeSelection ||
          e.isActive("codeBlock")
        )
      }
    >
      <div className="border-line-strong bg-glass shadow-pop flex items-center gap-0.5 rounded-[14px] border p-1 backdrop-blur-xl">
        {picking ? (
          <fieldset
            aria-label="Highlight colour"
            className="m-0 flex items-center gap-1 border-0 p-0 px-1"
          >
            {HIGHLIGHT_TONES.map((tone) => (
              <button
                aria-label={`${tone} highlight`}
                aria-pressed={state.highlight && state.tone === tone}
                className={cx(
                  "grid size-8 place-items-center rounded-lg hover:bg-hover",
                  state.highlight && state.tone === tone && "bg-hover"
                )}
                key={tone}
                onClick={() => {
                  chain()
                    .setMark("highlight", {
                      tone: tone === "butter" ? null : tone,
                    })
                    .run();
                  setPicking(false);
                }}
                onMouseDown={(e) => e.preventDefault()}
                title={tone}
                type="button"
              >
                <span
                  className="size-4 rounded-full"
                  style={{ background: `var(--${tone})` }}
                />
              </button>
            ))}
            {state.highlight ? (
              <button
                className="text-muted hover:bg-hover hover:text-text h-8 rounded-lg px-2 text-xs font-medium"
                onClick={() => {
                  chain().unsetHighlight().run();
                  setPicking(false);
                }}
                onMouseDown={(e) => e.preventDefault()}
                type="button"
              >
                Remove
              </button>
            ) : null}
          </fieldset>
        ) : null}
        {!picking && linkDraft === null ? (
          <>
            {HEADINGS.map(({ label, level }) => (
              <button
                aria-pressed={state.level === level}
                className={cx(
                  "h-8 rounded-lg px-2 font-semibold text-xs",
                  state.level === level
                    ? "bg-hover text-text"
                    : "text-muted hover:bg-hover hover:text-text"
                )}
                key={label}
                onClick={() =>
                  level === 0
                    ? chain().setParagraph().run()
                    : chain().setHeading({ level }).run()
                }
                onMouseDown={(e) => e.preventDefault()}
                type="button"
              >
                {label}
              </button>
            ))}
            <span className="bg-line-strong mx-1 h-5 w-px" />
            <Tool
              active={state.bold}
              icon={TextBoldIcon}
              label="Bold (Ctrl+B)"
              onClick={() => chain().toggleBold().run()}
            />
            <Tool
              active={state.italic}
              icon={TextItalicIcon}
              label="Italic (Ctrl+I)"
              onClick={() => chain().toggleItalic().run()}
            />
            <Tool
              active={state.strike}
              icon={TextStrikethroughIcon}
              label="Strikethrough (Ctrl+Shift+S)"
              onClick={() => chain().toggleStrike().run()}
            />
            <Tool
              active={state.code}
              icon={CodeIcon}
              label="Inline code (Ctrl+E)"
              onClick={() => chain().toggleCode().run()}
            />
            <Tool
              active={state.highlight}
              icon={HighlighterIcon}
              label="Highlight (Ctrl+Shift+H)"
              onClick={() => setPicking(true)}
            />
            <Tool
              active={state.link}
              icon={Link01Icon}
              label="Link"
              onClick={() => {
                setLinkError(false);
                setLinkDraft(state.href);
              }}
            />
          </>
        ) : null}
        {!picking && linkDraft !== null ? (
          <form
            className="flex items-center gap-1.5 px-1"
            onSubmit={(e) => {
              e.preventDefault();
              applyLink();
            }}
          >
            <Icon className="text-muted" icon={Link01Icon} size={15} />
            <input
              aria-invalid={linkError}
              aria-label="Link address"
              autoFocus
              className={cx(
                "h-8 w-[240px] rounded-lg border bg-window px-2 text-[13px] text-text outline-none",
                linkError
                  ? "border-coral"
                  : "border-line-strong focus:border-aqua"
              )}
              onChange={(e) => {
                setLinkDraft(e.target.value);
                setLinkError(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setLinkDraft(null);
                  editor.commands.focus();
                }
              }}
              placeholder="Paste a link, empty to remove"
              value={linkDraft}
            />
            <button
              className="bg-aqua text-ink h-8 rounded-lg px-3 text-xs font-semibold"
              type="submit"
            >
              Apply
            </button>
          </form>
        ) : null}
      </div>
    </BubbleMenu>
  );
}
