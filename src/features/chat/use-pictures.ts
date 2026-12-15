import { useState } from "react";
import { MAX_PICTURES, preparePicture } from "@/core/chat/pictures";

/** Pictures waiting to go with the next message, as data URLs. */
export function usePictures() {
  const [pictures, setPictures] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const add = async (files: Iterable<File>) => {
    const list = [...files].filter((f) => f.type.startsWith("image/"));
    if (list.length === 0) {
      return;
    }
    setError(null);
    const room = MAX_PICTURES - pictures.length;
    if (list.length > room) {
      setError(`Up to ${MAX_PICTURES} pictures per message.`);
    }
    const ready = await Promise.allSettled(
      list.slice(0, Math.max(0, room)).map(preparePicture)
    );
    const done = ready.flatMap((r) =>
      r.status === "fulfilled" ? [r.value] : []
    );
    const failed = ready.find((r) => r.status === "rejected");
    if (failed?.status === "rejected") {
      setError(
        failed.reason instanceof Error
          ? failed.reason.message
          : "couldn't add that picture"
      );
    }
    setPictures((old) => [...old, ...done].slice(0, MAX_PICTURES));
  };

  return {
    pictures,
    error,
    add,
    remove: (index: number) =>
      setPictures((old) => old.filter((_, i) => i !== index)),
    /** Takes the pictures out (to send them) and empties the tray. */
    take: () => {
      const taken = pictures;
      setPictures([]);
      setError(null);
      return taken;
    },
    /** Puts pictures back after a failed send. */
    restore: (back: string[]) => setPictures(back),
  };
}
