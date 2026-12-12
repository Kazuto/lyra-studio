// The renderer's errors in the app's log file, for problem reports.

/** Adds an error to the log; one lost while the window closes doesn't matter. */
export function logError(message: string): void {
  window.lyra.log.error(message).catch(() => {});
}

/** An error's stack where it has one, else its text. */
export function errorDetail(error: unknown): string {
  return error instanceof Error ? (error.stack ?? error.message) : String(error);
}
