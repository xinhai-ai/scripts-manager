import crypto from 'crypto';
import { clampSignedUrlTtl, getDefaultSignedUrlTtlSeconds, getJwtSecret } from '@/lib/env';

export type SigningScope =
  | 'menu:loader'
  | 'menu:en'
  | 'menu:zh'
  | `run:${string}`
  | `file:${string}`
  | 'file:*';

export interface SignedParams {
  exp: number;
  sig: string;
}

export type VerifySignatureResult =
  | { valid: true; exp: number; remainingSeconds: number }
  | { valid: false; reason: 'missing' | 'expired' | 'invalid' };

function getSigningKey(): Buffer {
  return crypto
    .createHmac('sha256', getJwtSecret())
    .update('scripts-manager:url-signing:v1')
    .digest();
}

function computeSignature(scope: SigningScope, exp: number): string {
  return crypto
    .createHmac('sha256', getSigningKey())
    .update(`${scope}:${exp}`)
    .digest('base64url');
}

export function createSignature(
  scope: SigningScope,
  ttlSeconds: number = getDefaultSignedUrlTtlSeconds(),
  nowSeconds: number = Math.floor(Date.now() / 1000)
): SignedParams {
  const clamped = clampSignedUrlTtl(ttlSeconds);
  const exp = nowSeconds + clamped;
  const sig = computeSignature(scope, exp);
  return { exp, sig };
}

export function createSignatureWithExp(scope: SigningScope, exp: number): SignedParams {
  const normalizedExp = Math.floor(exp);
  return {
    exp: normalizedExp,
    sig: computeSignature(scope, normalizedExp),
  };
}

export function verifySignature(
  scope: SigningScope,
  expParam: string | null | undefined,
  sigParam: string | null | undefined,
  nowSeconds: number = Math.floor(Date.now() / 1000)
): VerifySignatureResult {
  if (!expParam || !sigParam) {
    return { valid: false, reason: 'missing' };
  }

  if (!/^\d{1,12}$/.test(expParam) || !/^[A-Za-z0-9_-]{32,128}$/.test(sigParam)) {
    return { valid: false, reason: 'invalid' };
  }

  const exp = Number.parseInt(expParam, 10);
  if (!Number.isSafeInteger(exp) || exp <= nowSeconds) {
    return { valid: false, reason: 'expired' };
  }

  const expected = computeSignature(scope, exp);
  const actualBuf = Buffer.from(sigParam, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');

  if (actualBuf.length !== expectedBuf.length) {
    return { valid: false, reason: 'invalid' };
  }

  if (!crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return { valid: false, reason: 'invalid' };
  }

  return {
    valid: true,
    exp,
    remainingSeconds: exp - nowSeconds,
  };
}

export function buildSignedUrl(
  baseUrl: string,
  pathname: string,
  scope: SigningScope,
  ttlSeconds?: number
): { url: string; exp: number; sig: string } {
  const { exp, sig } = createSignature(scope, ttlSeconds);
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cleanPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const url = `${cleanBase}${cleanPath}?exp=${exp}&sig=${encodeURIComponent(sig)}`;
  return { url, exp, sig };
}

export function buildSignedUrlWithExp(
  baseUrl: string,
  pathname: string,
  scope: SigningScope,
  exp: number
): string {
  const { sig } = createSignatureWithExp(scope, exp);
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cleanPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${cleanBase}${cleanPath}?exp=${Math.floor(exp)}&sig=${encodeURIComponent(sig)}`;
}
