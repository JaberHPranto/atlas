/**
 * Wireframe shapes for the board's Library panel: the pieces of an interface
 * sketch (buttons, fields, cards, a phone, a browser window…). Drag one onto
 * the board; each comes in as one group.
 */
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import type { LibraryItems } from "@excalidraw/excalidraw/types";

type Skeleton = ExcalidrawElementSkeleton;

const INK = "#1e1e1e";
const MUTED = "#868e96";
const SHADE = "#e9ecef";
const ACCENT = "#a5d8ff";

const base = { strokeColor: INK, strokeWidth: 1, roughness: 1 } as const;

function box(
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Partial<Record<string, unknown>> = {}
): Skeleton {
  return {
    ...base,
    type: "rectangle",
    x,
    y,
    width,
    height,
    roundness: { type: 3 },
    ...extra,
  } as Skeleton;
}

function round(
  x: number,
  y: number,
  width: number,
  height: number,
  fill?: string
): Skeleton {
  return {
    ...base,
    type: "ellipse",
    x,
    y,
    width,
    height,
    ...(fill ? { backgroundColor: fill, fillStyle: "solid" } : {}),
  } as Skeleton;
}

function words(
  x: number,
  y: number,
  text: string,
  size = 16,
  color = INK
): Skeleton {
  return {
    type: "text",
    x,
    y,
    text,
    fontSize: size,
    strokeColor: color,
  } as Skeleton;
}

/** A horizontal stroke `length` long, e.g. a line of body text. */
function stroke(x: number, y: number, length: number, color = MUTED): Skeleton {
  return {
    ...base,
    type: "line",
    x,
    y,
    strokeColor: color,
    points: [
      [0, 0],
      [length, 0],
    ],
  } as Skeleton;
}

function button(
  x: number,
  y: number,
  label: string,
  primary = false
): Skeleton {
  return box(x, y, 120, 40, {
    label: { text: label, fontSize: 16 },
    ...(primary ? { backgroundColor: ACCENT, fillStyle: "solid" } : {}),
  });
}

const SHAPES: [string, Skeleton[]][] = [
  ["Button", [button(0, 0, "Button", true)]],
  ["Secondary button", [button(0, 0, "Cancel")]],
  [
    "Text field",
    [
      words(0, 0, "Label", 14, MUTED),
      box(0, 24, 240, 40),
      words(12, 34, "Placeholder", 16, MUTED),
    ],
  ],
  [
    "Checkbox",
    [box(0, 2, 20, 20, { roundness: null }), words(32, 0, "Remember me", 16)],
  ],
  [
    "Toggle",
    [
      box(0, 0, 48, 26, { backgroundColor: ACCENT, fillStyle: "solid" }),
      round(25, 3, 20, 20, "#ffffff"),
    ],
  ],
  ["Avatar", [round(0, 0, 44, 44, SHADE)]],
  [
    "Image",
    [
      box(0, 0, 180, 120, { roundness: null }),
      {
        ...base,
        type: "line",
        x: 0,
        y: 0,
        strokeColor: MUTED,
        points: [
          [0, 0],
          [180, 120],
        ],
      } as Skeleton,
      {
        ...base,
        type: "line",
        x: 0,
        y: 120,
        strokeColor: MUTED,
        points: [
          [0, 0],
          [180, -120],
        ],
      } as Skeleton,
    ],
  ],
  [
    "Card",
    [
      box(0, 0, 240, 200),
      box(12, 12, 216, 100, { backgroundColor: SHADE, fillStyle: "solid" }),
      words(12, 124, "Card title", 18),
      stroke(12, 162, 190),
      stroke(12, 180, 140),
    ],
  ],
  [
    "List",
    [
      round(0, 0, 32, 32, SHADE),
      stroke(44, 8, 160, INK),
      stroke(44, 22, 110),
      round(0, 48, 32, 32, SHADE),
      stroke(44, 56, 160, INK),
      stroke(44, 70, 110),
      round(0, 96, 32, 32, SHADE),
      stroke(44, 104, 160, INK),
      stroke(44, 118, 110),
    ],
  ],
  [
    "Navigation bar",
    [
      box(0, 0, 640, 56, { roundness: null }),
      words(20, 16, "Logo", 20),
      words(380, 18, "Home", 16),
      words(450, 18, "Pricing", 16),
      words(530, 18, "Sign in", 16),
    ],
  ],
  [
    "Tabs",
    [
      words(0, 0, "Overview", 16),
      stroke(0, 28, 72, INK),
      words(100, 0, "Activity", 16, MUTED),
      words(196, 0, "Settings", 16, MUTED),
      stroke(0, 32, 300, MUTED),
    ],
  ],
  [
    "Dialog",
    [
      box(0, 0, 360, 200),
      words(20, 20, "Delete this note?", 20),
      stroke(20, 70, 300),
      stroke(20, 90, 240),
      button(100, 140, "Cancel"),
      button(228, 140, "Delete", true),
    ],
  ],
  [
    "Browser window",
    [
      box(0, 0, 640, 420),
      {
        ...base,
        type: "line",
        x: 0,
        y: 36,
        points: [
          [0, 0],
          [640, 0],
        ],
      } as Skeleton,
      round(14, 12, 12, 12),
      round(32, 12, 12, 12),
      round(50, 12, 12, 12),
      box(90, 8, 440, 20, { backgroundColor: SHADE, fillStyle: "solid" }),
    ],
  ],
  [
    "Phone",
    [
      box(0, 0, 220, 440),
      box(80, 12, 60, 12, { backgroundColor: SHADE, fillStyle: "solid" }),
      stroke(80, 422, 60, INK),
    ],
  ],
];

/** The shapes as Excalidraw library items, one group each. */
export function wireframeLibrary(): LibraryItems {
  const created = Date.UTC(2026, 11, 10);
  return SHAPES.map(([name, skeletons], index) => {
    const group = `atlas-wireframe-${index}`;
    const elements = convertToExcalidrawElements(skeletons, {
      regenerateIds: true,
    }).map((element) => ({ ...element, groupIds: [group] }));
    return {
      id: group,
      name,
      status: "published" as const,
      created,
      elements,
    };
  });
}
