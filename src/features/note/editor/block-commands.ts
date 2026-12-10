import {
  CanvasIcon,
  CheckListIcon,
  CodeIcon,
  FlowchartIcon,
  Heading01Icon,
  Heading02Icon,
  Heading03Icon,
  LeftToRightListBulletIcon,
  LeftToRightListNumberIcon,
  MinusSignIcon,
  QuoteDownIcon,
  SmileIcon,
  Table01Icon,
  TextIcon,
} from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import type { ChainedCommands, Editor, Range } from "@tiptap/core";
import { DIAGRAM_STARTER } from "./extensions/code-block";
import { startNoteBoard } from "./extensions/note-board";

export interface BlockCommand {
  /** Applies the block type to the current selection, after `chain` deleted the typed "/query". */
  apply: (chain: ChainedCommands) => ChainedCommands;
  description: string;
  /** Markdown shortcut shown as a hint. */
  hint?: string;
  icon: IconSvgElement;
  id: string;
  /** Blocks that "Turn into" can't produce (they insert something instead). */
  insertOnly?: boolean;
  /** Extra words the slash menu matches on. */
  keywords: string[];
  title: string;
}

/** Every block type the slash menu and "Turn into" offer, in menu order. */
export const BLOCK_COMMANDS: BlockCommand[] = [
  {
    id: "text",
    title: "Text",
    description: "Plain writing",
    icon: TextIcon,
    keywords: ["paragraph", "p", "plain"],
    apply: (c) => c.setParagraph(),
  },
  {
    id: "h1",
    title: "Heading 1",
    description: "Big section heading",
    icon: Heading01Icon,
    keywords: ["title", "h1", "big"],
    hint: "#",
    apply: (c) => c.setHeading({ level: 1 }),
  },
  {
    id: "h2",
    title: "Heading 2",
    description: "Medium section heading",
    icon: Heading02Icon,
    keywords: ["subtitle", "h2"],
    hint: "##",
    apply: (c) => c.setHeading({ level: 2 }),
  },
  {
    id: "h3",
    title: "Heading 3",
    description: "Small section heading",
    icon: Heading03Icon,
    keywords: ["h3"],
    hint: "###",
    apply: (c) => c.setHeading({ level: 3 }),
  },
  {
    id: "bullet",
    title: "Bulleted list",
    description: "A simple list",
    icon: LeftToRightListBulletIcon,
    keywords: ["ul", "unordered", "points"],
    hint: "-",
    apply: (c) => c.toggleBulletList(),
  },
  {
    id: "numbered",
    title: "Numbered list",
    description: "A list with numbers",
    icon: LeftToRightListNumberIcon,
    keywords: ["ol", "ordered", "steps"],
    hint: "1.",
    apply: (c) => c.toggleOrderedList(),
  },
  {
    id: "todo",
    title: "To-do list",
    description: "Track tasks with checkboxes",
    icon: CheckListIcon,
    keywords: ["task", "checkbox", "check"],
    hint: "[]",
    apply: (c) => c.toggleTaskList(),
  },
  {
    id: "quote",
    title: "Quote",
    description: "Capture a quote",
    icon: QuoteDownIcon,
    keywords: ["blockquote", "citation"],
    hint: ">",
    apply: (c) => c.toggleBlockquote(),
  },
  {
    id: "code",
    title: "Code",
    description: "Code with syntax highlighting",
    icon: CodeIcon,
    keywords: ["snippet", "pre", "codeblock"],
    hint: "```",
    apply: (c) => c.toggleCodeBlock(),
  },
  {
    id: "table",
    title: "Table",
    description: "Rows and columns, saved as a Markdown table",
    icon: Table01Icon,
    keywords: ["grid", "columns", "rows", "compare"],
    apply: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
    insertOnly: true,
  },
  {
    id: "diagram",
    title: "Diagram",
    description: "A Mermaid diagram: flowchart, sequence, class…",
    icon: FlowchartIcon,
    keywords: ["mermaid", "flowchart", "sequence", "chart", "graph"],
    apply: (c) =>
      c.insertContent({
        type: "codeBlock",
        attrs: { language: "mermaid" },
        content: [{ type: "text", text: DIAGRAM_STARTER }],
      }),
    insertOnly: true,
  },
  {
    id: "board",
    title: "Board",
    description: "Sketch on a whiteboard, shown here as a picture",
    icon: CanvasIcon,
    keywords: ["whiteboard", "draw", "sketch", "diagram", "excalidraw"],
    apply: (c) =>
      c.command(({ editor }) => {
        startNoteBoard(editor).catch(() => undefined);
        return true;
      }),
    insertOnly: true,
  },
  {
    id: "divider",
    title: "Divider",
    description: "Separate sections",
    icon: MinusSignIcon,
    keywords: ["hr", "line", "separator", "rule"],
    hint: "---",
    apply: (c) => c.setHorizontalRule(),
    insertOnly: true,
  },
  {
    id: "emoji",
    title: "Emoji",
    description: "Search and insert an emoji",
    icon: SmileIcon,
    keywords: ["emoticon", "smiley", "icon"],
    hint: ":",
    apply: (c) => c.insertContent(":"),
    insertOnly: true,
  },
];

/** Case-insensitive match on title, id and keywords; prefix matches rank first. */
export function filterCommands(
  query: string,
  commands = BLOCK_COMMANDS
): BlockCommand[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return commands;
  }
  const scored = commands
    .map((cmd) => {
      const words = [cmd.title.toLowerCase(), cmd.id, ...cmd.keywords];
      if (words.some((w) => w.startsWith(q))) {
        return { cmd, score: 0 };
      }
      if (words.some((w) => w.includes(q))) {
        return { cmd, score: 1 };
      }
      return null;
    })
    .filter((x): x is { cmd: BlockCommand; score: number } => x !== null);
  return scored.sort((a, b) => a.score - b.score).map((x) => x.cmd);
}

/** Runs a command where the user typed "/query", removing that text first. */
export function runFromSlash(editor: Editor, range: Range, cmd: BlockCommand) {
  cmd.apply(editor.chain().focus().deleteRange(range)).run();
}
