import { NextRequest } from 'next/server';
import { handleApiError, jsonNoStore } from '@/lib/api-response';
import { AUTH_COOKIE_NAME, getAuthCookieOptions } from '@/lib/auth';
import {
  getAdminSessionFromRequest,
  revokeToken,
  verifySameOrigin,
} from '@/lib/dal';

export async function POST(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return jsonNoStore(
      { error: 'Forbidden: cross-origin request rejected', code: 'CSRF_REJECTED' },
      { status: 403 }
    );
  }

  try {
    const session = await getAdminSessionFromRequest(request);
    if (session) {
      await revokeToken(session.jti, session.exp);
    }

    const response = jsonNoStore({ success: true });
    response.cookies.set(AUTH_COOKIE_NAME, '', getAuthCookieOptions(0));
    return response;
  } catch (error) {
    return handleApiError(error, 'auth/logout');
  }
}
