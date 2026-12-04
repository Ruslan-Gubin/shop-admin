export const getErrorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message.length > 0
    ? error.message
    : typeof error === "string" && error.length > 0
      ? error
      : fallback;
