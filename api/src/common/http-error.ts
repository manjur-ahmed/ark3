import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import type { FastifyReply } from 'fastify';

/** Stable error shape: {error:{code,message,request_id,retryable}}. */
export class ApiError extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string,
    readonly retryable = false,
    readonly requestId?: string,
  ) {
    super({ error: { code, message, request_id: requestId ?? null, retryable } }, status);
  }
}

export const badRequest = (message: string, code = 'invalid_request') => new ApiError(400, code, message);
export const notFound = (message = 'Not found') => new ApiError(404, 'not_found', message);
export const conflict = (message: string, code = 'conflict') => new ApiError(409, code, message);

@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const reply = host.switchToHttp().getResponse<FastifyReply>();
    if (exception instanceof ApiError) {
      return reply.status(exception.getStatus()).send(exception.getResponse());
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code = status === 404 ? 'not_found' : status === 401 ? 'unauthenticated' : status === 403 ? 'forbidden' : 'invalid_request';
      return reply.status(status).send({ error: { code, message: exception.message, request_id: null, retryable: false } });
    }
    // Never leak internals (or anything that might include a secret).
    console.error('unhandled error', exception instanceof Error ? exception.stack : exception);
    return reply.status(500).send({ error: { code: 'internal_error', message: 'Internal error', request_id: null, retryable: true } });
  }
}
