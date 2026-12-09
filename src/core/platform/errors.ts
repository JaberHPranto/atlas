import type { AppError } from "./bindings";

/** A command failure from the Rust side, thrown so TanStack Query sees it as an error. */
export class VaultError extends Error {
  readonly kind: AppError["kind"];

  constructor(error: AppError) {
    super("message" in error ? error.message : error.kind);
    this.name = "VaultError";
    this.kind = error.kind;
  }
}

type Result<T> =
  | { status: "ok"; data: T }
  | { status: "error"; error: AppError };

/** Turns a tauri-specta `Result` into a value or a thrown `VaultError`. */
export function unwrap<T>(result: Result<T>): T {
  if (result.status === "error") {
    throw new VaultError(result.error);
  }
  return result.data;
}
