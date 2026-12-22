import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { env } from '../config/env.js';

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `Cannot ${req.method} ${req.originalUrl}`,
      details: null,
      requestId: req.id || null,
    },
  });
}

export function errorHandler(err, req, res, _next) {
  // Handle malformed JSON bodies
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON in request body',
        details: null,
        requestId: req.id || null,
      },
    });
  }

  // Handle Multer upload errors
  if (err.name === 'MulterError') {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'File exceeds maximum allowed size of 5 MB'
        : err.message;
    return res.status(status).json({
      error: {
        code: status === 413 ? 'FILE_TOO_LARGE' : 'UPLOAD_ERROR',
        message,
        details: null,
        requestId: req.id || null,
      },
    });
  }

  // Handle Mongoose duplicate key errors
  if (err.code === 11000) {
    const fields = Object.keys(err.keyPattern || {});
    return res.status(409).json({
      error: {
        code: 'DUPLICATE_KEY',
        message: `A record with the same ${fields.join(', ') || 'value'} already exists`,
        details: null,
        requestId: req.id || null,
      },
    });
  }

  // Handle Mongoose CastError (invalid ObjectId)
  if (err.name === 'CastError') {
    return res.status(400).json({
      error: {
        code: 'INVALID_ID',
        message: `Invalid identifier for ${err.path}`,
        details: null,
        requestId: req.id || null,
      },
    });
  }

  // Handle Mongoose ValidationError
  if (err.name === 'ValidationError') {
    const details = Object.values(err.errors || {}).map((e) => ({
      field: e.path,
      message: e.message,
    }));
    return res.status(422).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details,
        requestId: req.id || null,
      },
    });
  }

  // Operational AppError
  if (err instanceof AppError || err.isOperational) {
    return res.status(err.statusCode || 400).json({
      error: {
        code: err.code || 'ERROR',
        message: err.message,
        details: err.details || null,
        requestId: req.id || null,
      },
    });
  }

  // Unexpected server errors
  logger.error(
    {
      err: {
        name: err.name,
        message: err.message,
        stack: env.IS_PROD ? undefined : err.stack,
      },
      requestId: req.id,
      method: req.method,
      path: req.originalUrl,
    },
    'Unhandled server error'
  );

  return res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred',
      details: null,
      requestId: req.id || null,
    },
  });
}
