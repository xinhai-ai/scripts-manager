import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import {
  AUTH_COOKIE_NAME,
  getTokenFromRequest,
  verifyToken,
  type VerifiedSession,
} from '@/lib/auth';
import { getAppUrl } from '@/lib/env';
import { prisma } from '@/lib/prisma';

export async function isTokenRevoked(jti: string): Promise<boolean> {
  const record = await prisma.revokedToken.findUnique({
    where: { jti },
    select: { jti: true },
  });
  return record !== null;
}

export async function revokeToken(jti: string, expSeconds: number): Promise<void> {
  const expiresAt = new Date(expSeconds * 1000);
  await prisma.revokedToken.upsert({
    where: { jti },
    create: { jti, expiresAt },
    update: { expiresAt },
  });

  // Opportunistic cleanup of expired revocation entries
  void prisma.revokedToken
    .deleteMany({
      where: { expiresAt: { lt: new Date() } },
    })
    .catch(() => {});
}

export async function verifySessionToken(token: string | null): Promise<VerifiedSession | null> {
  if (!token) return null;
  const verified = await verifyToken(token);
  if (!verified) return null;
  if (await isTokenRevoked(verified.jti)) return null;
  return verified;
}

export async function getAdminSessionFromRequest(
  request: NextRequest
): Promise<VerifiedSession | null> {
  const token = getTokenFromRequest(request);
  return verifySessionToken(token);
}

export async function getAdminSessionFromCookies(): Promise<VerifiedSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE_NAME)?.value ?? null;
  return verifySessionToken(token);
}

/**
 * Defense-in-depth helper for Server Components / Layouts.
 * Redirects unauthenticated visitors to /login.
 */
export async function requireAdminPageSession(): Promise<VerifiedSession> {
  const session = await getAdminSessionFromCookies();
  if (!session) {
    redirect('/login');
  }
  return session;
}

/**
 * CSRF protection for cookie-authenticated state-changing requests.
 * Checks Origin (or Referer fallback) against trusted origins.
 */
export function verifySameOrigin(request: NextRequest): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  // Pure Bearer-token API clients without cookies are not vulnerable to cookie CSRF
  const hasCookie = Boolean(request.cookies.get(AUTH_COOKIE_NAME)?.value);
  const hasBearer = Boolean(request.headers.get('authorization')?.startsWith('Bearer '));
  if (!hasCookie && hasBearer) {
    return true;
  }

  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }

  const originHeader = request.headers.get('origin');
  const refererHeader = request.headers.get('referer');

  const allowedOrigins = new Set<string>();
  try {
    allowedOrigins.add(new URL(getAppUrl()).origin);
  } catch {
    // Ignore if APP_URL is misconfigured; fallback to request.nextUrl.origin
  }
  if (request.nextUrl?.origin && request.nextUrl.origin !== 'null') {
    allowedOrigins.add(request.nextUrl.origin);
  }
  const host = request.headers.get('host');
  if (host) {
    allowedOrigins.add(`http://${host}`);
    allowedOrigins.add(`https://${host}`);
  }

  if (originHeader) {
    try {
      return allowedOrigins.has(new URL(originHeader).origin);
    } catch {
      return false;
    }
  }

  if (refererHeader) {
    try {
      return allowedOrigins.has(new URL(refererHeader).origin);
    } catch {
      return false;
    }
  }

  // If neither Origin nor Referer is present on a mutating browser request, reject unless non-browser
  return false;
}

/**
 * Defense-in-depth guard for protected API Route Handlers.
 * Enforces both JWT+revocation authentication and same-origin CSRF check on mutations.
 */
export async function requireAdminApi(
  request: NextRequest
): Promise<{ session: VerifiedSession } | { response: NextResponse }> {
  const session = await getAdminSessionFromRequest(request);
  if (!session) {
    return {
      response: NextResponse.json(
        { error: 'Unauthorized', code: 'UNAUTHORIZED' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      ),
    };
  }

  if (!verifySameOrigin(request)) {
    return {
      response: NextResponse.json(
        { error: 'Forbidden: cross-origin request rejected', code: 'CSRF_REJECTED' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } }
      ),
    };
  }

  return { session };
}
