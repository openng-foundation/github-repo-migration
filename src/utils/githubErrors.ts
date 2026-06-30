export function isHttpError(error: unknown): error is { status: number; message?: string } {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof (error as { status: unknown }).status === "number"
  );
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

/** Errors that indicate comment/metadata could not be read (e.g. bad token). */
export function isCommentFetchFailure(error: unknown): boolean {
  if (!isHttpError(error)) {
    return true;
  }
  return error.status === 401 || error.status === 403 || error.status === 404;
}
