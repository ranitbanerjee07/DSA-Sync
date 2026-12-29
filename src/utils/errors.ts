export type ErrorCode =
  | 'STORAGE_ERROR'
  | 'MESSAGING_ERROR'
  | 'INVALID_MESSAGE'
  | 'VALIDATION_ERROR'
  | 'AUTH_REQUIRED'
  | 'PERMISSION_DENIED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'NETWORK_ERROR'
  | 'NOT_IMPLEMENTED'
  | 'PLATFORM_UNSUPPORTED'
  | 'UNKNOWN_ERROR';

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly recoverable: boolean;
  public readonly cause?: unknown;

  constructor(
    code: ErrorCode,
    message: string,
    options?: { recoverable?: boolean; cause?: unknown },
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.recoverable = options?.recoverable ?? true;
    this.cause = options?.cause;
  }
}

export function normalizeError(error: unknown, fallbackCode: ErrorCode = 'UNKNOWN_ERROR'): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (error instanceof Error) {
    return new AppError(fallbackCode, error.message, {
      recoverable: true,
      cause: error,
    });
  }
  return new AppError(fallbackCode, typeof error === 'string' ? error : 'An unexpected error occurred.', {
    recoverable: true,
    cause: error,
  });
}

export function toErrorPayload(error: unknown) {
  const normalized = normalizeError(error);
  return {
    code: normalized.code,
    message: normalized.message,
    recoverable: normalized.recoverable,
  };
}
