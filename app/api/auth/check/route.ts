import { NextRequest } from 'next/server';
import { handleApiError, jsonNoStore } from '@/lib/api-response';
import { getAdminSessionFromRequest } from '@/lib/dal';

export async function GET(request: NextRequest) {
  try {
    const session = await getAdminSessionFromRequest(request);
    return jsonNoStore({ authenticated: Boolean(session) });
  } catch (error) {
    return handleApiError(error, 'auth/check');
  }
}
