const LINE_BREAK = /\r?\n/u;

/**
 * Reads server-sent events from text that arrives in pieces: calls `onData`
 * with each event's `data` (lines joined) once its blank line has come.
 * Comments and other fields are skipped.
 */
export function sseReader(onData: (data: string) => void) {
  let pending = "";
  let data: string[] = [];
  return (chunk: string) => {
    pending += chunk;
    const lines = pending.split(LINE_BREAK);
    pending = lines.pop() ?? "";
    for (const line of lines) {
      if (line === "") {
        if (data.length > 0) {
          onData(data.join("\n"));
        }
        data = [];
      } else if (line.startsWith("data:")) {
        data.push(line.slice(line.startsWith("data: ") ? 6 : 5));
      }
    }
  };
}
