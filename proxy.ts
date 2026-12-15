import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getTokenFromRequest, verifyToken } from '@/lib/auth';

const PROTECTED_API_PREFIXES = [
  '/api/scripts',
  '/api/stats',
  '/api/upload',
  '/api/categories',
  '/api/sign',
];

/**
 * Next.js 16 Proxy (formerly middleware.ts).
 * Serves as the first defense layer for fast redirects and 401 rejections.
 * Every protected Route Handler and Server Component ALSO enforces authentication
 * + token revocation checking via `lib/dal.ts` (defense-in-depth).
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (PROTECTED_API_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    const token = getTokenFromRequest(request);
    if (!token || !(await verifyToken(token))) {
      return NextResponse.json(
        { error: 'Unauthorized', code: 'UNAUTHORIZED' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  }

  if (pathname.startsWith('/admin')) {
    const token = getTokenFromRequest(request);
    if (!token || !(await verifyToken(token))) {
      return NextResponse.redirect(new URL('/login', request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/api/scripts/:path*',
    '/api/stats/:path*',
    '/api/upload/:path*',
    '/api/categories/:path*',
    '/api/sign/:path*',
    '/admin/:path*',
  ],
};
