export class AppError extends Error {
  constructor(statusCode, code, message, details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

export const Errors = {
  badRequest: (message = 'Malformed request input', details = null, code = 'BAD_REQUEST') =>
    new AppError(400, code, message, details),
  unauthorized: (message = 'Authentication required', code = 'UNAUTHORIZED') =>
    new AppError(401, code, message),
  forbidden: (message = 'You do not have permission to perform this action', code = 'FORBIDDEN') =>
    new AppError(403, code, message),
  notFound: (message = 'Resource not found', code = 'NOT_FOUND') =>
    new AppError(404, code, message),
  conflict: (message = 'Resource conflict', details = null, code = 'CONFLICT') =>
    new AppError(409, code, message, details),
  gone: (message = 'Resource has expired', code = 'GONE') => new AppError(410, code, message),
  payloadTooLarge: (message = 'File exceeds maximum allowed size of 5 MB', code = 'FILE_TOO_LARGE') =>
    new AppError(413, code, message),
  unsupportedMedia: (
    message = 'Unsupported file type. Only JPEG, PNG, WebP, and PDF files are allowed',
    code = 'UNSUPPORTED_MEDIA_TYPE'
  ) => new AppError(415, code, message),
  unprocessable: (message = 'Validation failed', details = null, code = 'VALIDATION_ERROR') =>
    new AppError(422, code, message, details),
  tooManyRequests: (message = 'Too many requests. Please try again later', code = 'RATE_LIMITED') =>
    new AppError(429, code, message),
  serviceUnavailable: (message = 'Service temporarily unavailable', code = 'SERVICE_UNAVAILABLE') =>
    new AppError(503, code, message),
};

export function sendSuccess(res, data, statusCode = 200, meta = undefined) {
  const payload = { data };
  if (meta !== undefined) {
    payload.meta = meta;
  }
  return res.status(statusCode).json(payload);
}

export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
