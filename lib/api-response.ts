import { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { FileTooLargeError, PathTraversalError } from '@/lib/storage';

export function jsonNoStore(data: unknown, init?: ResponseInit): NextResponse {
  const headers = new Headers(init?.headers);
  headers.set('Cache-Control', 'no-store');
  return NextResponse.json(data, { ...init, headers });
}

export function handleApiError(error: unknown, context: string): NextResponse {
  if (error instanceof ZodError) {
    const firstIssue = error.issues[0];
    return jsonNoStore(
      {
        error: firstIssue?.message || 'Validation failed',
        code: 'VALIDATION_ERROR',
        details: error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
      { status: 400 }
    );
  }

  if (error instanceof SyntaxError) {
    return jsonNoStore(
      { error: 'Invalid JSON request body', code: 'INVALID_JSON' },
      { status: 400 }
    );
  }

  if (error instanceof FileTooLargeError) {
    return jsonNoStore(
      { error: error.message, code: 'PAYLOAD_TOO_LARGE' },
      { status: 413 }
    );
  }

  if (error instanceof PathTraversalError) {
    return jsonNoStore(
      { error: 'Invalid file reference', code: 'INVALID_PATH' },
      { status: 400 }
    );
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2025') {
      return jsonNoStore(
        { error: 'Resource not found', code: 'NOT_FOUND' },
        { status: 404 }
      );
    }
    if (error.code === 'P2002') {
      return jsonNoStore(
        { error: 'Resource already exists', code: 'CONFLICT' },
        { status: 409 }
      );
    }
    if (error.code === 'P2003') {
      return jsonNoStore(
        { error: 'Referenced resource does not exist', code: 'INVALID_REFERENCE' },
        { status: 400 }
      );
    }
  }

  console.error(`[api:${context}] Unhandled error:`, error);
  return jsonNoStore(
    { error: 'Internal server error', code: 'INTERNAL_ERROR' },
    { status: 500 }
  );
}
