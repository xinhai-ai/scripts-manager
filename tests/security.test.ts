import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createToken, verifyAdminPassword, verifyToken } from '@/lib/auth';
import { generateLoaderScript } from '@/lib/script-loader';
import {
  formatScryptHash,
  getAdminPasswordHash,
  getAppUrl,
  getJwtSecret,
  hashPasswordWithScrypt,
  parseScryptHash,
} from '@/lib/env';
import {
  assertSafePowerShellUrl,
  encodePowerShellCommand,
  isValidUuid,
  psSingleQuote,
  sanitizePowerShellText,
} from '@/lib/powershell';
import { checkRateLimit, extractClientIp, resetRateLimit, sanitizeIp } from '@/lib/rate-limit';
import {
  buildSignedUrl,
  buildSignedUrlWithExp,
  createSignature,
  verifySignature,
} from '@/lib/signing';
import {
  PathTraversalError,
  buildContentDisposition,
  buildStoredFilename,
  resolveSafeUploadPath,
  sanitizeOriginalFilename,
} from '@/lib/storage';

const ENV_SNAPSHOT = { ...process.env };
const TEST_JWT_SECRET = 'a'.repeat(64);

function restoreProcessEnv(): void {
  for (const key of Object.keys(process.env)) {
    if (!(key in ENV_SNAPSHOT)) {
      delete process.env[key];
    }
  }
  for (const [key, value] of Object.entries(ENV_SNAPSHOT)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

beforeEach(() => {
  restoreProcessEnv();
});

afterEach(() => {
  restoreProcessEnv();
});

describe('lib/powershell', () => {
  it('psSingleQuote neutralizes subexpressions, backticks, single quotes, newlines, and ANSI ESC', () => {
    const payload = "hello $(calc.exe) `n 'injected'\r\n\u001b[31mred\u001b[0m\u0000end";
    const quoted = psSingleQuote(payload);

    // Must be wrapped in PowerShell verbatim single quotes
    expect(quoted.startsWith("'")).toBe(true);
    expect(quoted.endsWith("'")).toBe(true);

    // Must double embedded single quotes and contain no raw control characters
    expect(quoted).toContain("''injected''");
    expect(quoted).not.toMatch(/[\u0000-\u001F\u007F]/);

    // Subexpression and backtick remain verbatim inside single-quoted string
    expect(quoted).toContain('$(calc.exe)');
    expect(quoted).toContain('`n');
  });

  it('sanitizePowerShellText strips control characters and trims surrounding whitespace', () => {
    expect(sanitizePowerShellText('  \u001b[2JLine1\r\nLine2\t ')).toBe('[2JLine1  Line2');
  });

  it('encodePowerShellCommand produces valid UTF-16LE base64', () => {
    const command = "Write-Host 'Hello 世界'";
    const encoded = encodePowerShellCommand(command);
    const decoded = Buffer.from(encoded, 'base64').toString('utf16le');

    expect(decoded).toBe(command);
    expect(encoded).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });

  it('assertSafePowerShellUrl accepts clean signed URLs and rejects injectable characters', () => {
    const valid =
      'https://scripts.example.com:8443/api/run/550e8400-e29b-41d4-a716-446655440000?exp=1799999999&sig=AbC_123-xyz';
    expect(assertSafePowerShellUrl(valid)).toBe(valid);

    const unsafeUrls = [
      "https://example.com/'; calc.exe; '",
      'https://example.com/"$(calc)"',
      'https://example.com/a b',
      'https://example.com/$env:PATH',
      'https://example.com/`nwhoami',
      'https://example.com/;calc',
      'javascript:alert(1)',
    ];
    for (const url of unsafeUrls) {
      expect(() => assertSafePowerShellUrl(url)).toThrow(/Unsafe URL/);
    }
  });

  it('isValidUuid accepts valid UUIDs and rejects malformed strings', () => {
    expect(isValidUuid('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    expect(isValidUuid('550E8400-E29B-41D4-A716-446655440000')).toBe(true);
    expect(isValidUuid('not-a-uuid')).toBe(false);
    expect(isValidUuid('../550e8400-e29b-41d4-a716-446655440000')).toBe(false);
    expect(isValidUuid('550e8400-e29b-41d4-a716-446655440000; calc')).toBe(false);
    expect(isValidUuid('')).toBe(false);
  });
});

describe('lib/signing', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = TEST_JWT_SECRET;
  });

  it('verifies a valid signature and returns remaining seconds', () => {
    const now = 1_700_000_000;
    const { exp, sig } = createSignature('run:550e8400-e29b-41d4-a716-446655440000', 300, now);

    const result = verifySignature(
      'run:550e8400-e29b-41d4-a716-446655440000',
      String(exp),
      sig,
      now + 100
    );

    expect(result).toEqual({
      valid: true,
      exp: now + 300,
      remainingSeconds: 200,
    });
  });

  it('rejects missing, malformed, expired, and tampered signatures', () => {
    const now = 1_700_000_000;
    const scope = 'run:550e8400-e29b-41d4-a716-446655440000' as const;
    const { exp, sig } = createSignature(scope, 120, now);

    expect(verifySignature(scope, null, sig, now)).toEqual({ valid: false, reason: 'missing' });
    expect(verifySignature(scope, String(exp), null, now)).toEqual({ valid: false, reason: 'missing' });
    expect(verifySignature(scope, 'not-a-number', sig, now)).toEqual({ valid: false, reason: 'invalid' });
    expect(verifySignature(scope, String(exp), 'short', now)).toEqual({ valid: false, reason: 'invalid' });

    // Expired at exact exp timestamp and after
    expect(verifySignature(scope, String(exp), sig, exp)).toEqual({ valid: false, reason: 'expired' });
    expect(verifySignature(scope, String(exp), sig, exp + 1)).toEqual({ valid: false, reason: 'expired' });

    // Tampered signature (flip one character)
    const tamperedSig = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1);
    expect(verifySignature(scope, String(exp), tamperedSig, now + 10)).toEqual({
      valid: false,
      reason: 'invalid',
    });

    // Tampered expiry
    expect(verifySignature(scope, String(exp + 1), sig, now + 10)).toEqual({
      valid: false,
      reason: 'invalid',
    });
  });

  it('rejects cross-scope replay attacks', () => {
    const now = 1_700_000_000;
    const id1 = '550e8400-e29b-41d4-a716-446655440000';
    const id2 = '660e8400-e29b-41d4-a716-446655440001';
    const { exp, sig } = createSignature(`run:${id1}`, 600, now);

    expect(verifySignature(`run:${id2}`, String(exp), sig, now + 10)).toEqual({
      valid: false,
      reason: 'invalid',
    });
    expect(verifySignature(`file:${id1}`, String(exp), sig, now + 10)).toEqual({
      valid: false,
      reason: 'invalid',
    });
    expect(verifySignature('menu:loader', String(exp), sig, now + 10)).toEqual({
      valid: false,
      reason: 'invalid',
    });
    expect(verifySignature('file:*', String(exp), sig, now + 10)).toEqual({
      valid: false,
      reason: 'invalid',
    });
  });

  it('builds verifiable signed URLs via buildSignedUrl and buildSignedUrlWithExp', () => {
    const built = buildSignedUrl('https://scripts.example.com/', '/s', 'menu:loader', 300);
    const parsed = new URL(built.url);
    expect(parsed.origin).toBe('https://scripts.example.com');
    expect(parsed.pathname).toBe('/s');

    const verified = verifySignature(
      'menu:loader',
      parsed.searchParams.get('exp'),
      parsed.searchParams.get('sig')
    );
    expect(verified.valid).toBe(true);

    const futureExp = Math.floor(Date.now() / 1000) + 600;
    const urlWithExp = buildSignedUrlWithExp(
      'https://scripts.example.com',
      'api/files/550e8400-e29b-41d4-a716-446655440000',
      'file:550e8400-e29b-41d4-a716-446655440000',
      futureExp
    );
    const parsed2 = new URL(urlWithExp);
    const verified2 = verifySignature(
      'file:550e8400-e29b-41d4-a716-446655440000',
      parsed2.searchParams.get('exp'),
      parsed2.searchParams.get('sig')
    );
    expect(verified2.valid).toBe(true);
  });
});

describe('lib/storage', () => {
  it('buildStoredFilename neutralizes path traversal filenames', () => {
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9]{1,10})?$/i;

    const traversal1 = buildStoredFilename('evil.a/../../.env');
    const traversal2 = buildStoredFilename('../../etc/passwd');
    const traversal3 = buildStoredFilename('..\\..\\windows\\system32\\cmd.exe');
    const traversal4 = buildStoredFilename('archive.tar.gz');

    for (const stored of [traversal1, traversal2, traversal3, traversal4]) {
      expect(stored).toMatch(uuidPattern);
      expect(stored).not.toContain('..');
      expect(stored).not.toContain('/');
      expect(stored).not.toContain('\\');
    }

    // `.env` has no basename before dot so extension is omitted; `passwd` has no extension
    expect(traversal1.includes('.')).toBe(false);
    expect(traversal2.includes('.')).toBe(false);
    expect(traversal3.endsWith('.exe')).toBe(true);
    expect(traversal4.endsWith('.gz')).toBe(true);
  });

  it('resolveSafeUploadPath resolves valid stored filenames and throws PathTraversalError on traversal attempts', () => {
    const uploadsRoot = path.resolve('/tmp/scripts-manager-uploads');
    const validName = '550e8400-e29b-41d4-a716-446655440000.ps1';

    const resolved = resolveSafeUploadPath(validName, uploadsRoot);
    expect(resolved).toBe(path.resolve(uploadsRoot, validName));
    expect(resolved.startsWith(uploadsRoot + path.sep)).toBe(true);

    const badNames = [
      '../.env',
      '../../etc/passwd',
      '550e8400-e29b-41d4-a716-446655440000/../../.env',
      '550e8400-e29b-41d4-a716-446655440000\\..\\secret',
      'not-a-uuid.txt',
      '550e8400-e29b-41d4-a716-446655440000.toolongextension',
      '',
    ];

    for (const bad of badNames) {
      expect(() => resolveSafeUploadPath(bad, uploadsRoot)).toThrow(PathTraversalError);
    }
  });

  it('buildContentDisposition neutralizes CRLF and quotes and RFC 5987 encodes UTF-8 names', () => {
    const header = buildContentDisposition('报告 "test"\r\nX-Injected: yes; evil.ps1');

    expect(header).not.toContain('\r');
    expect(header).not.toContain('\n');
    expect(header.startsWith('attachment; filename="')).toBe(true);
    expect(header).toContain("; filename*=UTF-8''");
    expect(header).toContain(encodeURIComponent('报告'));

    // Ensure the quoted fallback filename does not allow quote/semicolon header breakout
    const match = header.match(/^attachment; filename="([^"]+)"; filename\*=UTF-8''(.+)$/);
    expect(match).not.toBeNull();
    expect(match?.[1]).not.toContain(';');
    expect(match?.[1]).not.toContain('"');
  });

  it('sanitizeOriginalFilename falls back to download.bin for degenerate paths', () => {
    expect(sanitizeOriginalFilename('..')).toBe('download.bin');
    expect(sanitizeOriginalFilename('.')).toBe('download.bin');
    expect(sanitizeOriginalFilename('')).toBe('download.bin');
  });
});

describe('lib/rate-limit', () => {
  it('allows requests within limit, blocks with retryAfterSeconds when exceeded, and resets cleanly', () => {
    const key = 'test:rate-limit:basic';
    resetRateLimit(key);

    const options = { limit: 2, windowMs: 10_000, blockDurationMs: 30_000 };
    const t0 = 1_700_000_000_000;

    const r1 = checkRateLimit(key, options, t0);
    expect(r1).toEqual({ allowed: true, remaining: 1, retryAfterSeconds: 0 });

    const r2 = checkRateLimit(key, options, t0 + 1000);
    expect(r2).toEqual({ allowed: true, remaining: 0, retryAfterSeconds: 0 });

    const r3 = checkRateLimit(key, options, t0 + 2000);
    expect(r3.allowed).toBe(false);
    expect(r3.remaining).toBe(0);
    expect(r3.retryAfterSeconds).toBe(30);

    // Still blocked 10 seconds later
    const r4 = checkRateLimit(key, options, t0 + 12_000);
    expect(r4.allowed).toBe(false);
    expect(r4.retryAfterSeconds).toBe(20);

    // Allowed again after reset
    resetRateLimit(key);
    const r5 = checkRateLimit(key, options, t0 + 12_500);
    expect(r5).toEqual({ allowed: true, remaining: 1, retryAfterSeconds: 0 });

    resetRateLimit(key);
  });

  it('extractClientIp ignores spoofed headers when TRUST_PROXY is not true and validates IP syntax when enabled', () => {
    const headers = new Headers({
      'x-real-ip': '203.0.113.10',
      'x-forwarded-for': '198.51.100.20, 10.0.0.1',
    });

    delete process.env.TRUST_PROXY;
    expect(extractClientIp(headers)).toBe('direct');

    process.env.TRUST_PROXY = 'false';
    expect(extractClientIp(headers)).toBe('direct');

    process.env.TRUST_PROXY = 'true';
    expect(extractClientIp(headers)).toBe('203.0.113.10');

    // Falls back to first valid IP in x-forwarded-for when x-real-ip is invalid
    const fallbackHeaders = new Headers({
      'x-real-ip': '127.0.0.1; DROP TABLE',
      'x-forwarded-for': '2001:db8::1, 10.0.0.2',
    });
    expect(extractClientIp(fallbackHeaders)).toBe('2001:db8::1');

    // Rejects spoofed / malformed header syntax
    const badHeaders = new Headers({
      'x-real-ip': 'not an ip!',
      'x-forwarded-for': '<script>alert(1)</script>',
    });
    expect(extractClientIp(badHeaders)).toBe('unknown');
    expect(sanitizeIp('invalid ip value')).toBe('unknown');
    expect(sanitizeIp('192.0.2.42')).toBe('192.0.2.42');
  });
});

describe('lib/env and lib/auth', () => {
  it('hashes, formats, parses, and verifies admin passwords using scrypt', async () => {
    const secretPassword = 'Correct-Horse-Battery-Staple!99';
    const parsed = hashPasswordWithScrypt(secretPassword);
    const formatted = formatScryptHash(parsed);

    expect(formatted).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);

    const reparsed = parseScryptHash(formatted);
    expect(reparsed.salt.equals(parsed.salt)).toBe(true);
    expect(reparsed.key.equals(parsed.key)).toBe(true);

    process.env.ADMIN_PASSWORD_HASH = formatted;
    delete process.env.ADMIN_PASSWORD;

    expect(await verifyAdminPassword(secretPassword)).toBe(true);
    expect(await verifyAdminPassword('Wrong-Password-123!')).toBe(false);
    expect(await verifyAdminPassword('')).toBe(false);
  });

  it('rejects malformed ADMIN_PASSWORD_HASH values', () => {
    expect(() => parseScryptHash('plaintext')).toThrow();
    expect(() => parseScryptHash('bcrypt$deadbeef$cafebabe')).toThrow();
    expect(() => parseScryptHash('scrypt$short$short')).toThrow();
  });

  it('rejects weak JWT_SECRET and weak ADMIN_PASSWORD in production', () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    delete process.env.ADMIN_PASSWORD_HASH;

    // Missing JWT_SECRET
    delete process.env.JWT_SECRET;
    expect(() => getJwtSecret()).toThrow(/JWT_SECRET/);

    // Weak / short JWT_SECRET
    process.env.JWT_SECRET = 'your-secret-key-here';
    expect(() => getJwtSecret()).toThrow(/JWT_SECRET/);

    process.env.JWT_SECRET = 'short-secret-12345';
    expect(() => getJwtSecret()).toThrow(/JWT_SECRET/);

    // Strong JWT_SECRET accepted
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    expect(getJwtSecret()).toBe(TEST_JWT_SECRET);

    // Weak ADMIN_PASSWORD values rejected in production
    process.env.ADMIN_PASSWORD = 'admin123';
    expect(() => getAdminPasswordHash()).toThrow(/too weak/i);

    process.env.ADMIN_PASSWORD = 'short7!';
    expect(() => getAdminPasswordHash()).toThrow(/too weak/i);

    // Strong ADMIN_PASSWORD accepted
    process.env.ADMIN_PASSWORD = 'StrongProdPassword!2026';
    expect(getAdminPasswordHash().key.length).toBe(64);
  });

  it('validates APP_URL format and rejects unsafe URLs', () => {
    process.env.APP_URL = 'https://scripts.example.com/';
    expect(getAppUrl()).toBe('https://scripts.example.com');

    process.env.APP_URL = 'javascript:alert(1)';
    expect(() => getAppUrl()).toThrow(/protocol/i);

    process.env.APP_URL = 'https://user:pass@scripts.example.com';
    expect(() => getAppUrl()).toThrow(/clean origin/i);

    process.env.APP_URL = 'https://scripts.example.com?foo=bar';
    expect(() => getAppUrl()).toThrow(/clean origin/i);
  });

  it('creates and verifies JWT tokens and rejects tampered tokens', async () => {
    process.env.JWT_SECRET = TEST_JWT_SECRET;

    const { token, jti, expiresAt } = await createToken();
    expect(token.split('.')).toHaveLength(3);
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now());

    const verified = await verifyToken(token);
    expect(verified).not.toBeNull();
    expect(verified?.jti).toBe(jti);

    // Tamper with payload segment
    const parts = token.split('.');
    const tamperedPayload = (parts[1][0] === 'A' ? 'B' : 'A') + parts[1].slice(1);
    const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;
    expect(await verifyToken(tamperedToken)).toBeNull();

    // Verify fails with a different signing secret
    process.env.JWT_SECRET = 'b'.repeat(64);
    expect(await verifyToken(token)).toBeNull();
  });
});

describe('lib/script-loader', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    process.env.APP_URL = 'https://scripts.example.com';
    delete process.env.REQUIRE_SIGNED_ENTRY;
    delete process.env.ALLOW_PUBLIC_SCRIPT_ACCESS;
    resetRateLimit('loader:direct');
  });

  it('allows direct terminal access without pre-signing by default and mints valid downstream menu signatures', async () => {
    const req = new NextRequest('https://scripts.example.com/s');
    const res = generateLoaderScript(req);

    expect(res.status).toBe(200);
    const body = await res.text();
    const enMatch = body.match(/https:\/\/scripts\.example\.com\/s\/menu\/en\?exp=(\d+)&sig=([A-Za-z0-9_-]+)/);
    const zhMatch = body.match(/https:\/\/scripts\.example\.com\/s\/menu\/zh\?exp=(\d+)&sig=([A-Za-z0-9_-]+)/);

    expect(enMatch).not.toBeNull();
    expect(zhMatch).not.toBeNull();
    expect(verifySignature('menu:en', enMatch?.[1], enMatch?.[2]).valid).toBe(true);
    expect(verifySignature('menu:zh', zhMatch?.[1], zhMatch?.[2]).valid).toBe(true);
  });

  it('rejects tampered or expired signatures even when direct unsigned entry is allowed', async () => {
    const req = new NextRequest('https://scripts.example.com/s?exp=1700000000&sig=tampered_signature_value_1234567890abcdef');
    const res = generateLoaderScript(req);

    expect(res.status).toBe(401);
  });

  it('requires pre-signed entry URL when REQUIRE_SIGNED_ENTRY=true', async () => {
    process.env.REQUIRE_SIGNED_ENTRY = 'true';

    const unsignedReq = new NextRequest('https://scripts.example.com/s');
    expect(generateLoaderScript(unsignedReq).status).toBe(401);

    const signed = buildSignedUrl('https://scripts.example.com', '/s', 'menu:loader', 300);
    const signedReq = new NextRequest(signed.url);
    expect(generateLoaderScript(signedReq).status).toBe(200);
  });
});
