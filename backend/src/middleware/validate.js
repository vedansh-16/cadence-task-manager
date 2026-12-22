import { hasUnsafeMongoKeys } from '../utils/helpers.js';
import { Errors } from '../utils/errors.js';

/**
 * Validates req.body, req.query, and req.params against strict Zod schemas.
 * Also rejects MongoDB operator injection ($...) and dotted keys.
 */
export function validate({ body, query, params } = {}) {
  return (req, _res, next) => {
    try {
      if (hasUnsafeMongoKeys(req.body) || hasUnsafeMongoKeys(req.query) || hasUnsafeMongoKeys(req.params)) {
        throw Errors.badRequest('Request contains disallowed operator or dotted keys', null, 'UNSAFE_INPUT');
      }

      if (params) {
        const result = params.safeParse(req.params);
        if (!result.success) {
          throw Errors.badRequest('Invalid route parameters', formatZodIssues(result.error));
        }
        req.validatedParams = result.data;
        req.params = result.data;
      }

      if (query) {
        const result = query.safeParse(req.query);
        if (!result.success) {
          throw Errors.badRequest('Invalid query parameters', formatZodIssues(result.error));
        }
        req.validatedQuery = result.data;
        req.query = result.data;
      }

      if (body) {
        const result = body.safeParse(req.body);
        if (!result.success) {
          const isSemantic = result.error.issues.some((i) => i.code !== 'invalid_type');
          throw isSemantic
            ? Errors.unprocessable('Validation failed', formatZodIssues(result.error))
            : Errors.badRequest('Malformed request body', formatZodIssues(result.error));
        }
        req.validatedBody = result.data;
        req.body = result.data;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}

export function formatZodIssues(zodError) {
  return zodError.issues.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  }));
}

export function rejectUnsafeKeysMiddleware(req, _res, next) {
  if (hasUnsafeMongoKeys(req.body) || hasUnsafeMongoKeys(req.query) || hasUnsafeMongoKeys(req.params)) {
    return next(
      Errors.badRequest('Request contains disallowed operator or dotted keys', null, 'UNSAFE_INPUT')
    );
  }
  return next();
}
