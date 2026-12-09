/**
 * Open editors register a flush function here. Before a note is renamed, moved
 * or trashed, the explorer awaits `flushPendingSaves()` so the last keystrokes
 * are written to the old path first instead of being lost.
 */
type Flush = () => Promise<void>;

const flushers = new Set<Flush>();

export function registerPendingSave(flush: Flush): () => void {
  flushers.add(flush);
  return () => {
    flushers.delete(flush);
  };
}

export async function flushPendingSaves(): Promise<void> {
  await Promise.allSettled([...flushers].map((flush) => flush()));
}
