import { NextRequest } from 'next/server';
import { handleApiError, jsonNoStore } from '@/lib/api-response';
import {
  AUTH_COOKIE_NAME,
  createToken,
  getAuthCookieOptions,
  verifyAdminPassword,
} from '@/lib/auth';
import { verifySameOrigin } from '@/lib/dal';
import { checkRateLimit, extractClientIp, resetRateLimit } from '@/lib/rate-limit';
import { loginSchema } from '@/lib/validators';

const LOGIN_RATE_LIMIT = {
  limit: 5,
  windowMs: 15 * 60 * 1000,
  blockDurationMs: 15 * 60 * 1000,
};

export async function POST(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return jsonNoStore(
      { error: 'Forbidden: cross-origin request rejected', code: 'CSRF_REJECTED' },
      { status: 403 }
    );
  }

  const rateLimitKey = `login:${extractClientIp(request.headers)}`;
  const rate = checkRateLimit(rateLimitKey, LOGIN_RATE_LIMIT);

  if (!rate.allowed) {
    return jsonNoStore(
      {
        error: 'Too many login attempts',
        code: 'RATE_LIMITED',
        retryAfterSeconds: rate.retryAfterSeconds,
      },
      {
        status: 429,
        headers: { 'Retry-After': String(rate.retryAfterSeconds) },
      }
    );
  }

  try {
    const body = await request.json();
    const { password } = loginSchema.parse(body);

    const isValid = await verifyAdminPassword(password);
    if (!isValid) {
      return jsonNoStore(
        { error: 'Invalid password', code: 'INVALID_CREDENTIALS' },
        { status: 401 }
      );
    }

    resetRateLimit(rateLimitKey);
    const { token } = await createToken();

    const response = jsonNoStore({ success: true });
    response.cookies.set(AUTH_COOKIE_NAME, token, getAuthCookieOptions());
    return response;
  } catch (error) {
    return handleApiError(error, 'auth/login');
  }
}
