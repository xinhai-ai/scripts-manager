import crypto from 'crypto';
import { SignJWT, jwtVerify } from 'jose';
import type { NextRequest } from 'next/server';
import { getAdminPasswordHash, getJwtSecret, isProduction } from '@/lib/env';

export const AUTH_COOKIE_NAME = 'auth-token';
export const JWT_ISSUER = 'scripts-manager';
export const JWT_AUDIENCE = 'scripts-manager-admin';
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 8; // 8 hours

export interface VerifiedSession {
  jti: string;
  exp: number;
}

function getSecretBytes(): Uint8Array {
  return new TextEncoder().encode(getJwtSecret());
}

export function getAuthCookieOptions(maxAge: number = SESSION_MAX_AGE_SECONDS) {
  return {
    httpOnly: true,
    secure: isProduction(),
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
  };
}

export async function verifyAdminPassword(candidate: string): Promise<boolean> {
  if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > 256) {
    return false;
  }

  const expected = getAdminPasswordHash();
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(candidate, expected.salt, expected.key.length, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });

  if (derived.length !== expected.key.length) {
    return false;
  }

  return crypto.timingSafeEqual(derived, expected.key);
}

export async function createToken(): Promise<{ token: string; jti: string; expiresAt: Date }> {
  const jti = crypto.randomUUID();
  const nowSeconds = Math.floor(Date.now() / 1000);
  const expSeconds = nowSeconds + SESSION_MAX_AGE_SECONDS;

  const token = await new SignJWT({ authenticated: true })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setSubject('admin')
    .setJti(jti)
    .setIssuedAt(nowSeconds)
    .setExpirationTime(expSeconds)
    .sign(getSecretBytes());

  return {
    token,
    jti,
    expiresAt: new Date(expSeconds * 1000),
  };
}

/**
 * Cryptographically verifies the JWT signature, algorithm, issuer, audience, and expiration.
 * Note: For full revocation checking against the database, use `verifySessionWithRevocation` in `lib/dal.ts`.
 */
export async function verifyToken(token: string): Promise<VerifiedSession | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretBytes(), {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    if (
      payload.authenticated !== true ||
      payload.sub !== 'admin' ||
      typeof payload.jti !== 'string' ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }

    return {
      jti: payload.jti,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

export function getTokenFromRequest(request: NextRequest): string | null {
  const cookieToken = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  if (cookieToken) {
    return cookieToken;
  }

  const authHeader = request.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    return bearer.length > 0 ? bearer : null;
  }

  return null;
}
