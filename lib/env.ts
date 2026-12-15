import crypto from 'crypto';

const WEAK_JWT_SECRETS = new Set([
  'default-secret',
  'your-secret-key-here',
  'secret',
  'changeme',
  'change-me',
]);

const WEAK_ADMIN_PASSWORDS = new Set([
  '',
  'admin',
  'admin123',
  'password',
  '123456',
  '12345678',
  'your-password-here',
]);

export interface ParsedScryptHash {
  salt: Buffer;
  key: Buffer;
}

const globalForEnv = globalThis as unknown as {
  devJwtSecret?: string;
  cachedPasswordSource?: string;
  cachedPasswordHash?: ParsedScryptHash;
};

const DEFAULT_MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB
const ABSOLUTE_MAX_UPLOAD_BYTES = 1024 * 1024 * 1024; // 1 GB
const DEFAULT_SIGNED_URL_TTL = 3600; // 1 hour
const MIN_SIGNED_URL_TTL = 60; // 1 minute
const MAX_SIGNED_URL_TTL = 60 * 60 * 24 * 7; // 7 days

export function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function getJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();

  if (configured) {
    if (isProduction()) {
      if (configured.length < 32 || WEAK_JWT_SECRETS.has(configured.toLowerCase())) {
        throw new Error(
          'JWT_SECRET must be a high-entropy secret of at least 32 characters in production.'
        );
      }
    }
    return configured;
  }

  if (isProduction()) {
    throw new Error('JWT_SECRET environment variable is required in production.');
  }

  if (!globalForEnv.devJwtSecret) {
    globalForEnv.devJwtSecret = crypto.randomBytes(32).toString('hex');
    console.warn(
      '[security] JWT_SECRET is not set. Using an ephemeral random secret for this development process.'
    );
  }

  return globalForEnv.devJwtSecret;
}

export function getAppUrl(): string {
  const raw = process.env.APP_URL?.trim();

  if (!raw) {
    if (isProduction()) {
      throw new Error('APP_URL environment variable is required in production.');
    }
    return 'http://localhost:3000';
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid APP_URL configuration: "${raw}"`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`APP_URL must use http or https protocol, received "${parsed.protocol}"`);
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('APP_URL must be a clean origin (no credentials, query string, or fragment).');
  }

  const normalizedPath = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${normalizedPath}`;
}

export function parseScryptHash(encoded: string): ParsedScryptHash {
  const parts = encoded.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    throw new Error('ADMIN_PASSWORD_HASH must use format "scrypt$<saltHex>$<keyHex>"');
  }

  const [, saltHex, keyHex] = parts;
  if (!/^[0-9a-f]{32,}$/i.test(saltHex) || !/^[0-9a-f]{128}$/i.test(keyHex)) {
    throw new Error('ADMIN_PASSWORD_HASH has invalid hex salt or key length.');
  }

  return {
    salt: Buffer.from(saltHex, 'hex'),
    key: Buffer.from(keyHex, 'hex'),
  };
}

export function hashPasswordWithScrypt(password: string, salt?: Buffer): ParsedScryptHash {
  const actualSalt = salt ?? crypto.randomBytes(16);
  const key = crypto.scryptSync(password, actualSalt, 64, { N: 16384, r: 8, p: 1 });
  return { salt: actualSalt, key };
}

export function formatScryptHash(parsed: ParsedScryptHash): string {
  return `scrypt$${parsed.salt.toString('hex')}$${parsed.key.toString('hex')}`;
}

export function getAdminPasswordHash(): ParsedScryptHash {
  const configuredHash = process.env.ADMIN_PASSWORD_HASH?.trim();
  if (configuredHash) {
    const sourceKey = `hash:${configuredHash}`;
    if (globalForEnv.cachedPasswordSource !== sourceKey || !globalForEnv.cachedPasswordHash) {
      globalForEnv.cachedPasswordHash = parseScryptHash(configuredHash);
      globalForEnv.cachedPasswordSource = sourceKey;
    }
    return globalForEnv.cachedPasswordHash;
  }

  const plainPassword = process.env.ADMIN_PASSWORD;
  if (!plainPassword || plainPassword.length === 0) {
    throw new Error(
      'Either ADMIN_PASSWORD_HASH or ADMIN_PASSWORD must be configured.'
    );
  }

  if (
    isProduction() &&
    (plainPassword.length < 8 || WEAK_ADMIN_PASSWORDS.has(plainPassword.toLowerCase()))
  ) {
    throw new Error(
      'ADMIN_PASSWORD is too weak for production. Set a strong ADMIN_PASSWORD_HASH (run `npm run hash-password`) or a strong password of at least 8 characters.'
    );
  }

  const sourceKey = `plain:${plainPassword}`;
  if (globalForEnv.cachedPasswordSource !== sourceKey || !globalForEnv.cachedPasswordHash) {
    globalForEnv.cachedPasswordHash = hashPasswordWithScrypt(plainPassword);
    globalForEnv.cachedPasswordSource = sourceKey;
  }

  return globalForEnv.cachedPasswordHash;
}

export function getMaxUploadSizeBytes(): number {
  const raw = process.env.MAX_UPLOAD_SIZE_BYTES?.trim();
  if (!raw) return DEFAULT_MAX_UPLOAD_BYTES;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_MAX_UPLOAD_BYTES;
  return Math.min(parsed, ABSOLUTE_MAX_UPLOAD_BYTES);
}

export function getDefaultSignedUrlTtlSeconds(): number {
  const raw = process.env.SIGNED_URL_TTL_SECONDS?.trim();
  if (!raw) return DEFAULT_SIGNED_URL_TTL;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return DEFAULT_SIGNED_URL_TTL;
  return clampSignedUrlTtl(parsed);
}

export function clampSignedUrlTtl(seconds: number): number {
  const rounded = Math.floor(seconds);
  return Math.min(Math.max(rounded, MIN_SIGNED_URL_TTL), MAX_SIGNED_URL_TTL);
}

export function isTrustProxyEnabled(): boolean {
  return process.env.TRUST_PROXY === 'true';
}

/**
 * When true, even the interactive menu entry points (`GET /` and `GET /s`)
 * require a pre-signed URL generated from the admin panel.
 * Defaults to false so PowerShell users can run `iex (irm https://domain)` directly
 * from any terminal without opening the web UI, while the server automatically
 * mints short-lived HMAC signatures for downstream menu/script/file requests.
 */
export function requireSignedEntry(): boolean {
  return process.env.REQUIRE_SIGNED_ENTRY === 'true';
}

export function allowPublicScriptAccess(): boolean {
  return process.env.ALLOW_PUBLIC_SCRIPT_ACCESS === 'true';
}
