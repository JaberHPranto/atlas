import type { TreeNode } from "@/core/platform";
import type { Tone } from "@/design";
import { useVaultTree } from "./queries";

const TONES: Tone[] = ["aqua", "mint", "butter", "coral"];

/** Top-level folder names, in library order. */
export function topFolders(tree: TreeNode[]): string[] {
  return tree.filter((n) => n.type === "folder").map((n) => n.name);
}

/**
 * Gives each top-level folder ("subject") its own colour by library order, so
 * the first four subjects never share one. Unknown folders (and the root) are aqua.
 * Per-folder colours chosen by the user arrive with folder settings in M1.
 */
export function toneFor(folder: string, subjects: string[]): Tone {
  const top = folder.split("/")[0] ?? "";
  const index = subjects.indexOf(top);
  return index === -1 ? "aqua" : (TONES[index % TONES.length] ?? "aqua");
}

/** Hook form: `const tone = useSubjectTone(); tone(note.folder)`. */
export function useSubjectTone() {
  const tree = useVaultTree();
  const subjects = topFolders(tree.data ?? []);
  return (folder: string) => toneFor(folder, subjects);
}
