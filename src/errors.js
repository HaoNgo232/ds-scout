export class CliError extends Error {
  constructor(code, message, { exitCode = 1, hint, details } = {}) {
    super(message);
    this.name = "CliError";
    this.code = code;
    this.exitCode = exitCode;
    this.hint = hint;
    this.details = details;
  }
}

export function usageError(message, hint) {
  return new CliError("usage_error", message, { exitCode: 2, hint });
}

export function errorPayload(error) {
  if (error instanceof CliError) {
    const payload = { error: { code: error.code, message: error.message } };
    if (error.hint) payload.error.hint = error.hint;
    if (error.details !== undefined) payload.error.details = error.details;
    return payload;
  }
  return {
    error: {
      code: "internal_error",
      message: error?.message ?? String(error),
    },
  };
}
