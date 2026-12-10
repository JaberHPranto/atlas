import type { AppError } from "./bindings";

/** A command failure from the Rust side, thrown so TanStack Query sees it as an error. */
export class VaultError extends Error {
  readonly kind: AppError["kind"];

  constructor(error: AppError, options?: ErrorOptions) {
    super("message" in error ? error.message : error.kind, options);
    this.name = "VaultError";
    this.kind = error.kind;
  }
}
